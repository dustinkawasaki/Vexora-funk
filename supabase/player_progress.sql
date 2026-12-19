-- VEXORA: allgemeine Spieler-XP unabhängig von einem Beruf.
create table if not exists public.vexora_player_progress (
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  user_id text not null check (user_id ~ '^[0-9]{17,20}$'),
  total_xp integer not null default 0 check (total_xp >= 0),
  level integer not null default 1 check (level >= 1),
  rank_name text not null default 'Neuling',
  last_message_xp_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (guild_id, user_id)
);
alter table public.vexora_player_progress enable row level security;
revoke all on public.vexora_player_progress from anon, authenticated;
grant all on public.vexora_player_progress to service_role;

create or replace function public.vexora_award_player_message_xp(
  p_guild_id text, p_user_id text, p_amount integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_profile public.vexora_player_progress%rowtype;
  v_multiplier numeric := 1;
  v_awarded integer;
  v_new_level integer;
  v_previous_level integer;
  v_rank text;
begin
  if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then
    raise exception 'Ungültige Discord-ID';
  end if;
  if p_amount is null or p_amount < 5 or p_amount > 15 then
    raise exception 'Ungültige XP-Menge';
  end if;

  insert into public.vexora_player_progress(guild_id,user_id)
  values (p_guild_id,p_user_id)
  on conflict (guild_id,user_id) do nothing;

  select * into v_profile
  from public.vexora_player_progress
  where guild_id=p_guild_id and user_id=p_user_id
  for update;

  if v_profile.last_message_xp_at is not null
     and v_profile.last_message_xp_at > pg_catalog.now() - interval '60 seconds' then
    return pg_catalog.jsonb_build_object(
      'awarded', false, 'reason', 'cooldown',
      'total_xp', v_profile.total_xp, 'level', v_profile.level,
      'rank_name', v_profile.rank_name
    );
  end if;

  v_previous_level := v_profile.level;
  select coalesce(max(multiplier),1) into v_multiplier
  from public.vexora_advent_boosts
  where guild_id=p_guild_id and user_id=p_user_id
    and boost_type='xp' and expires_at>pg_catalog.now();

  v_awarded := pg_catalog.ceil(p_amount * v_multiplier)::integer;
  v_new_level := least(100, 1 + (v_profile.total_xp + v_awarded) / 100);
  v_rank := case
    when v_new_level >= 50 then 'Legende'
    when v_new_level >= 35 then 'Elite-Spieler'
    when v_new_level >= 20 then 'Veteran'
    when v_new_level >= 10 then 'Stammspieler'
    when v_new_level >= 5 then 'Aktiver Spieler'
    else 'Neuling'
  end;

  update public.vexora_player_progress
  set total_xp=total_xp+v_awarded, level=v_new_level, rank_name=v_rank,
      last_message_xp_at=pg_catalog.now(), updated_at=pg_catalog.now()
  where guild_id=p_guild_id and user_id=p_user_id
  returning * into v_profile;

  return pg_catalog.jsonb_build_object(
    'awarded', true, 'amount', v_awarded, 'base_amount', p_amount,
    'total_xp', v_profile.total_xp, 'previous_level', v_previous_level,
    'level', v_profile.level, 'rank_name', v_profile.rank_name,
    'level_up', v_profile.level > v_previous_level, 'multiplier', v_multiplier
  );
end;
$function$;
revoke all on function public.vexora_award_player_message_xp(text,text,integer) from public, anon, authenticated;
grant execute on function public.vexora_award_player_message_xp(text,text,integer) to service_role;
