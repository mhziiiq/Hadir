-- HADIR Phase 1C RLS security acceptance tests.
-- Fictional fixtures only. Runs in ONE transaction, rolled back at the end.
-- NOT executed against any database yet.
-- Prerequisites: migrations 0001-0016 applied (V4 schema; revised in Phase 1E.7).
--
-- Role simulation: the script runs as postgres (owner) to load fixtures, then
-- switches to `authenticated`/`anon` via SET LOCAL ROLE with a simulated JWT
-- (request.jwt.claims.sub) so auth.uid() resolves each fixture user. Running
-- everything as postgres would bypass RLS, hence the role switches.
--
-- RLS-filtered SELECTs are asserted as ZERO ROWS (query succeeds);
-- privilege denials are asserted as SQLSTATE 42501 (permission denied).
-- These are deliberately distinguished.
--
-- Fictional fixtures (no real employee information):
--   DQSF "Fictional Quality" (active):  Amir Hassan (admin), Nadia Fiction (admin),
--                                        Aisyah Rahman (employee), Daniel Fiction (employee),
--                                        Farah Fiction (inactive employee)
--   FINF "Fictional Finance" (active):   Balan Fiction (admin), Chong Mei (employee)
--   LEGF "Fictional Legacy" (inactive):  Gopal Fiction (employee)
--   Hafiz Fiction: auth identity WITHOUT a profile row

begin;

-- =====================================================================
-- Test helpers (same improved contract as Phase 1B)
-- =====================================================================

create schema if not exists tests;

create or replace function tests.expect_fail(
  label text,
  stmt text,
  expected_sqlstate text,
  expected_constraint text default null
)
returns void
language plpgsql
as $$
declare
  got_sqlstate text;
  got_constraint text;
  failed boolean := false;
begin
  begin
    execute stmt;
  exception when others then
    failed := true;
    get stacked diagnostics
      got_sqlstate = returned_sqlstate,
      got_constraint = constraint_name;
  end;
  if not failed then
    raise exception 'TEST FAILED: expected rejection but statement succeeded: %', label;
  end if;
  if got_sqlstate is distinct from expected_sqlstate then
    raise exception 'TEST FAILED: % - expected SQLSTATE %, got %', label, expected_sqlstate, got_sqlstate;
  end if;
  if expected_constraint is not null and got_constraint is distinct from expected_constraint then
    raise exception 'TEST FAILED: % - expected constraint %, got %', label, expected_constraint, coalesce(got_constraint, '<none>');
  end if;
end;
$$;

create or replace function tests.expect(label text, cond boolean)
returns void
language plpgsql
as $$
begin
  if cond is not true then
    raise exception 'TEST FAILED: %', label;
  end if;
end;
$$;

-- Helpers must be callable from the simulated client roles.
grant usage on schema tests to authenticated, anon;
grant execute on function tests.expect_fail(text, text, text, text) to authenticated, anon;
grant execute on function tests.expect(text, boolean) to authenticated, anon;

-- Simulate a signed-in user: sets the JWT claims GUC that auth.uid() reads.
create or replace function tests.become(sub text)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub)::text, true);
end;
$$;
grant execute on function tests.become(text) to authenticated, anon;

-- =====================================================================
-- Fictional fixtures (loaded as postgres; RLS not yet exercised)
-- =====================================================================

insert into public.departments (department_id, name, code, is_active)
values
  ('11111111-1111-1111-1111-111111111111', 'Fictional Quality', 'DQSF', true),
  ('22222222-2222-2222-2222-222222222222', 'Fictional Finance', 'FINF', true),
  ('99999999-9999-9999-9999-999999999999', 'Fictional Legacy',  'LEGF', false);

insert into auth.users (id)
values
  ('33333333-3333-3333-3333-333333333333'),  -- Amir (DQSF admin)
  ('77777777-7777-7777-7777-777777777777'),  -- Nadia (DQSF admin)
  ('44444444-4444-4444-4444-444444444444'),  -- Aisyah (DQSF employee)
  ('88888888-8888-8888-8888-888888888888'),  -- Daniel (DQSF employee)
  ('12121212-1212-1212-1212-121212121212'),  -- Farah (DQSF inactive employee)
  ('55555555-5555-5555-5555-555555555555'),  -- Balan (FINF admin)
  ('66666666-6666-6666-6666-666666666666'),  -- Chong (FINF employee)
  ('13131313-1313-1313-1313-131313131313'),  -- Gopal (LEGF employee)
  ('14141414-1414-1414-1414-141414141414'),  -- Hafiz (no profile)
  ('17171717-1717-1717-1717-171717171717');  -- Intan (DQSF unactivated)

insert into public.profiles (user_id, department_id, name, provider_email, role, is_active, activated_at, deactivated_at)
values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Amir Hassan',  '33333333-3333-3333-3333-333333333333@internal.hadir.example', 'admin',    true,  now(), null),
  ('77777777-7777-7777-7777-777777777777', '11111111-1111-1111-1111-111111111111', 'Nadia Fiction','77777777-7777-7777-7777-777777777777@internal.hadir.example', 'admin',    true,  now(), null),
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'Aisyah Rahman','44444444-4444-4444-4444-444444444444@internal.hadir.example', 'employee', true,  now(), null),
  ('88888888-8888-8888-8888-888888888888', '11111111-1111-1111-1111-111111111111', 'Daniel Fiction','88888888-8888-8888-8888-888888888888@internal.hadir.example', 'employee', true,  now(), null),
  ('12121212-1212-1212-1212-121212121212', '11111111-1111-1111-1111-111111111111', 'Farah Fiction','12121212-1212-1212-1212-121212121212@internal.hadir.example', 'employee', false, now(), now()),
  ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'Balan Fiction','55555555-5555-5555-5555-555555555555@internal.hadir.example', 'admin',    true,  now(), null),
  ('66666666-6666-6666-6666-666666666666', '22222222-2222-2222-2222-222222222222', 'Chong Mei',    '66666666-6666-6666-6666-666666666666@internal.hadir.example', 'employee', true,  now(), null),
  ('13131313-1313-1313-1313-131313131313', '99999999-9999-9999-9999-999999999999', 'Gopal Fiction','13131313-1313-1313-1313-131313131313@internal.hadir.example', 'employee', true,  now(), null),
  ('17171717-1717-1717-1717-171717171717', '11111111-1111-1111-1111-111111111111', 'Intan Fiction','17171717-1717-1717-1717-171717171717@internal.hadir.example', 'employee', true,  null,  null);  -- active but UNACTIVATED

insert into public.settings (department_id, updated_by) values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333'), ('22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-555555555555'), ('99999999-9999-9999-9999-999999999999', '13131313-1313-1313-1313-131313131313');

insert into public.attendance (user_id, department_id, date, status, updated_by)
values
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', date '2000-01-01', 'WIO', '44444444-4444-4444-4444-444444444444'),
  ('88888888-8888-8888-8888-888888888888', '11111111-1111-1111-1111-111111111111', date '2000-01-01', 'WFH', '88888888-8888-8888-8888-888888888888'),
  ('66666666-6666-6666-6666-666666666666', '22222222-2222-2222-2222-222222222222', date '2000-01-01', 'WOO', '66666666-6666-6666-6666-666666666666'),
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', date '2000-01-02', 'WFH', '33333333-3333-3333-3333-333333333333');  -- Amir own row (admin own-read positive case)

-- =====================================================================
-- 1. Employee: Aisyah (DQSF)
-- =====================================================================

set local role authenticated;
select tests.become('44444444-4444-4444-4444-444444444444');

-- 1.1 reads own profile (1 row, not an error)
select tests.expect('employee reads own profile (1 row, zero-row semantics)',
  (select count(*) from public.profiles) = 1);

-- 1.2 denied another employee's profile (RLS-filtered: 0 rows, NO error)
select tests.expect('employee sees only own profile overall',
  (select count(*) from public.profiles where user_id = '88888888-8888-8888-8888-888888888888') = 0);

-- 1.3 reads own attendance (1 row)
select tests.expect('employee reads own attendance',
  (select count(*) from public.attendance) = 1);

-- 1.4 denied other employee's attendance (0 rows, no error)
select tests.expect('employee cannot see other employees attendance',
  (select count(*) from public.attendance where user_id = '88888888-8888-8888-8888-888888888888') = 0);

-- 1.5 reads own department settings; cannot see other department settings
select tests.expect('employee reads own department settings',
  (select count(*) from public.settings) = 1
  and (select department_id from public.settings limit 1) = '11111111-1111-1111-1111-111111111111');
select tests.expect('employee cannot see other department settings',
  (select count(*) from public.settings where department_id = '22222222-2222-2222-2222-222222222222') = 0);

-- 1.6 departments: sees only active departments (DQSF, FINF), not LEGF
select tests.expect('employee sees OWN department only (OD-4)', (select count(*) from public.departments) = 1);

-- 1.7 Private-schema lockdown (F-2 Scenario A resolution):
-- authenticated users CANNOT directly invoke hadir_internal functions
-- (USAGE revoked by design; helpers are policy/RPC-internal). These denials
-- are the intended security posture - asserted as such.
select tests.expect_fail('authenticated cannot invoke private helper directly',
  'select hadir_internal.hadir_current_department_id()',
  '42501');
select tests.expect_fail('authenticated cannot invoke private eligibility helper',
  'select hadir_internal.hadir_is_eligible()',
  '42501');

-- 1.7b Helper SEMANTICS verified at the application level through actual
-- RLS policies and supported public RPCs (no direct invocation):
--  * department resolution: own-department policy scoping (1.5/1.6 above:
--    settings row is DQSF and only 1 department visible => current dept = DQSF)
--  * role distinction (employee vs admin): admin sees department roster via
--    the directory RPC; employee does not (asserted in section 5 vs 1 below)
--  * active-profile eligibility: section 7 (deactivated user sees nothing)
--  * department eligibility: section 8 (LEGF member sees nothing)
select tests.expect('helper semantics (dept resolution) via RLS: settings row is own dept',
  (select department_id from public.settings limit 1) = '11111111-1111-1111-1111-111111111111');
select tests.expect('helper semantics (dept resolution) via RLS: exactly own department visible',
  (select count(*) from public.departments) = 1
  and (select code from public.departments limit 1) = 'DQSF');
select tests.expect('helper semantics (eligibility) via supported RPC: directory returns own-dept roster',
  (select count(*) from public.department_directory()) >= 1);
-- Directory contract (V4 Ã‚Â§08, 0015): employees see ALL eligible co-members
-- of their own department INCLUDING admins (visibility filter is
-- activation, not role). For Aisyah (DQSF): Amir(admin), Nadia(admin),
-- Aisyah(employee), Daniel(employee) = 4 rows; Farah excluded (deactivated).
-- Role distinction is proven by membership visibility, not exclusion.
select tests.expect('directory (employee view): exactly the 4 eligible DQSF members incl. admins',
  (select count(*) from public.department_directory()) = 4);
select tests.expect('directory (employee view): admins ARE visible to eligible employees',
  (select count(*) from public.department_directory() where role = 'admin') = 2);
select tests.expect('directory (employee view): specific identities visible (Amir, Nadia, Aisyah, Daniel)',
  (select count(*) from public.department_directory()
    where user_id in ('33333333-3333-3333-3333-333333333333',
                      '77777777-7777-7777-7777-777777777777',
                      '44444444-4444-4444-4444-444444444444',
                      '88888888-8888-8888-8888-888888888888')) = 4);
select tests.expect('directory (employee view): deactivated Farah NOT visible',
  (select count(*) from public.department_directory()
    where user_id = '12121212-1212-1212-1212-121212121212') = 0);
select tests.expect('directory (employee view): other department (FINF) members NOT visible',
  (select count(*) from public.department_directory()
    where user_id in ('55555555-5555-5555-5555-555555555555',
                      '66666666-6666-6666-6666-666666666666')) = 0);

-- Directory lifecycle-state distinctions (V4 + 0017 correction):
-- state 1 active+activated (Amir, Nadia, Aisyah, Daniel) -> employee-visible
-- state 2 active but UNACTIVATED (Intan) -> employee-INVISIBLE, admin-visible
-- state 3 deactivated but previously activated (Farah) -> employee-INVISIBLE,
--         admin-visible (management); her historical attendance remains in
--         the history RPC (retention - see section 4/history assertions).
select tests.expect('directory (employee view): active-but-UNACTIVATED Intan NOT visible',
  (select count(*) from public.department_directory()
    where user_id = '17171717-1717-1717-1717-171717171717') = 0);

-- =====================================================================
-- 2. Employee role escalation and mutation attempts (42501)
-- =====================================================================

select tests.expect_fail('employee UPDATE profiles denied',
  'update public.profiles set role = ''admin'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect_fail('employee UPDATE profiles (department reassignment) denied',
  'update public.profiles set department_id = ''22222222-2222-2222-2222-222222222222'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect_fail('employee INSERT attendance denied',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-02-01'', ''WIO'', ''44444444-4444-4444-4444-444444444444'')',
  '42501');
select tests.expect_fail('employee UPDATE attendance denied',
  'update public.attendance set status = ''MC'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect_fail('employee DELETE attendance denied',
  'delete from public.attendance where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect_fail('employee INSERT profiles denied',
  'insert into public.profiles (user_id, department_id, name, provider_email) values (''14141414-1414-1414-1414-141414141414'', ''11111111-1111-1111-1111-111111111111'', ''Hafiz Fiction'', ''14141414-1414-1414-1414-141414141414@internal.hadir.example'')',
  '42501');
select tests.expect_fail('employee UPDATE settings denied',
  'update public.settings set reminder_time = ''07:00'' where department_id = ''11111111-1111-1111-1111-111111111111''',
  '42501');
select tests.expect_fail('employee INSERT notification_log denied',
  'insert into public.notification_log (department_id, recipient_id, date, notification_type) values (''11111111-1111-1111-1111-111111111111'', ''44444444-4444-4444-4444-444444444444'', date ''2000-01-01'', ''reminder'')',
  '42501');

-- =====================================================================
-- 3. notification_log: no client policies and no privileges (42501 for all)
-- =====================================================================

select tests.expect_fail('employee SELECT notification_log denied',
  'select count(*) from public.notification_log',
  '42501');
select tests.expect_fail('employee DELETE notification_log denied',
  'delete from public.notification_log',
  '42501');

-- =====================================================================
-- 4. Admin: Amir (DQSF)
-- =====================================================================

select tests.become('33333333-3333-3333-3333-333333333333');

-- 4.1 sees own-department profiles including inactive AND unactivated members
--     (6 rows: Amir, Nadia, Aisyah, Daniel, Farah, Intan)
select tests.expect('admin sees own department profiles incl. inactive member',
  (select count(*) from public.profiles) = 6);
select tests.expect('admin sees the inactive member for administration',
  (select count(*) from public.profiles where user_id = '12121212-1212-1212-1212-121212121212') = 1);
select tests.expect('admin sees the unactivated member for administration',
  (select count(*) from public.profiles where user_id = '17171717-1717-1717-1717-171717171717') = 1);

-- 4.1b ADMIN directory (full roster per V4): all 6 DQSF members incl.
--     unactivated Intan (state 2) and deactivated Farah (state 3);
--     no FINF/LEGF members; no provider_email column exists in the RPC.
select tests.expect('directory (admin view): FULL roster = 6 (4 eligible + unactivated + deactivated)',
  (select count(*) from public.department_directory()) = 6);
select tests.expect('directory (admin view): unactivated Intan visible to admin',
  (select count(*) from public.department_directory()
    where user_id = '17171717-1717-1717-1717-171717171717') = 1);
select tests.expect('directory (admin view): deactivated Farah visible to admin (management)',
  (select count(*) from public.department_directory()
    where user_id = '12121212-1212-1212-1212-121212121212') = 1);
select tests.expect('directory (admin view): no cross-department members',
  (select count(*) from public.department_directory()
    where user_id in ('55555555-5555-5555-5555-555555555555','66666666-6666-6666-6666-666666666666',
                      '13131313-1313-1313-1313-131313131313')) = 0);

-- 4.2 denied cross-department profiles (0 rows, no error)
select tests.expect('admin cannot see other department profiles',
  (select count(*) from public.profiles where department_id = '22222222-2222-2222-2222-222222222222') = 0);

-- 4.3 sees own-department attendance (2 rows); denied FINF attendance (0 rows)
select tests.expect('admin raw attendance = OWN row only (CRITICAL fix; positive: eligible admin reads own record)',
  (select count(*) from public.attendance) = 1
  and (select user_id from public.attendance limit 1) = '33333333-3333-3333-3333-333333333333');
select tests.expect('admin cannot see other department attendance',
  (select count(*) from public.attendance where department_id = '22222222-2222-2222-2222-222222222222') = 0);

-- 4.4 settings: own department only
select tests.expect('admin sees own department settings only',
  (select count(*) from public.settings) = 1);

-- 4.5 admin mutation attempts still denied (mutations are RPC-only)
select tests.expect_fail('admin UPDATE attendance denied (RPC only)',
  'update public.attendance set status = ''MC'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect_fail('admin DELETE profiles denied',
  'delete from public.profiles where user_id = ''12121212-1212-1212-1212-121212121212''',
  '42501');
select tests.expect_fail('admin UPDATE profiles role escalation denied',
  'update public.profiles set role = ''admin'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect_fail('admin UPDATE profiles department transfer denied',
  'update public.profiles set department_id = ''22222222-2222-2222-2222-222222222222'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');

-- =====================================================================
-- 5. Second admin in same department sees identical data (spec section 10)
-- =====================================================================

select tests.become('77777777-7777-7777-7777-777777777777');
select tests.expect('second admin sees identical department profiles',
  (select count(*) from public.profiles) = 6);
select tests.expect('second admin raw attendance = own rows only', (select count(*) from public.attendance) = 0);
select tests.expect('second admin sees identical settings',
  (select count(*) from public.settings) = 1);

-- =====================================================================
-- 6. Other department admin: Balan (FINF)
-- =====================================================================

select tests.become('55555555-5555-5555-5555-555555555555');
select tests.expect('FINF admin sees only FINF profiles',
  (select count(*) from public.profiles) = 2);
select tests.expect('FINF admin raw attendance = own rows only', (select count(*) from public.attendance) = 0);
select tests.expect_fail('FINF admin UPDATE on DQSF attendance denied',
  'update public.attendance set status = ''MC'' where department_id = ''11111111-1111-1111-1111-111111111111''',
  '42501');

-- =====================================================================
-- 7. Inactive employee: Farah (DQSF, is_active = false)
-- =====================================================================

select tests.become('12121212-1212-1212-1212-121212121212');
select tests.expect('inactive user cannot read own profile (0 rows)',
  (select count(*) from public.profiles) = 0);
select tests.expect('inactive user cannot read own attendance (0 rows)',
  (select count(*) from public.attendance) = 0);
select tests.expect('inactive user cannot read settings (0 rows)',
  (select count(*) from public.settings) = 0);
select tests.expect('inactive user cannot read departments (0 rows)',
  (select count(*) from public.departments) = 0);

-- =====================================================================
-- 8. Member of inactive department: Gopal (LEGF)
-- =====================================================================

select tests.become('13131313-1313-1313-1313-131313131313');
select tests.expect('inactive department member: no department rows',
  (select count(*) from public.departments) = 0);
select tests.expect('inactive department member: no profile rows',
  (select count(*) from public.profiles) = 0);
select tests.expect('inactive department member: no settings rows',
  (select count(*) from public.settings) = 0);
select tests.expect('inactive department member: no attendance rows',
  (select count(*) from public.attendance) = 0);
-- Helper semantics for LEGF (department eligibility) verified at the
-- application level: zero rows across every policy-scoped table proves the
-- department-eligibility gate; direct invocation is denied by design.
select tests.expect('helper semantics (department eligibility) via RLS: LEGF member blocked everywhere',
  (select count(*) from public.departments) = 0
  and (select count(*) from public.profiles) = 0
  and (select count(*) from public.settings) = 0);
select tests.expect_fail('LEGF member cannot invoke private helper directly',
  'select hadir_internal.hadir_is_active_department()',
  '42501');

-- =====================================================================
-- 9. Authenticated user WITHOUT a profile: Hafiz
-- =====================================================================

select tests.become('14141414-1414-1414-1414-141414141414');
select tests.expect('user without profile: no profile rows',
  (select count(*) from public.profiles) = 0);
select tests.expect('user without profile: no attendance rows',
  (select count(*) from public.attendance) = 0);
select tests.expect('user without profile: no settings rows',
  (select count(*) from public.settings) = 0);
select tests.expect('user without profile: no department rows',
  (select count(*) from public.departments) = 0);
select tests.expect_fail('user without profile: mutation denied',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''14141414-1414-1414-1414-141414141414'', ''11111111-1111-1111-1111-111111111111'', date ''2000-02-01'', ''WIO'', ''14141414-1414-1414-1414-141414141414'')',
  '42501');

-- =====================================================================
-- 10. Anonymous role: everything denied at the privilege layer (42501)
-- =====================================================================

set local role anon;
select tests.expect_fail('anon SELECT profiles denied',
  'select count(*) from public.profiles', '42501');
select tests.expect_fail('anon SELECT attendance denied',
  'select count(*) from public.attendance', '42501');
select tests.expect_fail('anon SELECT settings denied',
  'select count(*) from public.settings', '42501');
select tests.expect_fail('anon SELECT departments denied',
  'select count(*) from public.departments', '42501');
select tests.expect_fail('anon SELECT notification_log denied',
  'select count(*) from public.notification_log', '42501');
select tests.expect_fail('anon INSERT profiles denied',
  'insert into public.profiles (user_id, department_id, name, provider_email) values (gen_random_uuid(), ''11111111-1111-1111-1111-111111111111'', ''X'', ''x@internal.hadir.example'')',
  '42501');

-- =====================================================================
-- 11. Cross-role notification_log inaccessibility (fin)
-- =====================================================================

set local role authenticated;
select tests.become('55555555-5555-5555-5555-555555555555');
select tests.expect_fail('FINF admin SELECT notification_log denied',
  'select count(*) from public.notification_log', '42501');

-- Return to the session role and finish.
reset role;

-- Everything above ran inside one transaction; discard all test data.

-- =====================================================================
-- 12. Helper return-value semantics under the OWNER role (postgres) with
--     simulated JWT claims. These verify the helpers THEMSELVES (the F-2
--     probes' original intent). They are NOT evidence of client permissions
--     - clients are denied direct invocation (asserted in 1.7 and 8).
-- =====================================================================

reset role;
select tests.become('44444444-4444-4444-4444-444444444444');
select tests.expect('OWNER-LEVEL helper semantics: current_department_id = DQSF',
  hadir_internal.hadir_current_department_id() = '11111111-1111-1111-1111-111111111111');
select tests.expect('OWNER-LEVEL helper semantics: current_role = employee',
  hadir_internal.hadir_current_role() = 'employee');
select tests.expect('OWNER-LEVEL helper semantics: is_active_profile true',
  hadir_internal.hadir_is_active_profile() is true);
select tests.expect('OWNER-LEVEL helper semantics: is_active_department true (DQSF)',
  hadir_internal.hadir_is_active_department() is true);
select tests.expect('OWNER-LEVEL helper semantics: is_active_admin false for employee',
  hadir_internal.hadir_is_active_admin() is false);
select tests.expect('OWNER-LEVEL helper semantics: is_eligible true (active+activated+active dept)',
  hadir_internal.hadir_is_eligible() is true);
select tests.expect('OWNER-LEVEL helper semantics: is_eligible_admin false for employee',
  hadir_internal.hadir_is_eligible_admin() is false);

select tests.become('13131313-1313-1313-1313-131313131313');
select tests.expect('OWNER-LEVEL helper semantics: is_active_department false for LEGF member',
  hadir_internal.hadir_is_active_department() is false);

select tests.become('12121212-1212-1212-1212-121212121212');
select tests.expect('OWNER-LEVEL helper semantics: is_active_profile false for deactivated Farah',
  hadir_internal.hadir_is_active_profile() is false);

-- Explicit success marker: reaching this SELECT proves every assertion passed
select 'SUITE PASSED: phase1c ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â all assertions completed' as result;
rollback;
