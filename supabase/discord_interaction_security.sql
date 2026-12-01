-- VEXORA security hardening: Discord interaction replay protection and support-ticket throttling.
-- These tables are accessed only by the Worker using the Supabase service-role key.
-- Never expose the service-role key to browser code.

create table if not exists public.vexora_discord_interactions (
  interaction_id text primary key check (interaction_id ~ '^[0-9]{17,20}$'),
  created_at timestamptz not null default now()
);
alter table public.vexora_discord_interactions enable row level security;
revoke all on table public.vexora_discord_interactions from public, anon, authenticated;
grant select, insert, delete on table public.vexora_discord_interactions to service_role;

create table if not exists public.vexora_support_rate_limits (
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  user_id text not null check (user_id ~ '^[0-9]{17,20}$'),
  last_created_at timestamptz not null default now(),
  primary key (guild_id, user_id)
);
alter table public.vexora_support_rate_limits enable row level security;
revoke all on table public.vexora_support_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.vexora_support_rate_limits to service_role;

create or replace function public.vexora_claim_support_cooldown(
  p_guild_id text,
  p_user_id text,
  p_cooldown_seconds integer default 60
)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  claimed boolean;
begin
  if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then
    raise exception 'invalid_discord_id';
  end if;
  if p_cooldown_seconds < 30 or p_cooldown_seconds > 600 then
    raise exception 'invalid_cooldown';
  end if;

  insert into public.vexora_support_rate_limits (guild_id, user_id, last_created_at)
  values (p_guild_id, p_user_id, now())
  on conflict (guild_id, user_id) do update
    set last_created_at = now()
    where public.vexora_support_rate_limits.last_created_at
      <= now() - make_interval(secs => p_cooldown_seconds)
  returning true into claimed;

  return coalesce(claimed, false);
end;
$$;
revoke all on function public.vexora_claim_support_cooldown(text, text, integer) from public, anon, authenticated;
grant execute on function public.vexora_claim_support_cooldown(text, text, integer) to service_role;
