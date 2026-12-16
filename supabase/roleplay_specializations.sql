-- VEXORA roleplay additions: Leitstellen service numbers and XP-gated specialist paths.
-- Run once in Supabase SQL Editor after the existing duty/career migrations.

-- Allow the service-number registry to store dispatcher numbers.
alter table public.vexora_job_service_numbers
  drop constraint if exists vexora_job_service_numbers_job_check;
alter table public.vexora_job_service_numbers
  add constraint vexora_job_service_numbers_job_check
  check (job in ('police','fire','ems','trucker','military','dispatcher'));

-- Give dispatcher profiles their own LS service number instead of leaving them without one.
create or replace function public.vexora_assign_service_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_prefix text;
  v_candidate text;
  v_attempt integer;
begin
  if tg_op = 'UPDATE' and old.service_number is not null
     and new.job is distinct from old.job then
    update public.vexora_job_service_numbers
       set revoked_at = coalesce(revoked_at, pg_catalog.now())
     where guild_id = old.guild_id and user_id = old.user_id
       and service_number = old.service_number and revoked_at is null;
    new.service_number := null;
  end if;

  v_prefix := case new.job
    when 'police' then 'POL'
    when 'fire' then 'FW'
    when 'ems' then 'RD'
    when 'trucker' then 'LKW'
    when 'military' then 'MIL'
    when 'dispatcher' then 'LS'
    else null
  end;

  if new.is_active and new.service_number is null then
    if v_prefix is null then
      raise exception 'Unbekannter Beruf für Dienstnummer';
    end if;

    select service_number into v_candidate
      from public.vexora_job_service_numbers
     where guild_id = new.guild_id and user_id = new.user_id and job = new.job
     order by issued_at desc
     limit 1
     for update;

    if v_candidate is not null then
      update public.vexora_job_service_numbers
         set revoked_at = null
       where guild_id = new.guild_id and user_id = new.user_id
         and job = new.job and service_number = v_candidate;
      new.service_number := v_candidate;
    else
      for v_attempt in 1..100 loop
        v_candidate := v_prefix || '-' || lpad((1000 + floor(pg_catalog.random() * 9000))::integer::text, 4, '0');
        insert into public.vexora_job_service_numbers(guild_id,user_id,job,service_number)
        values(new.guild_id,new.user_id,new.job,v_candidate)
        on conflict (guild_id,service_number) do nothing;
        if found then
          new.service_number := v_candidate;
          exit;
        end if;
      end loop;
      if new.service_number is null then
        raise exception 'Es konnte keine freie Dienstnummer erzeugt werden. Bitte erneut versuchen.';
      end if;
    end if;
  end if;
  return new;
end;
$function$;

-- Preserve existing career logic while adding the fire incident-command specialization.
do $$
begin
  if to_regprocedure('public.vexora_career_min_xp_previous(text)') is null then
    alter function public.vexora_career_min_xp(text) rename to vexora_career_min_xp_previous;
  end if;
  if to_regprocedure('public.vexora_career_rank_previous(text,integer)') is null then
    alter function public.vexora_career_rank(text,integer) rename to vexora_career_rank_previous;
  end if;
  if to_regprocedure('public.vexora_career_rate_previous(text,integer)') is null then
    alter function public.vexora_career_rate(text,integer) rename to vexora_career_rate_previous;
  end if;
end
$$;

create or replace function public.vexora_career_min_xp(p_path text)
returns integer language sql immutable set search_path = '' as $$
  select case p_path
    when 'fire_incident_command' then 300
    else public.vexora_career_min_xp_previous(p_path)
  end
$$;

create or replace function public.vexora_career_rank(p_path text,p_level integer)
returns text language sql immutable set search_path = '' as $$
  select case when p_path = 'fire_incident_command'
    then (array['Feuerwehr-Einsatzkraft','Erfahrene Einsatzkraft','Einsatzleiter-Anwärter','Einsatzleiter','Leitender Einsatzleiter','Leitung Einsatzdienst'])
      [greatest(1,least(6,coalesce(p_level,1)))]
    else public.vexora_career_rank_previous(p_path,p_level)
  end
$$;

create or replace function public.vexora_career_rate(p_path text,p_level integer)
returns integer language sql immutable set search_path = '' as $$
  select case when p_path = 'fire_incident_command'
    then 18 + greatest(0,least(5,coalesce(p_level,1)-1))*2
    else public.vexora_career_rate_previous(p_path,p_level)
  end
$$;

revoke all on function public.vexora_career_min_xp(text) from public,anon,authenticated;
revoke all on function public.vexora_career_rank(text,integer) from public,anon,authenticated;
revoke all on function public.vexora_career_rate(text,integer) from public,anon,authenticated;
grant execute on function public.vexora_career_min_xp(text) to service_role;
grant execute on function public.vexora_career_rank(text,integer) to service_role;
grant execute on function public.vexora_career_rate(text,integer) to service_role;


-- All three departmental dispatch careers belong to the shared dispatcher job profile.
create or replace function public.vexora_career_family(p_path text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_path in ('dispatcher','police_dispatch','fire_dispatch','ems_dispatch') then 'dispatcher'
    when p_path like 'police_%' then 'police'
    when p_path like 'fire_%' then 'fire'
    when p_path like 'ems_%' then 'ems'
    when p_path like 'military_%' then 'military'
    when p_path like 'trucker_%' or p_path in ('trucker','bus_driver','traffic_trainer') then 'trucker'
    else null
  end
$$;
