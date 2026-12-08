-- VEXORA Infocenter and account-wide release notification preferences.
-- Applied to the VEXORA Bot Supabase project.

create table if not exists public.vexora_user_preferences (
  user_id text primary key check (user_id ~ '^[0-9]{17,20}$'),
  update_dm_enabled boolean not null default false,
  update_dm_enabled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vexora_user_preferences enable row level security;
revoke all on table public.vexora_user_preferences from anon, authenticated;
grant select, insert, update, delete on table public.vexora_user_preferences to service_role;

create table if not exists public.vexora_releases (
  version text primary key,
  title text not null,
  summary text not null default '',
  details text not null default '',
  commit_sha text unique,
  published_at timestamptz not null default now()
);
alter table public.vexora_releases enable row level security;
revoke all on table public.vexora_releases from anon, authenticated;
grant select, insert, update, delete on table public.vexora_releases to service_role;

create index if not exists vexora_releases_published_at_idx
  on public.vexora_releases (published_at desc);
