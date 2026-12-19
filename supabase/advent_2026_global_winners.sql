-- Global Advent 2026 draw: exactly three unique worldwide winners.
create table if not exists public.vexora_advent_2026_participants (
 event_key text not null default 'advent_2026_door_24',
 user_id text not null check(user_id ~ '^[0-9]{17,20}$'),
 registered_at timestamptz not null default now(),
 primary key(event_key,user_id)
);
create table if not exists public.vexora_advent_2026_winners (
 event_key text not null default 'advent_2026_door_24',
 user_id text not null check(user_id ~ '^[0-9]{17,20}$'),
 tier text not null check(tier in ('legendary','rare','special')),
 daily_ai_bonus integer not null check(daily_ai_bonus in (10,20,40)),
 participant_count integer not null check(participant_count>=3),
 drawn_at timestamptz not null default now(),
 primary key(event_key,user_id), unique(event_key,tier),
 check((tier='legendary' and daily_ai_bonus=40) or (tier='rare' and daily_ai_bonus=20) or (tier='special' and daily_ai_bonus=10))
);
create table if not exists public.vexora_advent_2026_winner_delivery (
 event_key text not null,user_id text not null,tier text not null,daily_ai_bonus integer not null,
 participant_count integer not null,status text not null default 'queued' check(status in ('queued','sending','sent','failed')),
 attempts integer not null default 0,last_error text,created_at timestamptz not null default now(),sent_at timestamptz,
 primary key(event_key,user_id)
);
alter table public.vexora_advent_2026_participants enable row level security;
alter table public.vexora_advent_2026_winners enable row level security;
alter table public.vexora_advent_2026_winner_delivery enable row level security;
revoke all on public.vexora_advent_2026_participants,public.vexora_advent_2026_winners,public.vexora_advent_2026_winner_delivery from public,anon,authenticated;
grant all on public.vexora_advent_2026_participants,public.vexora_advent_2026_winners,public.vexora_advent_2026_winner_delivery to service_role;

create or replace function public.vexora_register_advent_2026_participant()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.advent_year=2026 and new.door=24 then
  insert into public.vexora_advent_2026_participants(event_key,user_id)
  values('advent_2026_door_24',new.user_id) on conflict(event_key,user_id) do nothing;
 end if;
 return new;
end;
$$;
drop trigger if exists vexora_advent_2026_participant_trigger on public.vexora_advent_claims;
create trigger vexora_advent_2026_participant_trigger after insert on public.vexora_advent_claims
for each row execute function public.vexora_register_advent_2026_participant();

create or replace function public.vexora_draw_advent_2026_winners()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 v_now timestamptz:=pg_catalog.now(); v_count integer; v_existing integer;
 v_winners jsonb:='[]'::jsonb; v_row record;
 v_tiers text[]:=array['legendary','rare','special']; v_bonuses integer[]:=array[40,20,10]; v_i integer;
begin
 if v_now<'2026-12-24 23:00:00+00'::timestamptz then
  return pg_catalog.jsonb_build_object('drawn',false,'reason','not_closed');
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('advent_2026_door_24_global_draw'));
 select count(*)::integer into v_existing from public.vexora_advent_2026_winners where event_key='advent_2026_door_24';
 if v_existing=3 then
  return pg_catalog.jsonb_build_object('drawn',true,'already_drawn',true,'winners',(
   select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('user_id',user_id,'tier',tier,'daily_ai_bonus',daily_ai_bonus,'participant_count',participant_count)),'[]'::jsonb)
   from public.vexora_advent_2026_winners where event_key='advent_2026_door_24'));
 end if;
 select count(*)::integer into v_count from public.vexora_advent_2026_participants where event_key='advent_2026_door_24';
 if v_count<3 then return pg_catalog.jsonb_build_object('drawn',false,'reason','not_enough_participants','participant_count',v_count); end if;
 for v_i in 1..3 loop
  select p.user_id into v_row from public.vexora_advent_2026_participants p
  where p.event_key='advent_2026_door_24' and not exists(
   select 1 from public.vexora_advent_2026_winners w where w.event_key=p.event_key and w.user_id=p.user_id)
  order by pg_catalog.random() limit 1;
  insert into public.vexora_advent_2026_winners(event_key,user_id,tier,daily_ai_bonus,participant_count)
  values('advent_2026_door_24',v_row.user_id,v_tiers[v_i],v_bonuses[v_i],v_count);
  insert into public.vexora_advent_2026_winner_delivery(event_key,user_id,tier,daily_ai_bonus,participant_count)
  values('advent_2026_door_24',v_row.user_id,v_tiers[v_i],v_bonuses[v_i],v_count) on conflict(event_key,user_id) do nothing;
  v_winners:=v_winners||pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
   'user_id',v_row.user_id,'tier',v_tiers[v_i],'daily_ai_bonus',v_bonuses[v_i],'participant_count',v_count,
   'tier_probability_percent',round(100.0/v_count,4),'any_prize_probability_percent',round(300.0/v_count,4)));
 end loop;
 return pg_catalog.jsonb_build_object('drawn',true,'already_drawn',false,'participant_count',v_count,'winners',v_winners);
end;
$$;

-- Permanent global Advent bonus is added to the existing daily AI quota.
create or replace function public.vexora_consume_ai_question(p_user_id text,p_usage_date date)
returns table(allowed boolean,used integer,daily_limit integer)
language plpgsql set search_path = '' as $$
declare
 v_count integer; v_bonus_remaining integer; v_bonus_used_today integer;
 v_limit integer; v_bonus_id bigint; v_event_limit integer; v_permanent_bonus integer;
begin
 if p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Benutzer-ID'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_user_id));
 select coalesce(sum(granted_questions-used_questions),0)::integer into v_bonus_remaining
 from public.vexora_advent_ai_bonus where user_id=p_user_id and expires_at>pg_catalog.now() and used_questions<granted_questions;
 select coalesce(bonus_question_count,0) into v_bonus_used_today from public.vexora_ai_daily_usage
 where user_id=p_user_id and usage_date=p_usage_date;
 select coalesce(sum(daily_ai_bonus),0)::integer into v_permanent_bonus
 from public.vexora_advent_2026_winners where user_id=p_user_id and event_key='advent_2026_door_24';
 select max(lim.daily_limit) into v_event_limit from public.vexora_newyear_ai_limits lim
 where lim.user_id=p_user_id and lim.starts_at<=pg_catalog.now() and lim.expires_at>pg_catalog.now();
 v_limit:=greatest(25+v_permanent_bonus+v_bonus_remaining+coalesce(v_bonus_used_today,0),coalesce(v_event_limit,25));
 insert into public.vexora_ai_daily_usage as usage(user_id,usage_date,question_count,bonus_question_count)
 values(p_user_id,p_usage_date,1,0)
 on conflict(user_id,usage_date) do update set question_count=usage.question_count+1
 where usage.question_count<v_limit returning question_count into v_count;
 if found then
  if v_event_limit is null and v_count>25+v_permanent_bonus then
   update public.vexora_advent_ai_bonus set used_questions=used_questions+1
   where id=(select id from public.vexora_advent_ai_bonus where user_id=p_user_id
    and expires_at>pg_catalog.now() and used_questions<granted_questions order by expires_at,id limit 1 for update)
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
revoke all on function public.vexora_register_advent_2026_participant(),public.vexora_draw_advent_2026_winners(),public.vexora_consume_ai_question(text,date) from public,anon,authenticated;
grant execute on function public.vexora_draw_advent_2026_winners(),public.vexora_consume_ai_question(text,date) to service_role;
