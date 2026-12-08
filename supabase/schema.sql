-- Karaoke queue schema. Idempotent: safe to re-run in the Supabase SQL editor.
-- Trusted-household model: anyone with the room code (and the anon key) may queue/skip.

create table if not exists public.rooms (
  code text primary key check (code ~ '^[A-HJ-KM-NP-Z2-9]{6}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.queue (
  id uuid primary key default gen_random_uuid(),
  room text not null references public.rooms(code) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text check (char_length(title) <= 200),
  channel text check (char_length(channel) <= 100),
  thumb text check (char_length(thumb) <= 300 and thumb like 'https://i.ytimg.com/%'),
  singer text not null check (char_length(singer) between 1 and 30),
  status text not null default 'queued'
    check (status in ('queued','playing','done','skipped','removed')),
  created_at timestamptz not null default now()
);

create index if not exists queue_room_created_idx on public.queue (room, created_at);

alter table public.rooms enable row level security;
alter table public.queue enable row level security;

-- Privileges: start from nothing, grant only what the app needs.
revoke all on public.rooms from anon, authenticated;
revoke all on public.queue from anon, authenticated;
grant select, insert on public.rooms to anon;
grant select, insert on public.queue to anon;
grant update (status) on public.queue to anon;   -- column-level: nothing else is editable

drop policy if exists rooms_select on public.rooms;
create policy rooms_select on public.rooms for select to anon using (true);

drop policy if exists rooms_insert on public.rooms;
create policy rooms_insert on public.rooms for insert to anon with check (true);

drop policy if exists queue_select on public.queue;
create policy queue_select on public.queue for select to anon using (true);

drop policy if exists queue_insert on public.queue;
create policy queue_insert on public.queue for insert to anon with check (status = 'queued');

drop policy if exists queue_update on public.queue;
create policy queue_update on public.queue for update to anon using (true) with check (true);

-- No delete policy and no delete grant: rows are only ever status-flipped.

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'queue'
  ) then
    alter publication supabase_realtime add table public.queue;
  end if;
end $$;
