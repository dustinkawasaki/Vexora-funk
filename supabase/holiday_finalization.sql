-- Global Christmas claim + premium Advent door 24 + automatic command retirement.
create table if not exists public.vexora_global_gift_claims (
 event_key text not null,
 user_id text not null check(user_id ~ '^[0-9]{17,20}$'),
 claimed_guild_id text not null check(claimed_guild_id ~ '^[0-9]{17,20}$'),
 claimed_at timestamptz not null default pg_catalog.now(),
 primary key(event_key,user_id)
);
alter table public.vexora_global_gift_claims enable row level security;
revoke all on public.vexora_global_gift_claims from public,anon,authenticated;
grant all on public.vexora_global_gift_claims to service_role;

create or replace function public.vexora_claim_christmas_gift(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_inserted integer; v_now timestamptz:=pg_catalog.now(); v_claimed_guild text;
begin
 if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then
  raise exception 'Ungültige Server- oder Benutzer-ID';
 end if;
 if v_now < '2026-12-23 23:00:00+00'::timestamptz or v_now >= '2026-12-25 23:00:00+00'::timestamptz then
  raise exception 'Das Weihnachtsgeschenk kann nur am 24. Dezember abgeholt werden.';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user_id));
 insert into public.vexora_global_gift_claims(event_key,user_id,claimed_guild_id)
  values('christmas_2026',p_user_id,p_guild_id) on conflict(event_key,user_id) do nothing;
 get diagnostics v_inserted = row_count;
 if v_inserted=0 then
  select claimed_guild_id into v_claimed_guild from public.vexora_global_gift_claims
   where event_key='christmas_2026' and user_id=p_user_id;
  return pg_catalog.jsonb_build_object('already_claimed',true,'claimed_guild_id',v_claimed_guild);
 end if;
 if not exists(select 1 from public.vexora_bank_accounts where guild_id=p_guild_id and user_id=p_user_id) then
  perform public.vexora_bank_open(p_guild_id,p_user_id,'VEXORA','Spieler','Spieler');
 end if;
 update public.vexora_bank_accounts set balance=balance+2000,updated_at=v_now
  where guild_id=p_guild_id and user_id=p_user_id;
 update public.vexora_job_profiles set balance=balance+2000,updated_at=v_now
  where guild_id=p_guild_id and user_id=p_user_id;
 insert into public.vexora_player_progress(guild_id,user_id,total_xp,level,rank_name)
  values(p_guild_id,p_user_id,30,1,'Neuling')
 on conflict(guild_id,user_id) do update set
  total_xp=public.vexora_player_progress.total_xp+30,
  level=least(100,1+((public.vexora_player_progress.total_xp+30)/100)),
  rank_name=case when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=50 then 'Legende'
   when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=35 then 'Elite-Spieler'
   when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=20 then 'Veteran'
   when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=10 then 'Stammspieler'
   when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=5 then 'Aktiver Spieler' else 'Neuling' end,
  updated_at=v_now;
 insert into public.vexora_advent_ai_bonus(guild_id,user_id,granted_questions,expires_at)
  values(p_guild_id,p_user_id,150,v_now+interval '24 hours');
 return pg_catalog.jsonb_build_object('already_claimed',false,'money',2000,'xp',30,
  'ai_questions',150,'ai_expires_at',v_now+interval '24 hours');
end; $$;

alter table public.vexora_advent_claims drop constraint if exists vexora_advent_claims_reward_type_check;
alter table public.vexora_advent_claims add constraint vexora_advent_claims_reward_type_check
 check(reward_type in ('xp','money','xp_boost','money_boost','ai_extra','mega'));
alter table public.vexora_advent_ai_bonus drop constraint if exists vexora_advent_ai_bonus_granted_questions_check;
alter table public.vexora_advent_ai_bonus add constraint vexora_advent_ai_bonus_granted_questions_check
 check(granted_questions between 1 and 500);

create or replace function public.vexora_advent_open(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_today date := (pg_catalog.now() at time zone 'Europe/Berlin')::date;
 v_year integer; v_door integer; v_types text[]; v_type text;
 v_amount integer:=0; v_hours integer:=0; v_label text;
 v_profile public.vexora_job_profiles%rowtype; v_claim public.vexora_advent_claims%rowtype;
 v_xp integer; v_level integer; v_now timestamptz:=pg_catalog.now();
begin
 if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then
  raise exception 'Ungültige Server- oder Benutzer-ID';
 end if;
 if pg_catalog.date_part('month',v_today)<>12 or pg_catalog.date_part('day',v_today) not between 1 and 24 then
  raise exception 'Der Adventskalender ist nur vom 1. bis 24. Dezember geöffnet.';
 end if;
 v_year:=pg_catalog.date_part('year',v_today)::integer;
 v_door:=pg_catalog.date_part('day',v_today)::integer;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_guild_id),pg_catalog.hashtext(p_user_id));
 select * into v_claim from public.vexora_advent_claims
  where guild_id=p_guild_id and user_id=p_user_id and advent_year=v_year and door=v_door;
 if found then
  return pg_catalog.jsonb_build_object('already_claimed',true,'door',v_door,
   'reward_type',v_claim.reward_type,'reward_amount',v_claim.reward_amount,
   'reward_hours',v_claim.reward_hours,'reward_label',v_claim.reward_label);
 end if;

 -- The final door is a guaranteed premium bundle, never a random small reward.
 if v_door=24 then
  if not exists(select 1 from public.vexora_bank_accounts where guild_id=p_guild_id and user_id=p_user_id) then
   perform public.vexora_bank_open(p_guild_id,p_user_id,'VEXORA','Spieler','Spieler');
  end if;
  update public.vexora_bank_accounts set balance=balance+10000,updated_at=v_now
   where guild_id=p_guild_id and user_id=p_user_id;
  update public.vexora_job_profiles set balance=balance+10000,updated_at=v_now
   where guild_id=p_guild_id and user_id=p_user_id;
  insert into public.vexora_player_progress(guild_id,user_id,total_xp,level,rank_name)
   values(p_guild_id,p_user_id,1000,11,'Stammspieler')
  on conflict(guild_id,user_id) do update set
   total_xp=public.vexora_player_progress.total_xp+1000,
   level=least(100,1+((public.vexora_player_progress.total_xp+1000)/100)),
   rank_name=case when least(100,1+((public.vexora_player_progress.total_xp+1000)/100))>=50 then 'Legende'
    when least(100,1+((public.vexora_player_progress.total_xp+1000)/100))>=35 then 'Elite-Spieler'
    when least(100,1+((public.vexora_player_progress.total_xp+1000)/100))>=20 then 'Veteran'
    when least(100,1+((public.vexora_player_progress.total_xp+1000)/100))>=10 then 'Stammspieler'
    when least(100,1+((public.vexora_player_progress.total_xp+1000)/100))>=5 then 'Aktiver Spieler' else 'Neuling' end,
   updated_at=v_now;
  insert into public.vexora_advent_ai_bonus(guild_id,user_id,granted_questions,expires_at)
   values(p_guild_id,p_user_id,500,v_now+interval '7 days');
  insert into public.vexora_advent_boosts(guild_id,user_id,boost_type,multiplier,expires_at)
   values(p_guild_id,p_user_id,'xp',2,v_now+interval '24 hours'),
         (p_guild_id,p_user_id,'money',2,v_now+interval '24 hours');
  v_type:='mega'; v_amount:=10000; v_hours:=168;
  v_label:='VEXORA MEGA-GESCHENK: 10.000 € + 1.000 XP + 500 KI-Anfragen (7 Tage) + 2x XP und Geld (24 Stunden)';
  insert into public.vexora_advent_claims(guild_id,user_id,advent_year,door,reward_type,reward_amount,reward_hours,reward_label)
   values(p_guild_id,p_user_id,v_year,v_door,v_type,v_amount,v_hours,v_label) returning * into v_claim;
  return pg_catalog.jsonb_build_object('already_claimed',false,'door',v_door,'reward_type',v_type,
   'reward_amount',v_amount,'reward_hours',v_hours,'reward_label',v_label);
 end if;

 select * into v_profile from public.vexora_job_profiles
  where guild_id=p_guild_id and user_id=p_user_id and is_active=true;
 if found then
  v_types:=array['xp','xp','money','money','xp_boost','xp_boost','money_boost','money_boost','ai_extra','ai_extra'];
 else
  v_types:=array['xp_boost','xp_boost','money_boost','money_boost','ai_extra','ai_extra'];
 end if;
 v_type:=v_types[1+pg_catalog.floor(pg_catalog.random()*pg_catalog.array_length(v_types,1))::integer];
 if v_type='xp' then
  v_amount:=case when pg_catalog.random()<0.5 then 50 else 100 end;
  v_label:=v_amount::text||' XP';
  update public.vexora_job_profiles set total_xp=total_xp+v_amount,career_xp=career_xp+v_amount,updated_at=v_now
   where guild_id=p_guild_id and user_id=p_user_id;
  insert into public.vexora_career_progress(guild_id,user_id,career_path,xp)
   values(p_guild_id,p_user_id,coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job)),v_amount)
   on conflict(guild_id,user_id,career_path) do update set xp=public.vexora_career_progress.xp+excluded.xp,updated_at=v_now;
  select xp into v_xp from public.vexora_career_progress where guild_id=p_guild_id and user_id=p_user_id
   and career_path=coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job));
  v_level:=case when v_xp>=1000 then 6 when v_xp>=650 then 5 when v_xp>=400 then 4 when v_xp>=200 then 3 when v_xp>=75 then 2 else 1 end;
  update public.vexora_job_profiles set career_xp=v_xp,career_level=v_level,
   rank_name=public.vexora_career_rank(coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job)),v_level),
   hourly_rate=public.vexora_career_rate(coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job)),v_level),updated_at=v_now
   where guild_id=p_guild_id and user_id=p_user_id;
 elsif v_type='money' then
  v_amount:=case when pg_catalog.random()<0.5 then 100 else 250 end; v_label:=v_amount::text||' €';
  update public.vexora_job_profiles set balance=balance+v_amount,updated_at=v_now where guild_id=p_guild_id and user_id=p_user_id;
  update public.vexora_bank_accounts set balance=balance+v_amount,updated_at=v_now where guild_id=p_guild_id and user_id=p_user_id;
 elsif v_type='xp_boost' then
  v_hours:=case when pg_catalog.random()<0.5 then 6 else 24 end; v_label:='Doppelte XP für '||v_hours::text||' Stunden';
  insert into public.vexora_advent_boosts(guild_id,user_id,boost_type,multiplier,expires_at)
   values(p_guild_id,p_user_id,'xp',2,v_now+pg_catalog.make_interval(hours=>v_hours));
 elsif v_type='money_boost' then
  v_hours:=case when pg_catalog.random()<0.5 then 6 else 24 end; v_label:='Doppelter Verdienst für '||v_hours::text||' Stunden';
  insert into public.vexora_advent_boosts(guild_id,user_id,boost_type,multiplier,expires_at)
   values(p_guild_id,p_user_id,'money',2,v_now+pg_catalog.make_interval(hours=>v_hours));
 else
  v_amount:=case when pg_catalog.random()<0.5 then 5 else 10 end; v_hours:=168;
  v_label:='+'||v_amount::text||' KI-Anfragen (7 Tage gültig)';
  insert into public.vexora_advent_ai_bonus(guild_id,user_id,granted_questions,expires_at)
   values(p_guild_id,p_user_id,v_amount,v_now+pg_catalog.make_interval(hours=>v_hours));
 end if;
 insert into public.vexora_advent_claims(guild_id,user_id,advent_year,door,reward_type,reward_amount,reward_hours,reward_label)
  values(p_guild_id,p_user_id,v_year,v_door,v_type,v_amount,v_hours,v_label) returning * into v_claim;
 return pg_catalog.jsonb_build_object('already_claimed',false,'door',v_door,'reward_type',v_type,
  'reward_amount',v_amount,'reward_hours',v_hours,'reward_label',v_label);
end; $$;


create or replace function public.vexora_christmas_gift_status(p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $
declare v_guild text; v_claimed_at timestamptz;
begin
 if p_user_id !~ '^[0-9]{17,20}
grant execute on function public.vexora_claim_christmas_gift(text,text),public.vexora_advent_open(text,text),public.vexora_christmas_gift_status(text) to service_role;
 then raise exception 'Ungültige Benutzer-ID'; end if;
 select claimed_guild_id,claimed_at into v_guild,v_claimed_at from public.vexora_global_gift_claims
  where event_key='christmas_2026' and user_id=p_user_id;
 return pg_catalog.jsonb_build_object('already_claimed',v_guild is not null,'claimed_guild_id',v_guild,'claimed_at',v_claimed_at);
end; $;

revoke all on function public.vexora_claim_christmas_gift(text,text),public.vexora_advent_open(text,text),public.vexora_christmas_gift_status(text) from public,anon,authenticated;
grant execute on function public.vexora_claim_christmas_gift(text,text),public.vexora_advent_open(text,text) to service_role;
