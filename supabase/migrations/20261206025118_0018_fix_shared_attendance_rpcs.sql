-- 0018: Fix shared masked-attendance RPCs (SQL-function inlining defect).
--
-- CONFIRMED RUNTIME DEFECT (Phase 2A consolidated diagnostic, 6 Dec 2026):
-- department_attendance(), department_attendance_summary() and
-- department_attendance_history() are SQL/STABLE/SECURITY INVOKER functions
-- whose bodies reference hadir_internal helpers. PostgreSQL INLINES SQL
-- function bodies into the caller query; after inlining the helper calls
-- execute under the CALLER role, which holds EXECUTE on the helpers but
-- NOT USAGE on the hadir_internal schema (revoked by design) -> 42501.
-- Runtime evidence: all three RPCs fail with 42501 for every caller.
--
-- CORRECTION: convert the three shared RPCs to SECURITY DEFINER (like the
-- already-working personal_attendance and department_directory). The
-- function then runs as owner (postgres) - no caller-side USAGE/EXECUTE
-- needed for helper resolution, no inlining occurs for definer functions.
-- SECURITY: the WHERE clauses are the enforcement boundary (owner bypasses
-- RLS), exactly as in personal_attendance/department_directory:
--   * caller identity: auth.uid() only (never client-supplied)
--   * department: derived via hadir_current_department_id() from the caller
--   * caller eligibility: hadir_is_eligible() (active+activated+active dept)
--   * privacy: only masked columns returned (view's OD-9 MC->On Leave
--     masking, work-modes-only Mix, no leave codes, no timestamps)
-- The underlying view v_department_attendance remains security_invoker and
-- ungranted; under the definer RPC it now evaluates as the owner, so the
-- RPC's explicit department+eligibility predicates are the scope authority
-- (single brace, carefully verified).
-- personal_attendance and department_directory are WORKING and UNCHANGED.

-- =====================================================================
-- 1. department_attendance(target_date date default null)
-- =====================================================================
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
security definer
set search_path = ''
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
-- 2. department_attendance_summary()
-- =====================================================================
create or replace function public.department_attendance_summary()
returns table (
  total integer,
  responded integer,
  pending integer,
  response_rate numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  with roster as (
    select count(*)::integer as total,
           count(*) filter (where v.responded)::integer as responded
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
-- 3. department_attendance_history(from_date, to_date, granularity)
-- =====================================================================
-- Historical semantics preserved: counts attendance RECORDS (not people),
-- exact WIO only, on_leave includes MC (masked), Mix counts once, no
-- historical response rate, deactivated members' records retained.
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
security definer
set search_path = ''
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
-- Assertions of unchanged posture (informational):
--  * raw attendance RLS policy unchanged (owner-only rows for both roles).
--  * hadir_internal stays outside Data API exposed schemas; USAGE stays
--    revoked for client roles; helper EXECUTE grants unchanged.
--  * v_department_attendance still ungranted; direct access still denied
--    (verified at runtime: anon view probe 42501).