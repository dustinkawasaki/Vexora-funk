-- VEXORA Bot: Leitstelle als regulärer Beruf ohne Dienstnummer.
-- Die Dienstzeit läuft über dieselben Schicht-, Lohn- und XP-Funktionen wie andere Berufe.

alter table public.vexora_job_profiles
  drop constraint if exists vexora_job_profiles_job_check;
alter table public.vexora_job_profiles
  add constraint vexora_job_profiles_job_check
  check (job in ('police','fire','ems','trucker','military','dispatcher'));

alter table public.vexora_duty_shifts
  drop constraint if exists vexora_duty_shifts_job_check;
alter table public.vexora_duty_shifts
  add constraint vexora_duty_shifts_job_check
  check (job in ('police','fire','ems','trucker','military','dispatcher'));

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

  if new.job = 'dispatcher' then
    new.service_number := null;
  elsif new.is_active and new.service_number is null then
    v_prefix := case new.job
      when 'police' then 'POL'
      when 'fire' then 'FW'
      when 'ems' then 'RD'
      when 'trucker' then 'LKW'
      when 'military' then 'MIL'
      else null
    end;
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

create or replace function public.vexora_initial_career(p_job text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_job
    when 'police' then 'police_trainee'
    when 'fire' then 'fire_trainee'
    when 'ems' then 'ems_trainee'
    when 'military' then 'military_trainee'
    when 'trucker' then 'trucker_trainee'
    when 'dispatcher' then 'dispatcher'
    else null
  end
$$;

create or replace function public.vexora_career_family(p_path text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_path = 'dispatcher' then 'dispatcher'
    when p_path like 'police_%' then 'police'
    when p_path like 'fire_%' then 'fire'
    when p_path like 'ems_%' then 'ems'
    when p_path like 'military_%' then 'military'
    when p_path like 'trucker_%' or p_path in ('trucker','bus_driver','traffic_trainer') then 'trucker'
    else null
  end
$$;

do $$
begin
  if to_regprocedure('public.vexora_career_rank_legacy(text,integer)') is null then
    alter function public.vexora_career_rank(text,integer) rename to vexora_career_rank_legacy;
  end if;
  if to_regprocedure('public.vexora_career_rate_legacy(text,integer)') is null then
    alter function public.vexora_career_rate(text,integer) rename to vexora_career_rate_legacy;
  end if;
end
$$;

create or replace function public.vexora_career_rank(p_path text,p_level integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_path = 'dispatcher' then
      (array['Leitstellenmitarbeiter','Erfahrener Leitstellenmitarbeiter','Disponent','Erfahrener Disponent','Schichtleitung Leitstelle','Leitstellenleitung'])
        [greatest(1,least(6,coalesce(p_level,1)))]
    else public.vexora_career_rank_legacy(p_path,p_level)
  end
$$;

create or replace function public.vexora_career_rate(p_path text,p_level integer)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_path = 'dispatcher' then
      15 + greatest(0,least(5,coalesce(p_level,1)-1))*2
    else public.vexora_career_rate_legacy(p_path,p_level)
  end
$$;

create or replace function public.vexora_sync_dispatcher_job(p_guild_id text,p_user_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.vexora_job_profiles%rowtype;
  v_profile_exists boolean := false;
  v_open_shift boolean := false;
  v_xp integer := 0;
  v_level integer := 1;
  v_existing_balance bigint := 0;
begin
  if p_guild_id !~ '^[0-9]{17,20}$' or p_user_id !~ '^[0-9]{17,20}$' then
    raise exception 'Ungültige Server- oder Benutzer-ID';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_guild_id),pg_catalog.hashtext(p_user_id));

  select * into v_profile
    from public.vexora_job_profiles
   where guild_id=p_guild_id and user_id=p_user_id
   for update;
  v_profile_exists := found;

  select exists (
    select 1 from public.vexora_duty_shifts
     where guild_id=p_guild_id and user_id=p_user_id and ended_at is null
  ) into v_open_shift;

  if v_open_shift and (not v_profile_exists or v_profile.job <> 'dispatcher') then
    raise exception 'Bitte beende zuerst deinen aktuellen Dienst, bevor dein Beruf auf Leitstelle umgestellt wird.';
  end if;

  insert into public.vexora_career_progress(guild_id,user_id,career_path,xp)
  values(p_guild_id,p_user_id,'dispatcher',0)
  on conflict(guild_id,user_id,career_path) do nothing;

  select xp into v_xp
    from public.vexora_career_progress
   where guild_id=p_guild_id and user_id=p_user_id and career_path='dispatcher';
  v_xp := coalesce(v_xp,0);
  v_level := case when v_xp>=1000 then 6 when v_xp>=650 then 5
                  when v_xp>=400 then 4 when v_xp>=200 then 3
                  when v_xp>=75 then 2 else 1 end;

  if not v_profile_exists then
    select balance into v_existing_balance
      from public.vexora_bank_accounts
     where guild_id=p_guild_id and user_id=p_user_id;
    insert into public.vexora_job_profiles(
      guild_id,user_id,job,rank_name,hourly_rate,balance,is_active,
      service_number,career_path,career_xp,career_level,total_xp
    ) values (
      p_guild_id,p_user_id,'dispatcher',
      public.vexora_career_rank('dispatcher',v_level),
      public.vexora_career_rate('dispatcher',v_level),
      coalesce(v_existing_balance,0),true,null,'dispatcher',v_xp,v_level,0
    )
    returning * into v_profile;
  else
    update public.vexora_job_profiles
       set job='dispatcher',
           service_number=null,
           is_active=true,
           career_path='dispatcher',
           career_xp=v_xp,
           career_level=v_level,
           rank_name=public.vexora_career_rank('dispatcher',v_level),
           hourly_rate=public.vexora_career_rate('dispatcher',v_level),
           updated_at=pg_catalog.now()
     where guild_id=p_guild_id and user_id=p_user_id
     returning * into v_profile;
  end if;

  update public.vexora_bank_accounts
     set job='Leitstelle',updated_at=pg_catalog.now()
   where guild_id=p_guild_id and user_id=p_user_id;

  return pg_catalog.jsonb_build_object(
    'has_job',true,'job',v_profile.job,'career_path',v_profile.career_path,
    'career_xp',v_profile.career_xp,'career_level',v_profile.career_level,
    'rank_name',v_profile.rank_name,'service_number',null,
    'hourly_rate',v_profile.hourly_rate,'balance',v_profile.balance,
    'total_xp',v_profile.total_xp,'is_active',v_profile.is_active
  );
end;
$$;

revoke all on function public.vexora_sync_dispatcher_job(text,text) from public,anon,authenticated;
grant execute on function public.vexora_sync_dispatcher_job(text,text) to service_role;
