-- セキュリティ強化（2026-12 監査 #1 #2 #5 #6 #7）
-- Supabase Dashboard → SQL Editor で実行。何度実行しても同じ結果になる（冪等）。
--
-- 前提: このマイグレーションと同時に、アプリ側の次の変更をデプロイすること。
--   - lib/data/notify.ts   : create_notification を service role で呼ぶ
--   - lib/rate-limit.ts    : check_rate_limit を service role で呼ぶ
--   - app/reactions/actions.ts : 匿名リアクションを service role で書く
-- 先にこの SQL だけ適用すると、旧コードからの通知作成・レート制限・匿名
-- リアクションが失敗する（通知とレート制限は失敗しても投稿自体は通る）。
-- 本番の Vercel に SUPABASE_SERVICE_ROLE_KEY が設定されていることも確認する。

-- ---------------------------------------------------------------------------
-- #1 profiles.is_admin を本人が書き換えられないようにする
-- ---------------------------------------------------------------------------
-- 「users can update own profile」「users can insert own profile」ポリシーは
-- 列を制限しないため、ログインユーザーが REST API から自分の is_admin を
-- true にできた。anon/authenticated ロールからの is_admin の変更を拒否する。
-- service role（管理画面の setUserAdminFlag）と SQL Editor（postgres）は通す。

create or replace function public.otonofu_guard_profile_admin()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.is_admin := false;
    elsif new.is_admin is distinct from old.is_admin then
      raise exception 'is_admin cannot be changed by clients'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_admin on public.profiles;
create trigger profiles_guard_admin
  before insert or update on public.profiles
  for each row execute function public.otonofu_guard_profile_admin();

-- ---------------------------------------------------------------------------
-- #6 discussion_threads の運営用カラムを作成者が書き換えられないようにする
-- ---------------------------------------------------------------------------
-- 作成者の update ポリシーは列を制限しないため、管理者が凍結したセッションを
-- 作成者が解除したり、一押し（featured_*）や view_count を自分で書き換えたり
-- できた。管理者以外の anon/authenticated からの変更を拒否する。
-- 凍結/解除・閲覧数加算は security definer 関数経由（current_user が
-- 関数所有者になる）なので影響しない。

create or replace function public.otonofu_guard_thread_moderation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if public.current_user_is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.view_count := 0;
    new.featured_rank := null;
    new.featured_note := null;
    new.featured_at := null;
    new.locked_at := null;
    new.locked_by := null;
    new.lock_reason := null;
    return new;
  end if;

  if new.view_count is distinct from old.view_count
    or new.featured_rank is distinct from old.featured_rank
    or new.featured_note is distinct from old.featured_note
    or new.featured_at is distinct from old.featured_at
    or new.locked_at is distinct from old.locked_at
    or new.locked_by is distinct from old.locked_by
    or new.lock_reason is distinct from old.lock_reason
  then
    raise exception 'moderation columns cannot be changed by clients'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists discussion_threads_guard_moderation on public.discussion_threads;
create trigger discussion_threads_guard_moderation
  before insert or update on public.discussion_threads
  for each row execute function public.otonofu_guard_thread_moderation();

-- ---------------------------------------------------------------------------
-- #2 #5 create_notification / check_rate_limit をクライアントから呼べなくする
-- ---------------------------------------------------------------------------
-- どちらも security definer で任意の引数を受け取るため、anon から直接呼ぶと
-- 任意ユーザーへの偽通知や、他人のレート制限枠の使い切りができた。
-- PostgreSQL は関数作成時に PUBLIC へ EXECUTE を付与するため、anon /
-- authenticated だけでなく PUBLIC からも外す。古い引数違いの版（オーバーロード）
-- が残っていても全部対象にする。
-- 投稿・コメント等の RPC 内部からの呼び出しは関数所有者の権限で行われるので
-- 影響しない。

do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('create_notification', 'check_rate_limit')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', fn.signature);
    execute format('grant execute on function %s to service_role', fn.signature);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- #7 リアクションの RLS を締める
-- ---------------------------------------------------------------------------
-- 旧ポリシーは insert が with check (true)、update/delete が
-- 「user_id is null の行なら誰でも」だったため、他人の user_id での
-- リアクションや、匿名リアクションの改ざん・削除ができた。
-- ログインユーザーは本人の行のみ。匿名リアクションはサーバが voter_key を
-- 確認したうえで service role から書き込む（app/reactions/actions.ts）。
-- 閲覧（select）ポリシーは変更しない。

drop policy if exists "anyone can react to a review" on public.review_reactions;
drop policy if exists "anyone can update their own review reaction" on public.review_reactions;
drop policy if exists "anyone can delete their own review reaction" on public.review_reactions;
drop policy if exists "users can react to a review as themselves" on public.review_reactions;
drop policy if exists "users can update own review reaction" on public.review_reactions;
drop policy if exists "users can delete own review reaction" on public.review_reactions;

create policy "users can react to a review as themselves"
  on public.review_reactions
  for insert
  with check (auth.uid() is not null and user_id = auth.uid() and voter_key is null);

create policy "users can update own review reaction"
  on public.review_reactions
  for update
  using (auth.uid() is not null and user_id = auth.uid())
  with check (auth.uid() is not null and user_id = auth.uid() and voter_key is null);

create policy "users can delete own review reaction"
  on public.review_reactions
  for delete
  using (auth.uid() is not null and user_id = auth.uid());

drop policy if exists "anyone can react to a post" on public.discussion_post_reactions;
drop policy if exists "anyone can update their own post reaction" on public.discussion_post_reactions;
drop policy if exists "anyone can delete their own post reaction" on public.discussion_post_reactions;
drop policy if exists "users can react to a post as themselves" on public.discussion_post_reactions;
drop policy if exists "users can update own post reaction" on public.discussion_post_reactions;
drop policy if exists "users can delete own post reaction" on public.discussion_post_reactions;

create policy "users can react to a post as themselves"
  on public.discussion_post_reactions
  for insert
  with check (auth.uid() is not null and user_id = auth.uid() and voter_key is null);

create policy "users can update own post reaction"
  on public.discussion_post_reactions
  for update
  using (auth.uid() is not null and user_id = auth.uid())
  with check (auth.uid() is not null and user_id = auth.uid() and voter_key is null);

create policy "users can delete own post reaction"
  on public.discussion_post_reactions
  for delete
  using (auth.uid() is not null and user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 適用後の確認（すべて期待どおりなら OK）
-- ---------------------------------------------------------------------------
-- 1) 管理者一覧に覚えのないアカウントがいないこと
--    select id, username, display_name, created_at from public.profiles where is_admin;
-- 2) anon / authenticated から呼べないこと（すべて false）
--    select p.oid::regprocedure,
--           has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
--           has_function_privilege('authenticated', p.oid, 'EXECUTE') as authed
--    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.proname in ('create_notification', 'check_rate_limit');
