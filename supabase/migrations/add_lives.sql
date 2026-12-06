-- ライブ（公演）とライブレポート・批評
-- Supabase Dashboard → SQL Editor で実行
--
-- lives        : 公演。ログインユーザーが投稿し、管理者が承認すると公開される。
-- live_reports : 公演ごとのレポート（本文・セトリ）と4項目評価（0〜10）。
--                1ユーザー1公演1件。公演日以降・承認済みの公演にだけ書ける。
-- 承認・却下は管理画面から service role で行う（クライアントからは status を変えられない）。

create table if not exists public.lives (
  id uuid primary key default gen_random_uuid(),
  artist_id text not null references public.artists (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  venue text not null check (char_length(venue) between 1 and 120),
  event_date date not null,
  official_url text check (official_url is null or official_url ~ '^https?://'),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists lives_artist_date_idx
  on public.lives (artist_id, event_date desc)
  where status = 'approved';

create index if not exists lives_pending_idx
  on public.lives (created_at)
  where status = 'pending';

alter table public.lives enable row level security;

drop policy if exists "approved lives are viewable by everyone" on public.lives;
create policy "approved lives are viewable by everyone"
  on public.lives for select
  using (status = 'approved' or auth.uid() = submitted_by or public.current_user_is_admin());

-- 投稿は本人名義・pending のみ。BAN 中は不可。
drop policy if exists "users can submit lives" on public.lives;
create policy "users can submit lives"
  on public.lives for insert
  with check (
    auth.uid() = submitted_by
    and status = 'pending'
    and resolved_at is null
    and not public.otonofu_is_banned(auth.uid(), null)
  );

-- update/delete のポリシーは作らない（管理者の承認は service role で行う）。

create table if not exists public.live_reports (
  id uuid primary key default gen_random_uuid(),
  live_id uuid not null references public.lives (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  username text not null,
  title text not null default '' check (char_length(title) <= 100),
  body text not null default '' check (char_length(body) <= 10000),
  setlist text not null default '' check (char_length(setlist) <= 3000),
  has_spoiler boolean not null default false,
  rating_performance smallint not null check (rating_performance between 0 and 10),
  rating_setlist smallint not null check (rating_setlist between 0 and 10),
  rating_production smallint not null check (rating_production between 0 and 10),
  rating_energy smallint not null check (rating_energy between 0 and 10),
  rating numeric(3, 1) not null check (rating between 0 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, live_id)
);

create index if not exists live_reports_live_idx
  on public.live_reports (live_id, created_at desc);

alter table public.live_reports enable row level security;

drop policy if exists "live reports are viewable by everyone" on public.live_reports;
create policy "live reports are viewable by everyone"
  on public.live_reports for select using (true);

-- 承認済み・公演日を過ぎた公演にだけ、本人名義で書ける（日本時間で判定）。
drop policy if exists "users can write own live reports" on public.live_reports;
create policy "users can write own live reports"
  on public.live_reports for insert
  with check (
    auth.uid() = user_id
    and not public.otonofu_is_banned(auth.uid(), null)
    and exists (
      select 1 from public.lives l
      where l.id = live_id
        and l.status = 'approved'
        and l.event_date <= (now() at time zone 'Asia/Tokyo')::date
    )
  );

drop policy if exists "users can update own live reports" on public.live_reports;
create policy "users can update own live reports"
  on public.live_reports for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and not public.otonofu_is_banned(auth.uid(), null));

drop policy if exists "users can delete own live reports" on public.live_reports;
create policy "users can delete own live reports"
  on public.live_reports for delete
  using (auth.uid() = user_id or public.current_user_is_admin());

-- live_id・user_id は作成後に付け替えさせない
create or replace function public.otonofu_guard_live_report()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.live_id is distinct from old.live_id or new.user_id is distinct from old.user_id then
    raise exception 'live_id and user_id cannot be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists otonofu_guard_live_report on public.live_reports;
create trigger otonofu_guard_live_report
  before update on public.live_reports
  for each row execute function public.otonofu_guard_live_report();
