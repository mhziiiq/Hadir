-- 0014: Full V4 RLS and permissions redesign (Phase 1E.5).
-- Removes the standing CRITICAL raw-attendance privacy leak and implements
-- the V4 permission model (V4 section 08).

-- =====================================================================
-- 1. Recreate the authorisation helpers with the full V4 state checks.
-- =====================================================================
-- The helpers move conceptually UP one level: membership requires not just
-- active profile + active department (1C) but ALSO activated profile (OD-1:
-- eligibility = active, activated, active department). New helpers:
--   hadir_is_eligible()      - active + activated profile in active dept
--   hadir_is_eligible_admin()- same, role = admin
-- These live in hadir_internal (already), SECURITY DEFINER, STABLE,
-- search_path = '', owned by the migration owner (postgres) - the owner
-- bypasses RLS on public.profiles, which is what prevents recursive RLS.
-- Note: private schema location does NOT by itself make a function secure;
-- the security comes from fixed search_path, no dynamic SQL, explicit
-- identity checks inside, and EXECUTE granted ONLY to authenticated.

create or replace function hadir_internal.hadir_is_eligible()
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
       and p.activated_at is not null   -- OD-1: unactivated users blocked
       and d.is_active
  )
$$;

create or replace function hadir_internal.hadir_is_eligible_admin()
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
       and p.activated_at is not null
       and p.role = 'admin'
       and d.is_active
  )
$$;

revoke all on function hadir_internal.hadir_is_eligible() from public;
revoke all on function hadir_internal.hadir_is_eligible_admin() from public;
revoke all on function hadir_internal.hadir_is_eligible() from anon, authenticated;
revoke all on function hadir_internal.hadir_is_eligible_admin() from anon, authenticated;
grant execute on function hadir_internal.hadir_is_eligible() to authenticated;
grant execute on function hadir_internal.hadir_is_eligible_admin() to authenticated;

-- The 1C-era helpers remain for RPC use (department resolution etc.) but
-- policies below use the eligible* forms. (hadir_auth_uid, hadir_current_
-- department_id, hadir_current_role, hadir_is_active_profile,
-- hadir_is_active_department, hadir_is_active_admin stay as-is in 0008.)

-- =====================================================================
-- 2. Remove the CRITICAL raw-attendance leak: drop the admin raw
--    department attendance policy. Administrators must NOT have
--    unrestricted raw attendance access to other users (V4 section 08);
--    shared access goes through the masked projection (0015).
-- =====================================================================
drop policy attendance_select_dept_admin on public.attendance;

-- =====================================================================
-- 3. Recreate the read policies with the V4 model.
-- =====================================================================

-- departments: own-department ONLY (OD-4) for eligible members.
drop policy departments_select_active_members on public.departments;
create policy departments_select_own
  on public.departments
  for select
  to authenticated
  using (
    department_id = hadir_internal.hadir_current_department_id()
    and hadir_internal.hadir_is_eligible()
  );

-- profiles: own row for eligible members; own-department rows for eligible
-- admins (including inactive and unactivated members, required for
-- administration). The admin policy still exposes provider_email - the
-- directory projection (0015) is the masked path for shared lists; raw
-- profiles access is granted because admins manage members (name, role,
-- state) and provider_email is internal-only by contract (never displayed;
-- the trusted RPCs never return it to clients - Phase 1F rule).
drop policy profiles_select_self on public.profiles;
drop policy profiles_select_dept_admin on public.profiles;

create policy profiles_select_self
  on public.profiles
  for select
  to authenticated
  using (
    user_id = auth.uid()
    and hadir_internal.hadir_is_eligible()
  );

create policy profiles_select_dept_admin
  on public.profiles
  for select
  to authenticated
  using (
    hadir_internal.hadir_is_eligible_admin()
    and department_id = hadir_internal.hadir_current_department_id()
  );

-- attendance: OWN raw records only - for BOTH roles (V4 section 08:
-- "personal attendance may include own leave code"). Department-shared
-- attendance access happens ONLY via the masked projection (0015).
-- The existing attendance_select_self policy is replaced to require the
-- eligible state (activated + active department), not merely active.
drop policy attendance_select_self on public.attendance;
create policy attendance_select_self
  on public.attendance
  for select
  to authenticated
  using (
    user_id = auth.uid()
    and hadir_internal.hadir_is_eligible()
  );

-- settings: own-department read for eligible members (unchanged intent,
-- tightened to eligible).
drop policy settings_select_own_department on public.settings;
create policy settings_select_own_department
  on public.settings
  for select
  to authenticated
  using (
    department_id = hadir_internal.hadir_current_department_id()
    and hadir_internal.hadir_is_eligible()
  );

-- activation_codes / push_subscriptions / notification_log:
-- NO policies exist and NO grants exist (0009-0012) - server-only.
-- Requirement 10 of the V4 model holds by construction; re-asserted below.

-- =====================================================================
-- 4. Final privilege assertions.
-- =====================================================================
-- Deny all mutations to client roles on all seven tables.
revoke insert, update, delete, truncate, references, trigger
  on public.departments, public.profiles, public.settings,
      public.attendance, public.activation_codes,
      public.push_subscriptions, public.notification_log
  from anon, authenticated;

-- SELECT grants: only the four readable tables (projection granted in 0015).
grant select on public.departments to authenticated;
grant select on public.profiles    to authenticated;
grant select on public.attendance  to authenticated;
grant select on public.settings    to authenticated;

-- Sensitive tables: NO grants at all (deny by missing privilege).
revoke select on public.activation_codes   from anon, authenticated;
revoke select on public.push_subscriptions from anon, authenticated;
revoke select on public.notification_log   from anon, authenticated;

-- hadir_internal schema: no USAGE for client roles (0001 re-asserted here
-- as final-state guarantee; policies call the helpers as the CALLER role
-- via EXECUTE grant - USAGE on schema is required for clients to resolve
-- the function. NOTE: policy expressions execute with the privileges of
-- the table owner, not the calling user, so client roles do NOT need
-- schema USAGE for policy evaluation; the EXECUTE grants above are for
-- future RPC use and are harmless here).
revoke usage on schema hadir_internal from anon, authenticated;

-- Role changes / department provisioning: no client path exists (no
-- mutation policies or grants; maintainer operates via SQL owner access).