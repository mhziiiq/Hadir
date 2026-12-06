-- HADIR Phase 1D — Part E: RLS compatibility experiment (DISPOSABLE project only).
-- Creates a MINIMAL isolated test table + policy in the PoC project.
-- Does NOT deploy any HADIR migration.
--
-- HOW TO RUN:
--   1. Run Part 1 in the disposable project's SQL editor (as postgres/owner).
--   2. Start run-poc.mjs; it stops after printing the provisioned UUID.
--      OR run Part 2 manually by pasting the employee's access token (JWT)
--      into the request.jwt.claims GUC — instructions below.
--   3. Run Part 3 (Part E assertions) with the session JWT in place.
--   4. Run Part 4 (cleanup) after the experiment.

-- ============================== Part 1: setup ==============================
-- (run as project owner)

create table if not exists public.poc_notes (
  owner uuid primary key default gen_random_uuid(),
  note text not null,
  is_active boolean not null default true
);

alter table public.poc_notes enable row level security;

create policy poc_notes_select_own
  on public.poc_notes
  for select
  to authenticated
  using (owner = auth.uid() and is_active);

grant select on public.poc_notes to authenticated;

-- Two fictional rows. Substitute the printed UUIDs from run-poc.mjs output:
--   <EMPLOYEE_A_UUID> = Aisyah Fiction (the redeemed session)
--   <EMPLOYEE_B_UUID> = any second fictional user created in the same run.
insert into public.poc_notes (owner, note, is_active) values
  ('<EMPLOYEE_A_UUID>', 'fictional note A', true),
  ('<EMPLOYEE_B_UUID>', 'fictional note B', true);

-- ============================== Part 3: assertions ==============================
-- Run EACH statement below while authenticated as the employee (see Part 2),
-- i.e. with the employee JWT active. In the SQL editor you can simulate by:

--   select set_config('request.jwt.claims',
--     json_build_object('sub','<EMPLOYEE_A_UUID>','role','authenticated')::text, true);

-- E1 own row visible:
--   select count(*) from public.poc_notes where owner = auth.uid();  -- expect 1
-- E2 other row invisible (RLS-filtered):
--   select count(*) from public.poc_notes where owner = '<EMPLOYEE_B_UUID>';  -- expect 0
-- E3 auth.uid() matches:
--   select auth.uid() = '<EMPLOYEE_A_UUID>';  -- expect true
-- E4 anonymous denied (run WITHOUT the claims GUC, role anon):
--   set local role anon;
--   select count(*) from public.poc_notes;  -- expect error or 0 rows (no grant)
-- E5 deactivated profile: flip the flag and re-read as the same JWT:
--   update public.poc_notes set is_active = false where owner = '<EMPLOYEE_A_UUID>';
--   select count(*) from public.poc_notes;  -- expect 0 rows (policy denies)
--   update public.poc_notes set is_active = true where owner = '<EMPLOYEE_A_UUID>';

-- ============================== Part 4: cleanup ==============================
-- drop table if exists public.poc_notes;

-- Full identity cleanup (also removes auth.users rows) is done via
-- admin.deleteUser in cleanup.md.
