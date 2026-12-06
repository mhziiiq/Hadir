-- 0015: Privacy-masked projections (Phase 1E.6).
-- Safe department-scoped read paths for employee and administrator
-- dashboards. These are the ONLY shared attendance read paths; raw
-- attendance SELECT policies expose only OWN rows (0014).
--
-- Masking rules (OD-9, provisional - subject to final team confirmation):
--   * MC displayed as "On Leave" in shared records
--   * AL, EL, HL displayed as "On Leave" (leave subtype codes never shown)
--   * Mix: work-mode information retained (work modes), leave components
--     masked (count only, no codes)
--   * No submission/update timestamps, no updated_by, no provider_email,
--     no activation-code data, no push subscription secrets
--   * Own records retain full detail (raw own-row SELECT, 0014)

-- =====================================================================
-- View: v_department_attendance (per-day roster with derived Pending)
-- =====================================================================
-- SECURITY INVOKER (PostgreSQL 15+): view queries run as the CALLER, so
-- the underlying tables RLS applies to the caller - required for correct
-- scoping. No direct client grants on the view: access is only through
-- the RPCs below, so no alternate raw read path exists.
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
      then (select array_agg(x) from unnest(a.mix_status) x
             where x in ('WIO','WOO','WFH'))
    else null
  end as work_modes,
  case
    when a.status = 'Mix'
      then (select count(*) from unnest(a.mix_status) x
             where x in ('AL','EL','HL'))::smallint
    else null
  end as masked_leave_components,
  case when a.status is not null then true else false end as responded
from public.profiles p
left join public.attendance a
       on a.user_id = p.user_id
      and a.date = hadir_internal.my_today()
where p.is_active
  and p.activated_at is not null;

comment on view public.v_department_attendance is 'MASKED department attendance (OD-9). security_invoker=true: underlying RLS applies to the caller. No direct client grants; consumed via RPCs.';

-- =====================================================================
-- RPC: department_attendance(date) - masked day roster
-- =====================================================================
-- SECURITY INVOKER (default for functions): runs as the CALLER, so every
-- underlying table RLS applies with the caller identity. The function
-- ALSO performs explicit eligibility + department checks (belt and
-- braces). Caller identity from auth.uid(); department derived from
-- profiles - never client-supplied.
create or replace function public.department_attendance(target_date date default null)
returns table (
  user_id uuid,
  name text,
  status text,
  work_modes text[],
  masked_leave_components smallint,
  responded boolean
)
language sql
stable
as $$
  select v.user_id, v.name, v.status, v.work_modes,
         v.masked_leave_components, v.responded
    from public.v_department_attendance v
   where v.department_id = hadir_internal.hadir_current_department_id()
     and hadir_internal.hadir_is_eligible()
     and (target_date is null or target_date = hadir_internal.my_today())
$$;

revoke all on function public.department_attendance(date) from public;
revoke all on function public.department_attendance(date) from anon;
grant execute on function public.department_attendance(date) to authenticated;

-- =====================================================================
-- RPC: department_attendance_summary() - today counts (V4 section 09)
-- =====================================================================
-- total = eligible active+activated members INCLUDING admins;
-- responded = distinct eligible members with a record; pending = total -
-- responded; response_rate = responded/total (null when zero);
-- Mix counts as ONE response.
create or replace function public.department_attendance_summary()
returns table (
  total integer,
  responded integer,
  pending integer,
  response_rate numeric
)
language sql
stable
as $$
  with roster as (
    select count(*)::integer as total,
           count(*) filter (where responded)::integer as responded
      from public.v_department_attendance v
     where v.department_id = hadir_internal.hadir_current_department_id()
       and hadir_internal.hadir_is_eligible()
  )
  select total,
         responded,
         total - responded,
         case when total = 0 then null
              else round(responded::numeric / total * 100, 1) end
    from roster
$$;

revoke all on function public.department_attendance_summary() from public;
revoke all on function public.department_attendance_summary() from anon;
grant execute on function public.department_attendance_summary() to authenticated;

-- =====================================================================
-- RPC: department_attendance_history(from, to, granularity)
-- =====================================================================
-- Daily/weekly/monthly aggregates of RECORDED submissions only.
-- - Totals count attendance RECORDS, not unique employees (V4 section 09).
-- - wio counts status = WIO EXACTLY (Mix never included).
-- - on_leave includes MC (masked under OD-9; shared counts must not
--   reveal MC separately).
-- - Mix counts once.
-- - NO response rate for historical ranges: would require membership
--   snapshots (V4 section 09 forbids current-eligibility denominators).
create or replace function public.department_attendance_history(
  from_date date,
  to_date date,
  granularity text default 'daily'
)
returns table (
  bucket date,
  records integer,
  wio integer,
  wfh integer,
  woo integer,
  mix integer,
  on_leave integer,
  pending_derived integer
)
language sql
stable
as $$
  select
    case granularity
      when 'weekly'  then date_trunc('week',  a.date)::date
      when 'monthly' then date_trunc('month', a.date)::date
      else a.date
    end as bucket,
    count(*)::integer,
    count(*) filter (where a.status = 'WIO')::integer,
    count(*) filter (where a.status = 'WFH')::integer,
    count(*) filter (where a.status = 'WOO')::integer,
    count(*) filter (where a.status = 'Mix')::integer,
    count(*) filter (where a.status in ('On Leave', 'MC'))::integer,
    null::integer
  from public.attendance a
  where a.department_id = hadir_internal.hadir_current_department_id()
    and hadir_internal.hadir_is_eligible()
    and a.date >= from_date
    and a.date <= to_date
  group by 1
  order by 1
$$;

revoke all on function public.department_attendance_history(date, date, text) from public;
revoke all on function public.department_attendance_history(date, date, text) from anon;
grant execute on function public.department_attendance_history(date, date, text) to authenticated;

-- =====================================================================
-- RPC: personal_attendance(from, to) - OWN full detail
-- =====================================================================
-- Own records retain full detail (leave codes, timestamps; MC NOT masked
-- here). SECURITY DEFINER with fixed search_path and explicit auth.uid()
-- check as the enforcement (owner bypasses RLS, so the WHERE is the
-- security boundary - stated explicitly per design requirement).
create or replace function public.personal_attendance(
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
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.attendance_id, a.date, a.status, a.mix_status, a.leave_type,
         a.submitted_at, a.updated_at
    from public.attendance a
   where a.user_id = auth.uid()
     and hadir_internal.hadir_is_eligible()
     and a.date >= from_date
     and a.date <= to_date
   order by a.date desc
$$;

revoke all on function public.personal_attendance(date, date) from public;
revoke all on function public.personal_attendance(date, date) from anon;
grant execute on function public.personal_attendance(date, date) to authenticated;

-- =====================================================================
-- RPC: department_directory() - masked employee directory
-- =====================================================================
-- Shared member list: name, role, lifecycle state. NEVER provider_email.
-- Admins see the whole roster (incl. inactive/unactivated for management);
-- employees see eligible co-members only.
create or replace function public.department_directory()
returns table (
  user_id uuid,
  name text,
  role text,
  is_active boolean,
  activated boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.name, p.role, p.is_active,
         (p.activated_at is not null)
    from public.profiles p
   where p.department_id = hadir_internal.hadir_current_department_id()
     and hadir_internal.hadir_is_eligible()
     and (p.activated_at is not null
          or hadir_internal.hadir_is_eligible_admin())
   order by p.name
$$;

revoke all on function public.department_directory() from public;
revoke all on function public.department_directory() from anon;
grant execute on function public.department_directory() to authenticated;

-- SECURITY DEFINER note (personal_attendance, department_directory):
-- owner postgres bypasses RLS, so these functions MUST and DO carry
-- explicit auth.uid()/eligibility checks in WHERE - the checks are the
-- enforcement, not the definer bit. Fixed search_path = '' and fully
-- qualified names throughout; no dynamic SQL anywhere.