-- Existing arrays remain legacy, including legacy rows with two values.
-- Only submit_attendance marks a newly submitted Mix as ordered [AM, PM].
alter table public.attendance
  add column mix_is_am_pm boolean not null default false,
  add constraint attendance_am_pm_mix_valid check (
    not mix_is_am_pm
    or (status = 'Mix' and cardinality(mix_status) = 2 and array_lower(mix_status, 1) = 1)
  );

comment on column public.attendance.mix_is_am_pm is
  'True for an explicitly submitted ordered [AM, PM] Mix. False for legacy Mix and other statuses.';

create or replace function public.submit_attendance(
  p_status     text,
  p_mix_status text[] default '{}',
  p_leave_type text  default null
)
returns table (
  date date,
  status text,
  mix_status text[],
  leave_type text,
  submitted_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id   uuid := auth.uid();
  v_dept_id   uuid;
  v_today     date;
  -- capture variables shadowing the RETURNS TABLE columns for RETURN NEXT
  v_ret_date    date;
  v_ret_status  text;
  v_ret_mix     text[];
  v_ret_leave   text;
  v_ret_sub     timestamptz;
  v_ret_upd     timestamptz;
begin
  -- 1. Authentication: EXECUTE is authenticated-only (revoked below), so
  --    reaching here implies a JWT; auth.uid() null check is defence in depth.
  if v_user_id is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;

  -- 2. Initial eligibility check.
  if not hadir_internal.hadir_is_eligible() then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- 3. Resolve the caller's department.
  select p.department_id into v_dept_id
    from public.profiles p
   where p.user_id = v_user_id;

  if not found then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- Lock department first, then profile.
  -- Keep this lock order consistent across future mutation APIs.
  perform 1
    from public.departments d
   where d.department_id = v_dept_id
     and d.is_active
   for share;

  if not found then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  perform 1
    from public.profiles p
   where p.user_id = v_user_id
     and p.department_id = v_dept_id
     and p.is_active
     and p.activated_at is not null
   for share;

  if not found then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- Recheck eligibility after acquiring both locks.
  if not hadir_internal.hadir_is_eligible() then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- 4. Server-derived MYT date.
  v_today := hadir_internal.my_today();

  -- 5. Normalise conditional fields (clearing on transitions):
  --    non-Mix -> empty mix array; non-On-Leave -> NULL leave_type.
  if p_status is distinct from 'Mix' then
    p_mix_status := '{}';
  end if;
  if p_status <> 'On Leave' then
    p_leave_type := null;
  end if;

  -- 6. Atomic upsert on the existing UNIQUE(user_id, date) constraint.
  --    First insert: submitted_at = now(). Edit: submitted_at PRESERVED
  --    (absent from the UPDATE set), updated_at/updated_by refreshed.
  insert into public.attendance as a
    (user_id, department_id, date, status, mix_status, leave_type, mix_is_am_pm,
     submitted_at, updated_at, updated_by)
  values
    (v_user_id, v_dept_id, v_today, p_status, p_mix_status, p_leave_type, p_status = 'Mix',
     now(), now(), v_user_id)
  on conflict on constraint attendance_user_date_uq do update
    set status     = excluded.status,
        mix_status = excluded.mix_status,
        mix_is_am_pm = excluded.mix_is_am_pm,
        leave_type = excluded.leave_type,
        updated_at = now(),
        updated_by = excluded.updated_by
  where a.user_id = v_user_id            -- belt and braces: own row only
    and a.date   = v_today               -- server date only (never client)
  returning a.date, a.status, a.mix_status, a.leave_type,
            a.submitted_at, a.updated_at
    into v_ret_date, v_ret_status, v_ret_mix,
       v_ret_leave, v_ret_sub, v_ret_upd;

  if not found then
    raise exception 'ATTENDANCE_WRITE_FAILED'
      using errcode = 'P0001';
  end if;

  return query
    select v_ret_date, v_ret_status, v_ret_mix,
           v_ret_leave, v_ret_sub, v_ret_upd;

  -- 7. Error translation: map PostgreSQL constraint violations
  --    to the documented RPC error contract.
exception
  when unique_violation then
    raise exception 'ATTENDANCE_ALREADY_RECORDED' using errcode = '23505';
  when check_violation then
    -- Preserve validation SQLSTATE for both the legacy and AM/PM checks.
    raise exception 'VALIDATION_FAILED: %', sqlerrm using errcode = '23514';
  when foreign_key_violation then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
end;
$$;

create or replace view public.v_department_attendance
with (security_invoker = true)
as
select
  p.user_id,
  p.name,
  p.department_id,
  a.date,
  case
    when a.status is null then 'Pending'
    when a.status = 'MC' then 'On Leave'
    else a.status
  end as status,
  case
    when a.status = 'Mix' and cardinality(a.mix_status) > 0
      then (select array_agg(x.mode order by x.position)
             from unnest(a.mix_status) with ordinality as x(mode, position)
             where x.mode in ('WIO','WOO','WFH'))
    else null
  end as work_modes,
  case
    when a.status = 'Mix'
      then (select count(*) from unnest(a.mix_status) x
             where x in ('AL','EL','HL'))::smallint
    else null
  end as masked_leave_components,
  case when a.status is not null then true else false end as responded,
  case
    when a.mix_is_am_pm then array[
      case when a.mix_status[1] in ('WIO','WOO','WFH') then a.mix_status[1] else 'On Leave' end,
      case when a.mix_status[2] in ('WIO','WOO','WFH') then a.mix_status[2] else 'On Leave' end
    ]
    else null
  end as mix_periods
from public.profiles p
left join public.attendance a
       on a.user_id = p.user_id
      and a.date = hadir_internal.my_today()
where p.is_active
  and p.activated_at is not null;

-- Adding result columns requires rebuilding the two RPCs. Do not cascade.
drop function public.department_attendance(date);
drop function public.personal_attendance(date, date);

create function public.department_attendance(target_date date default null)
returns table (
  user_id uuid,
  name text,
  status text,
  work_modes text[],
  masked_leave_components smallint,
  responded boolean,
  mix_periods text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select v.user_id, v.name, v.status, v.work_modes,
         v.masked_leave_components, v.responded, v.mix_periods
    from public.v_department_attendance v
   where v.department_id = hadir_internal.hadir_current_department_id()
     and hadir_internal.hadir_is_eligible()
     and (target_date is null or target_date = hadir_internal.my_today())
$$;

create function public.personal_attendance(
  from_date date,
  to_date date
)
returns table (
  attendance_id uuid,
  date date,
  status text,
  mix_status text[],
  leave_type text,
  submitted_at timestamptz,
  updated_at timestamptz,
  mix_is_am_pm boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.attendance_id, a.date, a.status, a.mix_status, a.leave_type,
         a.submitted_at, a.updated_at, a.mix_is_am_pm
    from public.attendance a
   where a.user_id = auth.uid()
     and hadir_internal.hadir_is_eligible()
     and a.date >= from_date
     and a.date <= to_date
   order by a.date desc
$$;

revoke all on function public.submit_attendance(text, text[], text),
  public.department_attendance(date), public.personal_attendance(date, date)
from public, anon, authenticated, service_role;

grant execute on function public.submit_attendance(text, text[], text),
  public.department_attendance(date), public.personal_attendance(date, date)
to authenticated;
