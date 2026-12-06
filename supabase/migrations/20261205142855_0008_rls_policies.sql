-- 0008: Row-Level Security policies and explicit privileges.
-- Source: Hadir_Database_Backend_Requirements_V4.pdf section 08 (interim: full V4 policy redesign deferred to Phase 1E.5).
--
-- Design principles:
--   * auth.uid() is the ONLY trusted identity source. Client-supplied
--     department ids, role claims or editable user metadata are never
--     trusted; all authorisation state lives in public.profiles.
--   * Authorisation helpers are STABLE SECURITY DEFINER functions with
--     search_path = '' and fully qualified references, owned by postgres
--     (the table owner). The owner bypasses RLS, so the helpers read
--     profiles WITHOUT triggering the profiles policies - this is what
--     prevents recursive RLS evaluation.
--   * No client INSERT/UPDATE/DELETE policies exist: every mutation flows
--     through SECURITY DEFINER RPCs (Phase 1D).
--   * notification_log gets NO client policies at all: server-only.
--   * No dynamic SQL anywhere in authorisation helpers.

-- =====================================================================
-- Internal authorisation helpers (STABLE, SECURITY DEFINER, search_path '')
-- =====================================================================

-- Resolves the current authenticated user id (trusted identity source).
create or replace function hadir_internal.hadir_auth_uid()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid()
$$;

-- Resolves the caller's department (NULL for anonymous/no profile/inactive).
create or replace function hadir_internal.hadir_current_department_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.department_id
    from public.profiles p
   where p.user_id = auth.uid()
     and p.is_active
$$;

-- Resolves the caller's application role (NULL if not an active member).
create or replace function hadir_internal.hadir_current_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles p
   where p.user_id = auth.uid()
     and p.is_active
$$;

-- Active profile status of the caller.
create or replace function hadir_internal.hadir_is_active_profile()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
     where p.user_id = auth.uid()
       and p.is_active
  )
$$;

-- Active department status of the caller's department.
create or replace function hadir_internal.hadir_is_active_department()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
      join public.departments d on d.department_id = p.department_id
     where p.user_id = auth.uid()
       and p.is_active
       and d.is_active
  )
$$;

-- Active administrator (role admin, active profile AND active department).
create or replace function hadir_internal.hadir_is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
      join public.departments d on d.department_id = p.department_id
     where p.user_id = auth.uid()
       and p.is_active
       and p.role = 'admin'
       and d.is_active
  )
$$;

-- EXECUTE grants: authenticated only. PUBLIC is revoked (PostgreSQL grants
-- PUBLIC execute on functions by default). anon gets nothing.
revoke all on function hadir_internal.hadir_auth_uid()                 from public;
revoke all on function hadir_internal.hadir_current_department_id()   from public;
revoke all on function hadir_internal.hadir_current_role()            from public;
revoke all on function hadir_internal.hadir_is_active_profile()       from public;
revoke all on function hadir_internal.hadir_is_active_department()    from public;
revoke all on function hadir_internal.hadir_is_active_admin()         from public;

grant execute on function hadir_internal.hadir_auth_uid()               to authenticated;
grant execute on function hadir_internal.hadir_current_department_id()  to authenticated;
grant execute on function hadir_internal.hadir_current_role()           to authenticated;
grant execute on function hadir_internal.hadir_is_active_profile()      to authenticated;
grant execute on function hadir_internal.hadir_is_active_department()   to authenticated;
grant execute on function hadir_internal.hadir_is_active_admin()        to authenticated;

-- =====================================================================
-- Policy matrix (spec section 08)
-- =====================================================================

-- departments: read for active members of active departments. Anonymous,
-- inactive profiles and members of inactive departments see nothing.
-- No client mutations (no INSERT/UPDATE/DELETE policies).
create policy departments_select_active_members
  on public.departments
  for select
  to authenticated
  using (hadir_internal.hadir_is_active_department());

-- profiles: (a) own profile for active members; (b) all profiles of the
-- caller's department (INCLUDING inactive members, needed for administration)
-- for active admins of active departments. Cross-department reads return
-- zero rows. No client mutations.
create policy profiles_select_self
  on public.profiles
  for select
  to authenticated
  using (user_id = auth.uid() and hadir_internal.hadir_is_active_profile());

create policy profiles_select_dept_admin
  on public.profiles
  for select
  to authenticated
  using (
    hadir_internal.hadir_is_active_admin()
    and department_id = hadir_internal.hadir_current_department_id()
  );

-- attendance: (a) own records for active members of active departments;
-- (b) all records of the caller's department for active admins. No client
-- mutations - all writes go through SECURITY DEFINER RPCs.
create policy attendance_select_self
  on public.attendance
  for select
  to authenticated
  using (
    user_id = auth.uid()
    and hadir_internal.hadir_is_active_department()
  );

create policy attendance_select_dept_admin
  on public.attendance
  for select
  to authenticated
  using (
    hadir_internal.hadir_is_active_admin()
    and department_id = hadir_internal.hadir_current_department_id()
  );

-- settings: read own department's settings for active members of active
-- departments (employees and admins both need reminder/schedule visibility
-- per spec section 08 matrix). No client mutations.
create policy settings_select_own_department
  on public.settings
  for select
  to authenticated
  using (
    department_id = hadir_internal.hadir_current_department_id()
    and hadir_internal.hadir_is_active_department()
  );

-- notification_log: NO policies. RLS deny-by-default plus zero table
-- privileges for client roles make it server-only (service_role bypasses
-- RLS for the cron/edge-function paths).

-- =====================================================================
-- Explicit table privileges (spec section 08)
-- =====================================================================

-- SELECT only, only on the four client-readable tables. All mutation
-- privileges remain revoked (0007); notification_log remains fully
-- inaccessible to clients.
grant select on public.departments to authenticated;
grant select on public.profiles    to authenticated;
grant select on public.attendance  to authenticated;
grant select on public.settings    to authenticated;

-- Defence in depth: confirm no client mutation privileges exist.
revoke insert, update, delete, truncate, references, trigger
  on public.departments, public.profiles, public.settings,
      public.attendance, public.notification_log
  from anon, authenticated;

-- service_role: Supabase grants it broad privileges by default and it
-- bypasses RLS by definition. Future server-side operations (cron, Edge
-- Functions) rely on this; credentials stay server-side only. Nothing to
-- grant here - documenting the dependency.