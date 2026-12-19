-- VEXORA Adventskalender: one server-side randomized reward per user and door.
create table if not exists public.vexora_advent_claims (
  guild_id text not null check (guild_id ~ '^[0-9]{17,20}$'),
  user_id text not null check (user_id ~ '^[0-9]{17,20}$'),
  advent_year integer not null,
  door integer not null check (door between 1 and 24),
  reward_type text not null check (reward_type in ('xp','money','xp_boost','money_boost','ai_extra')),
  reward_amount integer not null default 0,
  reward_hours integer not null default 0,
  reward_label text not null,
  claimed_at timestamptz not null default now(),
  primary key (guild_id,user_id,advent_year,door)
);
create index if not exists vexora_advent_claims_user_idx
  on public.vexora_advent_claims(user_id,advent_year,claimed_at desc);

create table if not exists public.vexora_advent_boosts (
  id bigint generated always as identity primary key,
  guild_id text not null,
  user_id text not null,
  boost_type text not null check (boost_type in ('xp','money')),
  multiplier numeric(4,2) not null check (multiplier > 1 and multiplier <= 5),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists vexora_advent_boosts_active_idx
  on public.vexora_advent_boosts(guild_id,user_id,boost_type,expires_at);

create table if not exists public.vexora_advent_ai_bonus (
  id bigint generated always as identity primary key,
  guild_id text not null,
  user_id text not null,
  granted_questions integer not null check (granted_questions between 1 and 100),
  used_questions integer not null default 0 check (used_questions >= 0 and used_questions <= granted_questions),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists vexora_advent_ai_bonus_active_idx
  on public.vexora_advent_ai_bonus(user_id,expires_at);

alter table public.vexora_ai_daily_usage
  add column if not exists bonus_question_count integer not null default 0
  check (bonus_question_count >= 0);

alter table public.vexora_advent_claims enable row level security;
alter table public.vexora_advent_boosts enable row level security;
alter table public.vexora_advent_ai_bonus enable row level security;
revoke all on public.vexora_advent_claims, public.vexora_advent_boosts, public.vexora_advent_ai_bonus from anon, authenticated;
grant select,insert,update,delete on public.vexora_advent_claims, public.vexora_advent_boosts, public.vexora_advent_ai_bonus to service_role;
grant usage,select on all sequences in schema public to service_role;

create or replace function public.vexora_advent_status(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_claim public.vexora_advent_claims%rowtype;
begin
  if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then
    raise exception 'Ungültige Server- oder Benutzer-ID';
  end if;
  if pg_catalog.date_part('month',v_today) <> 12 or pg_catalog.date_part('day',v_today) not between 1 and 24 then
    return pg_catalog.jsonb_build_object('event_open',false,'year',pg_catalog.date_part('year',v_today)::integer);
  end if;
  select * into v_claim from public.vexora_advent_claims
   where guild_id=p_guild_id and user_id=p_user_id
     and advent_year=pg_catalog.date_part('year',v_today)::integer
     and door=pg_catalog.date_part('day',v_today)::integer;
  if found then
    return pg_catalog.jsonb_build_object('event_open',true,'year',pg_catalog.date_part('year',v_today)::integer,
      'door',pg_catalog.date_part('day',v_today)::integer,'claimed',true,
      'reward_type',v_claim.reward_type,'reward_amount',v_claim.reward_amount,
      'reward_hours',v_claim.reward_hours,'reward_label',v_claim.reward_label);
  end if;
  return pg_catalog.jsonb_build_object('event_open',true,'year',pg_catalog.date_part('year',v_today)::integer,
    'door',pg_catalog.date_part('day',v_today)::integer,'claimed',false);
end;
$$;

create or replace function public.vexora_advent_open(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
  v_year integer;
  v_door integer;
  v_types text[];
  v_type text;
  v_amount integer := 0;
  v_hours integer := 0;
  v_label text;
  v_profile public.vexora_job_profiles%rowtype;
  v_claim public.vexora_advent_claims%rowtype;
  v_xp integer;
  v_level integer;
begin
  if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then
    raise exception 'Ungültige Server- oder Benutzer-ID';
  end if;
  if pg_catalog.date_part('month',v_today) <> 12 or pg_catalog.date_part('day',v_today) not between 1 and 24 then
    raise exception 'Der Adventskalender ist nur vom 1. bis 24. Dezember geöffnet.';
  end if;
  v_year := pg_catalog.date_part('year',v_today)::integer;
  v_door := pg_catalog.date_part('day',v_today)::integer;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_guild_id),pg_catalog.hashtext(p_user_id));
  select * into v_claim from public.vexora_advent_claims
   where guild_id=p_guild_id and user_id=p_user_id and advent_year=v_year and door=v_door;
  if found then
    return pg_catalog.jsonb_build_object('already_claimed',true,'door',v_door,
      'reward_type',v_claim.reward_type,'reward_amount',v_claim.reward_amount,
      'reward_hours',v_claim.reward_hours,'reward_label',v_claim.reward_label);
  end if;

  select * into v_profile from public.vexora_job_profiles
   where guild_id=p_guild_id and user_id=p_user_id and is_active=true;
  if found then
    v_types := array['xp','xp','money','money','xp_boost','xp_boost','money_boost','money_boost','ai_extra','ai_extra'];
  else
    v_types := array['xp_boost','xp_boost','money_boost','money_boost','ai_extra','ai_extra'];
  end if;
  v_type := v_types[1 + pg_catalog.floor(pg_catalog.random()*pg_catalog.array_length(v_types,1))::integer];

  if v_type='xp' then
    v_amount := case when pg_catalog.random()<0.5 then 50 else 100 end;
    v_label := v_amount::text || ' XP';
    update public.vexora_job_profiles set total_xp=total_xp+v_amount,career_xp=career_xp+v_amount,updated_at=pg_catalog.now()
     where guild_id=p_guild_id and user_id=p_user_id;
    insert into public.vexora_career_progress(guild_id,user_id,career_path,xp)
      values(p_guild_id,p_user_id,coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job)),v_amount)
      on conflict(guild_id,user_id,career_path) do update
      set xp=public.vexora_career_progress.xp+excluded.xp,updated_at=pg_catalog.now();
    select xp into v_xp from public.vexora_career_progress
     where guild_id=p_guild_id and user_id=p_user_id and career_path=coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job));
    v_level := case when v_xp>=1000 then 6 when v_xp>=650 then 5 when v_xp>=400 then 4 when v_xp>=200 then 3 when v_xp>=75 then 2 else 1 end;
    update public.vexora_job_profiles set career_xp=v_xp,career_level=v_level,
      rank_name=public.vexora_career_rank(coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job)),v_level),
      hourly_rate=public.vexora_career_rate(coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job)),v_level),updated_at=pg_catalog.now()
     where guild_id=p_guild_id and user_id=p_user_id;
  elsif v_type='money' then
    v_amount := case when pg_catalog.random()<0.5 then 100 else 250 end;
    v_label := v_amount::text || ' €';
    update public.vexora_job_profiles set balance=balance+v_amount,updated_at=pg_catalog.now()
     where guild_id=p_guild_id and user_id=p_user_id;
    update public.vexora_bank_accounts set balance=balance+v_amount,updated_at=pg_catalog.now()
     where guild_id=p_guild_id and user_id=p_user_id;
  elsif v_type='xp_boost' then
    v_hours := case when pg_catalog.random()<0.5 then 6 else 24 end;
    v_label := 'Doppelte XP für ' || v_hours::text || ' Stunden';
    insert into public.vexora_advent_boosts(guild_id,user_id,boost_type,multiplier,expires_at)
      values(p_guild_id,p_user_id,'xp',2,pg_catalog.now()+pg_catalog.make_interval(hours=>v_hours));
  elsif v_type='money_boost' then
    v_hours := case when pg_catalog.random()<0.5 then 6 else 24 end;
    v_label := 'Doppelter Verdienst für ' || v_hours::text || ' Stunden';
    insert into public.vexora_advent_boosts(guild_id,user_id,boost_type,multiplier,expires_at)
      values(p_guild_id,p_user_id,'money',2,pg_catalog.now()+pg_catalog.make_interval(hours=>v_hours));
  else
    v_amount := case when pg_catalog.random()<0.5 then 5 else 10 end;
    v_hours := 168;
    v_label := '+' || v_amount::text || ' KI-Anfragen (7 Tage gültig)';
    insert into public.vexora_advent_ai_bonus(guild_id,user_id,granted_questions,expires_at)
      values(p_guild_id,p_user_id,v_amount,pg_catalog.now()+pg_catalog.make_interval(hours=>v_hours));
  end if;

  insert into public.vexora_advent_claims(guild_id,user_id,advent_year,door,reward_type,reward_amount,reward_hours,reward_label)
   values(p_guild_id,p_user_id,v_year,v_door,v_type,v_amount,v_hours,v_label)
   returning * into v_claim;
  return pg_catalog.jsonb_build_object('already_claimed',false,'door',v_door,
    'reward_type',v_type,'reward_amount',v_amount,'reward_hours',v_hours,'reward_label',v_label);
end;
$$;

create or replace function public.vexora_award_xp(p_guild_id text,p_user_id text,p_amount integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_total integer; v_multiplier numeric := 1; v_awarded integer;
begin
 if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Discord-ID'; end if;
 if p_amount is null or p_amount < 1 or p_amount > 1000 then raise exception 'Ungültige XP-Menge'; end if;
 select coalesce(max(multiplier),1) into v_multiplier from public.vexora_advent_boosts
  where guild_id=p_guild_id and user_id=p_user_id and boost_type='xp' and expires_at>pg_catalog.now();
 v_awarded := pg_catalog.ceil(p_amount*v_multiplier)::integer;
 update public.vexora_job_profiles set total_xp=total_xp+v_awarded,updated_at=pg_catalog.now()
  where guild_id=p_guild_id and user_id=p_user_id and is_active=true returning total_xp into v_total;
 if not found then raise exception 'Kein aktiver Beruf vorhanden.'; end if;
 return pg_catalog.jsonb_build_object('total_xp',v_total,'awarded',v_awarded,'base_amount',p_amount,'multiplier',v_multiplier);
end;
$$;

create or replace function public.vexora_end_shift(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_shift public.vexora_duty_shifts%rowtype;
 v_profile public.vexora_job_profiles%rowtype;
 v_minutes integer; v_earned bigint; v_balance bigint; v_ended_at timestamptz:=pg_catalog.now();
 v_bank_balance bigint; v_path text; v_xp integer; v_level integer;
 v_added_xp integer; v_total_xp integer; v_xp_multiplier numeric:=1; v_money_multiplier numeric:=1;
begin
 select * into v_shift from public.vexora_duty_shifts where guild_id=p_guild_id and user_id=p_user_id and ended_at is null order by started_at desc limit 1 for update;
 if not found then raise exception 'Du bist aktuell nicht eingestempelt.'; end if;
 select * into v_profile from public.vexora_job_profiles where guild_id=p_guild_id and user_id=p_user_id for update;
 select coalesce(max(multiplier),1) into v_xp_multiplier from public.vexora_advent_boosts
  where guild_id=p_guild_id and user_id=p_user_id and boost_type='xp' and expires_at>v_ended_at;
 select coalesce(max(multiplier),1) into v_money_multiplier from public.vexora_advent_boosts
  where guild_id=p_guild_id and user_id=p_user_id and boost_type='money' and expires_at>v_ended_at;
 v_minutes:=greatest(1,pg_catalog.floor(extract(epoch from (v_ended_at-v_shift.started_at))/60)::integer);
 v_earned:=pg_catalog.floor((v_minutes::numeric*v_shift.hourly_rate::numeric/60)*v_money_multiplier)::bigint;
 v_path:=coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job));
 v_added_xp:=pg_catalog.ceil((pg_catalog.floor(v_minutes/5.0)::integer *
  case when v_path like '%trainer%' or v_path like '%dispatch%' then 4
   when v_path in ('police_undercover','police_traffic','military_sek','ems_emergency_paramedic','bus_driver') then 3
   when v_path like '%trainee%' then 1 else 2 end)*v_xp_multiplier)::integer;
 update public.vexora_duty_shifts set ended_at=v_ended_at,duration_minutes=v_minutes,earned=v_earned where id=v_shift.id;
 update public.vexora_job_profiles set balance=balance+v_earned,total_xp=total_xp+v_added_xp,updated_at=v_ended_at
  where guild_id=p_guild_id and user_id=p_user_id returning balance,total_xp into v_balance,v_total_xp;
 update public.vexora_bank_accounts set balance=balance+v_earned,updated_at=v_ended_at where guild_id=p_guild_id and user_id=p_user_id returning balance into v_bank_balance;
 insert into public.vexora_career_progress(guild_id,user_id,career_path,xp) values(p_guild_id,p_user_id,v_path,v_added_xp)
  on conflict(guild_id,user_id,career_path) do update set xp=public.vexora_career_progress.xp+excluded.xp,updated_at=v_ended_at;
 select xp into v_xp from public.vexora_career_progress where guild_id=p_guild_id and user_id=p_user_id and career_path=v_path;
 v_level:=case when v_xp>=1000 then 6 when v_xp>=650 then 5 when v_xp>=400 then 4 when v_xp>=200 then 3 when v_xp>=75 then 2 else 1 end;
 update public.vexora_job_profiles set career_path=v_path,career_xp=v_xp,career_level=v_level,
  rank_name=public.vexora_career_rank(v_path,v_level),hourly_rate=public.vexora_career_rate(v_path,v_level),updated_at=v_ended_at
  where guild_id=p_guild_id and user_id=p_user_id;
 return pg_catalog.jsonb_build_object('job',v_shift.job,'career_path',v_path,'started_at',v_shift.started_at,'ended_at',v_ended_at,
  'duration_minutes',v_minutes,'hourly_rate',v_shift.hourly_rate,'earned',v_earned,'balance',coalesce(v_bank_balance,v_balance),
  'xp_added',v_added_xp,'career_xp',v_xp,'career_level',v_level,'new_hourly_rate',public.vexora_career_rate(v_path,v_level),'total_xp',v_total_xp,
  'xp_multiplier',v_xp_multiplier,'money_multiplier',v_money_multiplier);
end;
$$;

create or replace function public.vexora_consume_ai_question(p_user_id text,p_usage_date date)
returns table(allowed boolean,used integer,daily_limit integer)
language plpgsql set search_path = '' as $$
declare v_count integer; v_bonus_remaining integer; v_bonus_used_today integer; v_limit integer; v_bonus_id bigint;
begin
 if p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Benutzer-ID'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user_id));
 select coalesce(sum(granted_questions-used_questions),0)::integer into v_bonus_remaining
  from public.vexora_advent_ai_bonus where user_id=p_user_id and expires_at>pg_catalog.now() and used_questions<granted_questions;
 select coalesce(bonus_question_count,0) into v_bonus_used_today
  from public.vexora_ai_daily_usage where user_id=p_user_id and usage_date=p_usage_date;
 v_limit := 25+v_bonus_remaining+coalesce(v_bonus_used_today,0);
 insert into public.vexora_ai_daily_usage as usage(user_id,usage_date,question_count,bonus_question_count)
  values(p_user_id,p_usage_date,1,0)
  on conflict(user_id,usage_date) do update set question_count=usage.question_count+1
  where usage.question_count<v_limit returning question_count into v_count;
 if found then
   if v_count>25 then
     update public.vexora_advent_ai_bonus set used_questions=used_questions+1
      where id=(select id from public.vexora_advent_ai_bonus
        where user_id=p_user_id and expires_at>pg_catalog.now() and used_questions<granted_questions
        order by expires_at,id limit 1 for update)
      returning id into v_bonus_id;
     if v_bonus_id is null then raise exception 'KI-Bonus ist aufgebraucht'; end if;
     update public.vexora_ai_daily_usage set bonus_question_count=bonus_question_count+1
      where user_id=p_user_id and usage_date=p_usage_date;
   end if;
   return query select true,v_count,v_limit;
 else
   select usage.question_count into v_count from public.vexora_ai_daily_usage as usage
    where usage.user_id=p_user_id and usage.usage_date=p_usage_date;
   return query select false,coalesce(v_count,v_limit),v_limit;
 end if;
end;
$$;

revoke all on function public.vexora_advent_status(text,text),public.vexora_advent_open(text,text),
 public.vexora_award_xp(text,text,integer),public.vexora_end_shift(text,text),
 public.vexora_consume_ai_question(text,date) from public,anon,authenticated;
grant execute on function public.vexora_advent_status(text,text),public.vexora_advent_open(text,text),
 public.vexora_award_xp(text,text,integer),public.vexora_end_shift(text,text),
 public.vexora_consume_ai_question(text,date) to service_role;
