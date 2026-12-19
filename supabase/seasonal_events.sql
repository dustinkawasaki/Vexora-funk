-- VEXORA seasonal gifts and 2026/2027 New Year event.
create table if not exists public.vexora_seasonal_gifts (
 event_key text not null,
 guild_id text not null check(guild_id ~ '^[0-9]{17,20}$'),
 user_id text not null check(user_id ~ '^[0-9]{17,20}$'),
 granted_at timestamptz not null default now(),
 primary key(event_key,guild_id,user_id)
);
create table if not exists public.vexora_seasonal_delivery (
 event_key text not null,guild_id text not null check(guild_id ~ '^[0-9]{17,20}$'),
 user_id text not null check(user_id ~ '^[0-9]{17,20}$'),
 status text not null default 'queued' check(status in ('queued','sent','failed')),
 attempts integer not null default 0,last_error text,created_at timestamptz not null default now(),sent_at timestamptz,
 primary key(event_key,guild_id,user_id)
);
create index if not exists vexora_seasonal_delivery_queue_idx on public.vexora_seasonal_delivery(event_key,guild_id,status,created_at);
create table if not exists public.vexora_seasonal_runs (
 event_key text not null,guild_id text not null check(guild_id ~ '^[0-9]{17,20}$'),
 member_cursor text,members_seeded boolean not null default false,announcement_sent_at timestamptz,
 updated_at timestamptz not null default now(),primary key(event_key,guild_id)
);
create table if not exists public.vexora_newyear_ai_limits (
 guild_id text not null check(guild_id ~ '^[0-9]{17,20}$'),user_id text not null check(user_id ~ '^[0-9]{17,20}$'),
 daily_limit integer not null check(daily_limit in (250,300)),starts_at timestamptz not null,expires_at timestamptz not null,
 primary key(guild_id,user_id)
);
alter table public.vexora_seasonal_gifts enable row level security;
alter table public.vexora_seasonal_delivery enable row level security;
alter table public.vexora_seasonal_runs enable row level security;
alter table public.vexora_newyear_ai_limits enable row level security;
revoke all on public.vexora_seasonal_gifts,public.vexora_seasonal_delivery,public.vexora_seasonal_runs,public.vexora_newyear_ai_limits from public,anon,authenticated;
grant all on public.vexora_seasonal_gifts,public.vexora_seasonal_delivery,public.vexora_seasonal_runs,public.vexora_newyear_ai_limits to service_role;
alter table public.vexora_advent_ai_bonus drop constraint if exists vexora_advent_ai_bonus_granted_questions_check;
alter table public.vexora_advent_ai_bonus add constraint vexora_advent_ai_bonus_granted_questions_check check(granted_questions between 1 and 300);

create or replace function public.vexora_claim_christmas_gift(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_inserted integer; v_now timestamptz:=pg_catalog.now();
begin
 if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Server- oder Benutzer-ID'; end if;
 if v_now < '2026-12-23 23:00:00+00'::timestamptz or v_now >= '2026-12-25 23:00:00+00'::timestamptz then raise exception 'Das Weihnachtsgeschenk kann nur am 24. und 25. Dezember abgeholt werden.'; end if;
 insert into public.vexora_seasonal_gifts(event_key,guild_id,user_id) values('christmas_2026',p_guild_id,p_user_id) on conflict do nothing;
 get diagnostics v_inserted = row_count;
 if v_inserted=0 then return pg_catalog.jsonb_build_object('already_claimed',true); end if;
 if not exists(select 1 from public.vexora_bank_accounts where guild_id=p_guild_id and user_id=p_user_id) then perform public.vexora_bank_open(p_guild_id,p_user_id,'VEXORA','Spieler','Spieler'); end if;
 update public.vexora_bank_accounts set balance=balance+2000,updated_at=v_now where guild_id=p_guild_id and user_id=p_user_id;
 update public.vexora_job_profiles set balance=balance+2000,updated_at=v_now where guild_id=p_guild_id and user_id=p_user_id;
 insert into public.vexora_player_progress(guild_id,user_id,total_xp,level,rank_name) values(p_guild_id,p_user_id,30,1,'Neuling')
 on conflict(guild_id,user_id) do update set total_xp=public.vexora_player_progress.total_xp+30,
 level=least(100,1+((public.vexora_player_progress.total_xp+30)/100)),
 rank_name=case when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=50 then 'Legende'
 when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=35 then 'Elite-Spieler'
 when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=20 then 'Veteran'
 when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=10 then 'Stammspieler'
 when least(100,1+((public.vexora_player_progress.total_xp+30)/100))>=5 then 'Aktiver Spieler' else 'Neuling' end,updated_at=v_now;
 insert into public.vexora_advent_ai_bonus(guild_id,user_id,granted_questions,expires_at) values(p_guild_id,p_user_id,150,v_now+interval '24 hours');
 return pg_catalog.jsonb_build_object('already_claimed',false,'money',2000,'xp',30,'ai_questions',150,'ai_expires_at',v_now+interval '24 hours');
end; $$;

create or replace function public.vexora_grant_newyear_reward(p_guild_id text,p_user_id text,p_is_owner boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_inserted integer; v_now timestamptz:=pg_catalog.now(); v_boost_expires timestamptz:='2027-01-01 15:00:00+00'::timestamptz;
 v_ai_start timestamptz:='2026-12-31 23:00:00+00'::timestamptz; v_ai_end timestamptz:='2027-01-07 23:00:00+00'::timestamptz;
begin
 if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Server- oder Benutzer-ID'; end if;
 if v_now < v_ai_start or v_now >= v_ai_end then raise exception 'Das Silvester-Event ist aktuell nicht aktiv.'; end if;
 insert into public.vexora_seasonal_gifts(event_key,guild_id,user_id) values('newyear_2027',p_guild_id,p_user_id) on conflict do nothing;
 get diagnostics v_inserted = row_count;
 if v_inserted=0 then return pg_catalog.jsonb_build_object('already_awarded',true); end if;
 if not exists(select 1 from public.vexora_bank_accounts where guild_id=p_guild_id and user_id=p_user_id) then perform public.vexora_bank_open(p_guild_id,p_user_id,'VEXORA','Spieler','Spieler'); end if;
 update public.vexora_bank_accounts set balance=balance+5000,updated_at=v_now where guild_id=p_guild_id and user_id=p_user_id;
 update public.vexora_job_profiles set balance=balance+5000,updated_at=v_now where guild_id=p_guild_id and user_id=p_user_id;
 insert into public.vexora_player_progress(guild_id,user_id,total_xp,level,rank_name) values(p_guild_id,p_user_id,100,2,'Neuling')
 on conflict(guild_id,user_id) do update set total_xp=public.vexora_player_progress.total_xp+100,
 level=least(100,1+((public.vexora_player_progress.total_xp+100)/100)),
 rank_name=case when least(100,1+((public.vexora_player_progress.total_xp+100)/100))>=50 then 'Legende'
 when least(100,1+((public.vexora_player_progress.total_xp+100)/100))>=35 then 'Elite-Spieler'
 when least(100,1+((public.vexora_player_progress.total_xp+100)/100))>=20 then 'Veteran'
 when least(100,1+((public.vexora_player_progress.total_xp+100)/100))>=10 then 'Stammspieler'
 when least(100,1+((public.vexora_player_progress.total_xp+100)/100))>=5 then 'Aktiver Spieler' else 'Neuling' end,updated_at=v_now;
 if v_boost_expires>v_now then insert into public.vexora_advent_boosts(guild_id,user_id,boost_type,multiplier,expires_at)
 values(p_guild_id,p_user_id,'xp',2,v_boost_expires),(p_guild_id,p_user_id,'money',2,v_boost_expires); end if;
 insert into public.vexora_newyear_ai_limits(guild_id,user_id,daily_limit,starts_at,expires_at)
 values(p_guild_id,p_user_id,case when coalesce(p_is_owner,false) then 300 else 250 end,v_ai_start,v_ai_end)
 on conflict(guild_id,user_id) do update set daily_limit=excluded.daily_limit,starts_at=excluded.starts_at,expires_at=excluded.expires_at;
 return pg_catalog.jsonb_build_object('already_awarded',false,'money',5000,'xp',100,'boost_expires_at',v_boost_expires,
 'ai_daily_limit',case when coalesce(p_is_owner,false) then 300 else 250 end,'ai_expires_at',v_ai_end);
end; $$;

create or replace function public.vexora_consume_ai_question(p_user_id text,p_usage_date date)
returns table(allowed boolean,used integer,daily_limit integer) language plpgsql set search_path = '' as $$
declare v_count integer; v_bonus_remaining integer; v_bonus_used_today integer; v_limit integer; v_bonus_id bigint; v_event_limit integer;
begin
 if p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Benutzer-ID'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user_id));
 select coalesce(sum(granted_questions-used_questions),0)::integer into v_bonus_remaining from public.vexora_advent_ai_bonus
 where user_id=p_user_id and expires_at>pg_catalog.now() and used_questions<granted_questions;
 select coalesce(bonus_question_count,0) into v_bonus_used_today from public.vexora_ai_daily_usage where user_id=p_user_id and usage_date=p_usage_date;
 select max(lim.daily_limit) into v_event_limit from public.vexora_newyear_ai_limits lim where lim.user_id=p_user_id and lim.starts_at<=pg_catalog.now() and lim.expires_at>pg_catalog.now();
 v_limit:=greatest(25+v_bonus_remaining+coalesce(v_bonus_used_today,0),coalesce(v_event_limit,25));
 insert into public.vexora_ai_daily_usage as usage(user_id,usage_date,question_count,bonus_question_count) values(p_user_id,p_usage_date,1,0)
 on conflict(user_id,usage_date) do update set question_count=usage.question_count+1 where usage.question_count<v_limit returning question_count into v_count;
 if found then
  if v_event_limit is null and v_count>25 then
   update public.vexora_advent_ai_bonus set used_questions=used_questions+1 where id=(select id from public.vexora_advent_ai_bonus
    where user_id=p_user_id and expires_at>pg_catalog.now() and used_questions<granted_questions order by expires_at,id limit 1 for update) returning id into v_bonus_id;
   if v_bonus_id is null then raise exception 'KI-Bonus ist aufgebraucht'; end if;
   update public.vexora_ai_daily_usage set bonus_question_count=bonus_question_count+1 where user_id=p_user_id and usage_date=p_usage_date;
  end if;
  return query select true,v_count,v_limit;
 else
  select usage.question_count into v_count from public.vexora_ai_daily_usage as usage where usage.user_id=p_user_id and usage.usage_date=p_usage_date;
  return query select false,coalesce(v_count,v_limit),v_limit;
 end if;
end; $$;
revoke all on function public.vexora_claim_christmas_gift(text,text),public.vexora_grant_newyear_reward(text,text,boolean),public.vexora_consume_ai_question(text,date) from public,anon,authenticated;
grant execute on function public.vexora_claim_christmas_gift(text,text),public.vexora_grant_newyear_reward(text,text,boolean),public.vexora_consume_ai_question(text,date) to service_role;
