-- 本番DBに未適用だった機能のまとめ適用（2026-12）
-- 対象: 通知 / フォロー / フォロー通知 / ユーザーリスト / データ申請
-- 中身は次のマイグレーションを正しい順番で連結し、最後に
-- create_notification の実行権限を service role のみに絞ったもの
-- （security_hardening_2026_12.sql の #2 を、ここで作られる関数にも適用）。
--   add_notifications.sql → add_follows.sql → add_follow_notification.sql
--   → add_user_lists.sql → add_contribution_requests.sql
-- Supabase Dashboard → SQL Editor で実行。何度実行しても同じ結果になる（冪等）。

-- ===========================================================================
-- add_notifications.sql
-- ===========================================================================
-- 通知機能
-- 自分のスレッドへの返信・レビューへのコメント・goodリアクションを通知する
-- Supabase Dashboard → SQL Editor で実行

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (
    type in ('thread_reply', 'post_reply', 'review_comment', 'comment_reply', 'reaction')
  ),
  actor_name text not null,          -- 表示名（匿名対応のためID参照でなく名前を保存）
  thread_id uuid,                    -- 遷移先解決用
  review_id text,                    -- reviews.id は text型なので注意
  post_id uuid,
  comment_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

-- 本人のみ閲覧可
drop policy if exists "users can view own notifications" on public.notifications;
create policy "users can view own notifications"
  on public.notifications for select
  using (auth.uid() = user_id);

-- 本人のみ更新可（read_at の更新用）
drop policy if exists "users can update own notifications" on public.notifications;
create policy "users can update own notifications"
  on public.notifications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- insert はRLSで直接許可せず、security definer 関数経由でのみ作成する
-- （他人宛の通知を任意に作れてしまうのを防ぐ）
create or replace function public.create_notification(
  target_user_id uuid,
  notification_type text,
  actor_name text,
  target_thread_id uuid default null,
  target_review_id text default null,
  target_post_id uuid default null,
  target_comment_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 宛先不明・自分自身宛はスキップ
  if target_user_id is null then
    return;
  end if;
  if target_user_id = auth.uid() then
    return;
  end if;

  insert into public.notifications (
    user_id, type, actor_name,
    thread_id, review_id, post_id, comment_id
  ) values (
    target_user_id, notification_type, actor_name,
    target_thread_id, target_review_id, target_post_id, target_comment_id
  );
end;
$$;

grant execute on function public.create_notification(
  uuid, text, text, uuid, text, uuid, uuid
) to anon, authenticated;

-- ===========================================================================
-- add_follows.sql
-- ===========================================================================
-- フォロー機能
-- ユーザー同士のソーシャルグラフ（follower_id が followee_id をフォローする）
-- Supabase Dashboard → SQL Editor で実行

create table if not exists public.user_follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  followee_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);

-- フォロワー数・フォロー数の集計や一覧取得用のインデックス
create index if not exists user_follows_followee_idx
  on public.user_follows (followee_id, created_at desc);
create index if not exists user_follows_follower_idx
  on public.user_follows (follower_id, created_at desc);

alter table public.user_follows enable row level security;

-- select は全員可（フォロワー数・フォロー中一覧を公開表示するため）
drop policy if exists "anyone can view follows" on public.user_follows;
create policy "anyone can view follows"
  on public.user_follows for select
  using (true);

-- insert は本人（follower_id = auth.uid()）のみ
drop policy if exists "users can follow as themselves" on public.user_follows;
create policy "users can follow as themselves"
  on public.user_follows for insert
  with check (auth.uid() = follower_id);

-- delete は本人（follower_id = auth.uid()）のみ
drop policy if exists "users can unfollow as themselves" on public.user_follows;
create policy "users can unfollow as themselves"
  on public.user_follows for delete
  using (auth.uid() = follower_id);

-- ===========================================================================
-- add_follow_notification.sql
-- ===========================================================================
-- フォロー通知
-- notifications テーブルに 'follow' タイプを追加し、
-- 遷移先（フォロワーの公開ユーザーページ）解決用に actor_id を持たせる。
-- Supabase Dashboard → SQL Editor で実行（add_notifications.sql の後）

-- 1. type の check 制約に 'follow' を追加
alter table public.notifications
  drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (
    type in (
      'thread_reply', 'post_reply', 'review_comment',
      'comment_reply', 'reaction', 'follow'
    )
  );

-- 2. アクター（通知の発生源ユーザー）のID。
--    フォロー通知の遷移先 /users/{actor_id} を解決するために使う。
--    既存の通知タイプでは null のまま。
alter table public.notifications
  add column if not exists actor_id uuid;

-- 3. create_notification を actor_id 対応版に置き換える。
--    引数を増やしても既存呼び出し（target_actor_id 省略）は default null で動く。
create or replace function public.create_notification(
  target_user_id uuid,
  notification_type text,
  actor_name text,
  target_thread_id uuid default null,
  target_review_id text default null,
  target_post_id uuid default null,
  target_comment_id uuid default null,
  target_actor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 宛先不明・自分自身宛はスキップ
  if target_user_id is null then
    return;
  end if;
  if target_user_id = auth.uid() then
    return;
  end if;

  insert into public.notifications (
    user_id, type, actor_name,
    thread_id, review_id, post_id, comment_id, actor_id
  ) values (
    target_user_id, notification_type, actor_name,
    target_thread_id, target_review_id, target_post_id, target_comment_id,
    target_actor_id
  );
end;
$$;

grant execute on function public.create_notification(
  uuid, text, text, uuid, text, uuid, uuid, uuid
) to anon, authenticated;

-- ===========================================================================
-- add_user_lists.sql
-- ===========================================================================
-- ユーザー作成のアルバムリスト（RYM のコア機能）
-- Supabase Dashboard → SQL Editor で実行

create table if not exists public.user_lists (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 100),
  description text check (char_length(description) <= 2000),
  is_public boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_list_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.user_lists (id) on delete cascade,
  album_id text not null references public.albums (id) on delete cascade,
  position integer not null,
  note text check (char_length(note) <= 500),   -- 各アルバムへの一言
  unique (list_id, album_id)
);

create index if not exists user_lists_author_idx
  on public.user_lists (author_id, created_at desc);

create index if not exists user_lists_public_idx
  on public.user_lists (created_at desc)
  where is_public;

create index if not exists user_list_items_list_idx
  on public.user_list_items (list_id, position asc);

alter table public.user_lists enable row level security;
alter table public.user_list_items enable row level security;

-- user_lists: 公開リストは全員 select、非公開は本人のみ
drop policy if exists "public lists are viewable by everyone" on public.user_lists;
create policy "public lists are viewable by everyone"
  on public.user_lists for select
  using (is_public or auth.uid() = author_id);

drop policy if exists "list authors can insert own" on public.user_lists;
create policy "list authors can insert own"
  on public.user_lists for insert
  with check (auth.uid() = author_id);

drop policy if exists "list authors can update own" on public.user_lists;
create policy "list authors can update own"
  on public.user_lists for update
  using (auth.uid() = author_id)
  with check (auth.uid() = author_id);

drop policy if exists "list authors can delete own" on public.user_lists;
create policy "list authors can delete own"
  on public.user_lists for delete
  using (auth.uid() = author_id);

-- user_list_items: 親リストが閲覧可能なら select、編集は親リストの作者のみ
drop policy if exists "list items follow parent visibility" on public.user_list_items;
create policy "list items follow parent visibility"
  on public.user_list_items for select
  using (
    exists (
      select 1 from public.user_lists l
      where l.id = list_id
        and (l.is_public or l.author_id = auth.uid())
    )
  );

drop policy if exists "list owners can insert items" on public.user_list_items;
create policy "list owners can insert items"
  on public.user_list_items for insert
  with check (
    exists (
      select 1 from public.user_lists l
      where l.id = list_id and l.author_id = auth.uid()
    )
  );

drop policy if exists "list owners can update items" on public.user_list_items;
create policy "list owners can update items"
  on public.user_list_items for update
  using (
    exists (
      select 1 from public.user_lists l
      where l.id = list_id and l.author_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.user_lists l
      where l.id = list_id and l.author_id = auth.uid()
    )
  );

drop policy if exists "list owners can delete items" on public.user_list_items;
create policy "list owners can delete items"
  on public.user_list_items for delete
  using (
    exists (
      select 1 from public.user_lists l
      where l.id = list_id and l.author_id = auth.uid()
    )
  );

-- ===========================================================================
-- add_contribution_requests.sql
-- ===========================================================================
-- ユーザーによるデータベース補完（修正依頼・追加リクエスト）
-- Spotify 未収録作品（廃盤・自主制作盤・未配信の旧譜など）を
-- 申請 → 管理者承認制で扱うためのテーブル。
-- Supabase Dashboard → SQL Editor で実行

create table if not exists public.contribution_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('add_artist', 'add_album', 'fix_data')),
  target_artist_id text,      -- fix 時。artists.id は text 型
  target_album_id text,       -- fix 時。albums.id は text 型
  payload jsonb not null,     -- 申請内容（名前・読み・年・レーベル・トラックリスト・修正内容説明など）
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

-- 本人の申請一覧（/profile）取得用
create index if not exists contribution_requests_requester_idx
  on public.contribution_requests (requester_id, created_at desc);

-- 管理画面の未処理キュー取得用
create index if not exists contribution_requests_pending_idx
  on public.contribution_requests (status, created_at desc)
  where status = 'pending';

alter table public.contribution_requests enable row level security;

-- 本人は自分の申請のみ select 可
drop policy if exists "users can view own contributions"
  on public.contribution_requests;
create policy "users can view own contributions"
  on public.contribution_requests for select
  using (auth.uid() = requester_id);

-- 本人は自分名義でのみ insert 可
drop policy if exists "users can submit own contributions"
  on public.contribution_requests;
create policy "users can submit own contributions"
  on public.contribution_requests for insert
  with check (auth.uid() = requester_id);

-- 管理者は全件 select 可
drop policy if exists "admins can view contributions"
  on public.contribution_requests;
create policy "admins can view contributions"
  on public.contribution_requests for select
  using (public.current_user_is_admin());

-- 管理者は全件 update 可（承認/却下・メモ）
drop policy if exists "admins can update contributions"
  on public.contribution_requests;
create policy "admins can update contributions"
  on public.contribution_requests for update
  using (public.current_user_is_admin())
  with check (public.current_user_is_admin());

-- 通知タイプに 'contribution' を追加（申請の承認/却下を申請者へ通知）
-- add_notifications.sql / add_follow_notification.sql の後に実行すること。
alter table public.notifications
  drop constraint if exists notifications_type_check;
alter table public.notifications
  add constraint notifications_type_check check (
    type in (
      'thread_reply', 'post_reply', 'review_comment',
      'comment_reply', 'reaction', 'follow', 'contribution'
    )
  );

-- ===========================================================================
-- 仕上げ: create_notification を整理し、クライアントから呼べなくする
-- ===========================================================================
-- add_notifications.sql の 7 引数版は add_follow_notification.sql の 8 引数版に
-- 置き換わっているが、引数が違うため別の関数として残る。呼び出しが曖昧に
-- ならないよう旧版を削除する。
drop function if exists public.create_notification(uuid, text, text, uuid, text, uuid, uuid);

-- 任意ユーザーへの偽通知を防ぐため、実行は service role のみ（アプリは
-- lib/data/notify.ts で service role から呼ぶ）。
do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_notification'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn.signature);
    execute format('grant execute on function %s to service_role', fn.signature);
  end loop;
end;
$$;

-- 適用後の確認
--   select to_regclass('public.notifications'), to_regclass('public.user_follows'),
--          to_regclass('public.user_lists'), to_regclass('public.contribution_requests');
--   （4 つとも名前が表示されれば作成済み）
--   select p.oid::regprocedure, has_function_privilege('anon', p.oid, 'EXECUTE')
--   from pg_proc p where p.proname = 'create_notification';
--   （anon 列が false の行が 1 行だけなら OK）
