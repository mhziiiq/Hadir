-- 0017: Fix department_directory eligibility (employee branch).
--
-- CONFIRMED RUNTIME DEFECT (Phase 2A.3B, 6 December 2026):
-- the deployed employee branch was
--     (p.activated_at IS NOT NULL OR hadir_internal.hadir_is_eligible_admin())
-- which checks HISTORICAL activation only and omits CURRENT profile
-- activity: a previously-activated, subsequently-deactivated member
-- (is_active = false) remained visible in the employee directory.
-- Runtime evidence: Aisyah (eligible employee) saw 5 rows including
-- deactivated Farah; expected 4.
--
-- V4 contract (verified against V4 section 08, docs/API_CONTRACT.md and
-- docs/V4_PRIVACY_PROJECTIONS.md):
--   employees see eligible (active AND activated) co-members of their own
--   department, INCLUDING administrators;
--   admins see the full own-department roster (active/inactive,
--   activated/unactivated) for administration;
--   neither role sees other departments; provider_email never returned.
--
-- Corrected predicate (per approval):
--   (hadir_internal.hadir_is_eligible_admin()
--    OR (p.is_active AND p.activated_at IS NOT NULL))
-- The admin branch is evaluated FIRST (unchanged semantics); the employee
-- branch now requires BOTH current activity and activation.
--
-- Preserved exactly: signature, return columns (incl. the masked lifecycle
-- projection - provider_email still never returned), SECURITY DEFINER,
-- STABLE, set search_path = '', fully qualified references, caller
-- eligibility check (hadir_is_eligible), department isolation
-- (hadir_current_department_id), admin full-roster visibility, and the
-- existing EXECUTE grants (create or replace keeps owner and grants).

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
     and (
       hadir_internal.hadir_is_eligible_admin()
       or (
         p.is_active
         and p.activated_at is not null
       )
     )
   order by p.name
$$;

-- Note: EXECUTE privileges are untouched - create or replace on an
-- existing function preserves ownership and grants (0008/0014 granted
-- EXECUTE to authenticated only; anon/public remain revoked).