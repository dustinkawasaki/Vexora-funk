-- VEXORA career, apprenticeship and global XP upgrade.
-- This migration has already been applied to the connected Supabase project.
alter table public.vexora_job_profiles
  add column if not exists total_xp integer not null default 0;
alter table public.vexora_job_profiles
  drop constraint if exists vexora_job_profiles_total_xp_check;
alter table public.vexora_job_profiles
  add constraint vexora_job_profiles_total_xp_check check (total_xp >= 0);

create or replace function public.vexora_initial_career(p_job text)
returns text language sql immutable set search_path = '' as $$
 select case p_job when 'police' then 'police_trainee'
  when 'fire' then 'fire_trainee' when 'ems' then 'ems_trainee'
  when 'military' then 'military_trainee' when 'trucker' then 'trucker_trainee'
  else null end
$$;

create or replace function public.vexora_career_family(p_path text)
returns text language sql immutable set search_path = '' as $$
 select case when p_path like 'police_%' then 'police'
  when p_path like 'fire_%' then 'fire' when p_path like 'ems_%' then 'ems'
  when p_path like 'military_%' then 'military'
  when p_path like 'trucker_%' or p_path in ('trucker','bus_driver','traffic_trainer') then 'trucker'
  else null end
$$;

create or replace function public.vexora_career_min_xp(p_path text)
returns integer language sql immutable set search_path = '' as $$
 select case p_path when 'police_traffic' then 150 when 'police_undercover' then 250
  when 'police_trainer' then 500 when 'fire_trainer' then 500
  when 'ems_emergency_paramedic' then 200 when 'ems_trainer' then 500
  when 'military_sek' then 300 when 'military_trainer' then 500
  when 'traffic_trainer' then 500 when 'bus_driver' then 100 else 0 end
$$;

create or replace function public.vexora_career_rank(p_path text,p_level integer)
returns text language sql immutable set search_path = '' as $$
 select (case p_path
  when 'police_trainee' then array['Polizei-Auszubildender','Polizei-Azubi II','Polizei-Azubi III','Fortgeschrittener Polizei-Azubi','Erfahrener Polizei-Azubi','Prüfungsbereit']
  when 'police_patrol' then array['Streifenpolizist','Erfahrener Streifenpolizist','Streifenführer','Einsatzspezialist','Polizeiexperte','Veteran']
  when 'police_officer' then array['Polizist','Erfahrener Polizist','Einsatzspezialist','Polizeiexperte','Leitender Polizist','Veteran']
  when 'police_undercover' then array['Undercover-Polizist','Erfahrener Ermittler','Verdeckter Ermittler','Spezialist','Leitender Ermittler','Veteran']
  when 'police_traffic' then array['Verkehrspolizist','Erfahrener Verkehrspolizist','Verkehrsspezialist','Leitender Verkehrspolizist','Verkehrsexperte','Veteran']
  when 'police_trainer' then array['Polizeiausbilder','Erfahrener Ausbilder','Lehrausbilder','Ausbildungsleiter','Ausbildungsexperte','Veteran']
  when 'fire_trainee' then array['Feuerwehr-Auszubildender','Feuerwehr-Azubi II','Feuerwehr-Azubi III','Fortgeschrittener Feuerwehr-Azubi','Erfahrener Feuerwehr-Azubi','Prüfungsbereit']
  when 'fire_firefighter' then array['Feuerwehrmann/-frau','Erfahrene Einsatzkraft','Truppführer','Gruppenführer','Brandexperte','Veteran']
  when 'fire_trainer' then array['Feuerwehrausbilder','Erfahrener Ausbilder','Lehrausbilder','Ausbildungsleiter','Ausbildungsexperte','Veteran']
  when 'ems_trainee' then array['Rettungsdienst-Auszubildender','Rettungsdienst-Azubi II','Rettungsdienst-Azubi III','Fortgeschrittener Rettungsdienst-Azubi','Erfahrener Rettungsdienst-Azubi','Prüfungsbereit']
  when 'ems_paramedic' then array['Sanitäter','Erfahrener Sanitäter','Rettungsprofi','Medizinischer Experte','Leitender Sanitäter','Veteran']
  when 'ems_emergency_paramedic' then array['Notarzt','Erfahrener Notarzt','Notfallmediziner','Leitender Notarzt','Medizinischer Experte','Veteran']
  when 'ems_trainer' then array['Rettungsdienst-Ausbilder','Erfahrener Ausbilder','Lehrausbilder','Ausbildungsleiter','Ausbildungsexperte','Veteran']
  when 'military_trainee' then array['Militär-Auszubildender','Rekrut II','Rekrut III','Fortgeschrittener Rekrut','Erfahrener Rekrut','Prüfungsbereit']
  when 'military_soldier' then array['Soldat','Erfahrener Soldat','Spezialist','Gruppenführer','Elite-Soldat','Veteran']
  when 'military_sek' then array['SEK-Einsatzkraft','Erfahrene SEK-Kraft','SEK-Spezialist','SEK-Gruppenführer','SEK-Experte','Veteran']
  when 'military_trainer' then array['Militärausbilder','Erfahrener Ausbilder','Lehrausbilder','Ausbildungsleiter','Ausbildungsexperte','Veteran']
  when 'trucker_trainee' then array['Fahrer-Auszubildender','Fahrer-Azubi II','Fahrer-Azubi III','Fortgeschrittener Fahrer-Azubi','Erfahrener Fahrer-Azubi','Prüfungsbereit']
  when 'trucker' then array['LKW-Fahrer','Erfahrener Fahrer','Profi-Fahrer','Transportexperte','Leitender Fahrer','Veteran']
  when 'bus_driver' then array['Busfahrer','Erfahrener Busfahrer','Linienprofi','Transportexperte','Leitender Busfahrer','Veteran']
  when 'traffic_trainer' then array['Fahrer-Ausbilder','Erfahrener Ausbilder','Lehrausbilder','Ausbildungsleiter','Ausbildungsexperte','Veteran']
  else array['Anwärter','Fortgeschritten','Erfahren','Fachkraft','Experte','Veteran'] end)
 [greatest(1,least(6,coalesce(p_level,1)))]
$$;

create or replace function public.vexora_career_rate(p_path text,p_level integer)
returns integer language sql immutable set search_path = '' as $$
 select (case p_path
  when 'police_trainee' then 10 when 'police_patrol' then 17 when 'police_officer' then 18
  when 'police_traffic' then 20 when 'police_undercover' then 22 when 'police_trainer' then 25
  when 'fire_trainee' then 10 when 'fire_firefighter' then 17 when 'fire_trainer' then 23
  when 'ems_trainee' then 10 when 'ems_paramedic' then 17 when 'ems_emergency_paramedic' then 23 when 'ems_trainer' then 24
  when 'military_trainee' then 11 when 'military_soldier' then 18 when 'military_sek' then 24 when 'military_trainer' then 25
  when 'trucker_trainee' then 9 when 'trucker' then 15 when 'bus_driver' then 16 when 'traffic_trainer' then 22
  else 15 end) + greatest(0,least(5,coalesce(p_level,1)-1))*2
$$;

create or replace function public.vexora_choose_job(p_guild_id text,p_user_id text,p_job text,p_hourly_rate integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_profile public.vexora_job_profiles%rowtype;
declare v_path text;
begin
 if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Discord-ID'; end if;
 if p_job not in ('police','fire','ems','trucker','military') then raise exception 'Unbekannter Beruf'; end if;
 v_path:=public.vexora_initial_career(p_job);
 insert into public.vexora_job_profiles(guild_id,user_id,job,hourly_rate,career_path,career_xp,career_level,rank_name)
 values(p_guild_id,p_user_id,p_job,public.vexora_career_rate(v_path,1),v_path,0,1,public.vexora_career_rank(v_path,1))
 on conflict(guild_id,user_id) do nothing;
 select * into v_profile from public.vexora_job_profiles where guild_id=p_guild_id and user_id=p_user_id for update;
 if v_profile.job<>p_job then raise exception 'Diese Person hat bereits einen anderen Beruf. Ein Berufswechsel muss separat durch die Leitstelle erfolgen.'; end if;
 update public.vexora_job_profiles set is_active=true,career_path=coalesce(career_path,v_path),
  rank_name=coalesce(rank_name,public.vexora_career_rank(v_path,1)),
  hourly_rate=case when career_path is null then public.vexora_career_rate(v_path,1) else hourly_rate end,
  updated_at=pg_catalog.now() where guild_id=p_guild_id and user_id=p_user_id;
 insert into public.vexora_career_progress(guild_id,user_id,career_path,xp) values(p_guild_id,p_user_id,v_path,0) on conflict do nothing;
 select * into v_profile from public.vexora_job_profiles where guild_id=p_guild_id and user_id=p_user_id;
 return pg_catalog.jsonb_build_object('job',v_profile.job,'career_path',v_profile.career_path,'rank_name',v_profile.rank_name,
  'service_number',v_profile.service_number,'hourly_rate',v_profile.hourly_rate,'balance',v_profile.balance,
  'total_xp',v_profile.total_xp,'is_active',true);
end;
$$;

create or replace function public.vexora_get_job_profile(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_profile public.vexora_job_profiles%rowtype;
declare v_shift public.vexora_duty_shifts%rowtype;
declare v_on_duty boolean:=false;
begin
 select * into v_profile from public.vexora_job_profiles where guild_id=p_guild_id and user_id=p_user_id;
 if not found then return pg_catalog.jsonb_build_object('has_job',false); end if;
 select * into v_shift from public.vexora_duty_shifts where guild_id=p_guild_id and user_id=p_user_id and ended_at is null order by started_at desc limit 1;
 v_on_duty:=found;
 return pg_catalog.jsonb_build_object('has_job',true,'job',v_profile.job,'career_path',v_profile.career_path,
  'career_xp',v_profile.career_xp,'career_level',v_profile.career_level,'rank_name',v_profile.rank_name,
  'total_xp',v_profile.total_xp,'service_number',v_profile.service_number,'hourly_rate',v_profile.hourly_rate,
  'balance',v_profile.balance,'is_active',v_profile.is_active,'on_duty',v_on_duty,
  'started_at',case when v_on_duty then v_shift.started_at else null end);
end;
$$;

create or replace function public.vexora_end_shift(p_guild_id text,p_user_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_shift public.vexora_duty_shifts%rowtype;
declare v_profile public.vexora_job_profiles%rowtype;
declare v_minutes integer;
declare v_earned bigint;
declare v_balance bigint;
declare v_ended_at timestamptz:=pg_catalog.now();
declare v_bank_balance bigint;
declare v_path text;
declare v_xp integer;
declare v_level integer;
declare v_added_xp integer;
declare v_total_xp integer;
begin
 select * into v_shift from public.vexora_duty_shifts where guild_id=p_guild_id and user_id=p_user_id and ended_at is null order by started_at desc limit 1 for update;
 if not found then raise exception 'Du bist aktuell nicht eingestempelt.'; end if;
 select * into v_profile from public.vexora_job_profiles where guild_id=p_guild_id and user_id=p_user_id for update;
 v_minutes:=greatest(1,pg_catalog.floor(extract(epoch from (v_ended_at-v_shift.started_at))/60)::integer);
 v_earned:=pg_catalog.floor((v_minutes::numeric*v_shift.hourly_rate::numeric)/60)::bigint;
 v_path:=coalesce(v_profile.career_path,public.vexora_initial_career(v_profile.job));
 v_added_xp:=pg_catalog.floor(v_minutes/5.0)::integer *
  case when v_path like '%trainer%' then 4 when v_path in ('police_undercover','police_traffic','military_sek','ems_emergency_paramedic','bus_driver') then 3
   when v_path like '%trainee%' then 1 else 2 end;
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
  'xp_added',v_added_xp,'career_xp',v_xp,'career_level',v_level,'new_hourly_rate',public.vexora_career_rate(v_path,v_level),'total_xp',v_total_xp);
end;
$$;

create or replace function public.vexora_award_xp(p_guild_id text,p_user_id text,p_amount integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_total integer;
begin
 if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then raise exception 'Ungültige Discord-ID'; end if;
 if p_amount is null or p_amount<1 or p_amount>1000 then raise exception 'Ungültige XP-Menge'; end if;
 update public.vexora_job_profiles set total_xp=total_xp+p_amount,updated_at=pg_catalog.now()
  where guild_id=p_guild_id and user_id=p_user_id and is_active=true returning total_xp into v_total;
 if not found then raise exception 'Kein aktiver Beruf vorhanden.'; end if;
 return pg_catalog.jsonb_build_object('total_xp',v_total,'awarded',p_amount);
end;
$$;

create or replace function public.vexora_change_career(p_guild_id text,p_user_id text,p_career_path text,p_allow_locked boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_profile public.vexora_job_profiles%rowtype;
declare v_xp integer;
declare v_level integer;
begin
 select * into v_profile from public.vexora_job_profiles where guild_id=p_guild_id and user_id=p_user_id for update;
 if not found or not v_profile.is_active then raise exception 'Kein aktiver Beruf vorhanden.'; end if;
 if exists(select 1 from public.vexora_duty_shifts where guild_id=p_guild_id and user_id=p_user_id and ended_at is null) then
  raise exception 'Mitglieder müssen vor einer Beförderung oder Degradierung ausstempeln.';
 end if;
 if public.vexora_career_family(p_career_path) is distinct from v_profile.job then raise exception 'Die Spezialisierung gehört zu einem anderen Berufszweig.'; end if;
 if not p_allow_locked and coalesce(v_profile.career_xp,0)<public.vexora_career_min_xp(p_career_path) then raise exception 'Diese Laufbahn ist noch nicht freigeschaltet.'; end if;
 insert into public.vexora_career_progress(guild_id,user_id,career_path,xp) values(p_guild_id,p_user_id,p_career_path,0) on conflict do nothing;
 select xp into v_xp from public.vexora_career_progress where guild_id=p_guild_id and user_id=p_user_id and career_path=p_career_path;
 v_xp:=coalesce(v_xp,0);
 v_level:=case when v_xp>=1000 then 6 when v_xp>=650 then 5 when v_xp>=400 then 4 when v_xp>=200 then 3 when v_xp>=75 then 2 else 1 end;
 update public.vexora_job_profiles set career_path=p_career_path,career_xp=v_xp,career_level=v_level,
  rank_name=public.vexora_career_rank(p_career_path,v_level),hourly_rate=public.vexora_career_rate(p_career_path,v_level),updated_at=pg_catalog.now()
  where guild_id=p_guild_id and user_id=p_user_id;
 return pg_catalog.jsonb_build_object('career_path',p_career_path,'career_xp',v_xp,'career_level',v_level,
  'rank_name',public.vexora_career_rank(p_career_path,v_level),'hourly_rate',public.vexora_career_rate(p_career_path,v_level));
end;
$$;

revoke all on function public.vexora_award_xp(text,text,integer) from public,anon,authenticated;
grant execute on function public.vexora_award_xp(text,text,integer) to service_role;
