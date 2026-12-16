-- VEXORA server partnerships.
-- Run this migration once in the connected Supabase project's SQL editor.

create extension if not exists pgcrypto;

create table if not exists public.vexora_partnerships (
  id uuid primary key default gen_random_uuid(),
  initiator_guild_id text not null check (initiator_guild_id ~ '^[0-9]{17,20}$'),
  initiator_user_id text not null check (initiator_user_id ~ '^[0-9]{17,20}$'),
  requester_user_id text not null check (requester_user_id ~ '^[0-9]{17,20}$'),
  target_server_id text not null check (target_server_id ~ '^[0-9]{17,20}$'),
  target_server_name text not null check (length(target_server_name) between 1 and 100),
  contact_user_id text not null check (contact_user_id ~ '^[0-9]{17,20}$'),
  owner_user_id text check (owner_user_id is null or owner_user_id ~ '^[0-9]{17,20}$'),
  invite_url text,
  status text not null default 'contact_pending' check (status in (
    'contact_pending','contact_dm_failed','contact_accepted','declined',
    'owner_approval_pending','owner_approved','owner_declined','active'
  )),
  contact_accepted_at timestamptz,
  contact_decided_at timestamptz,
  owner_approved_by text,
  owner_approved_at timestamptz,
  owner_approval_method text check (owner_approval_method is null or owner_approval_method in ('verified_guild_owner','contact_self_attested','awaiting_contact_attestation')),
  channel_id text,
  channel_created_at timestamptz,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vexora_partnerships_initiator_status_idx
  on public.vexora_partnerships (initiator_guild_id, status, created_at desc);

alter table public.vexora_partnerships enable row level security;
revoke all on table public.vexora_partnerships from anon, authenticated;
grant select, insert, update, delete on table public.vexora_partnerships to service_role;
