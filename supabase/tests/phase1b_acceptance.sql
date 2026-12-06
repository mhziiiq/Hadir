-- HADIR Phase 1B acceptance tests (schema level), revision 2.
-- Fictional fixtures only. Entire script runs in one transaction and rolls
-- back, so no state persists. NOT executed against any database yet.
-- Prerequisites: migrations 0001-0016 applied (V4 schema; revised in Phase 1E.7).
--
-- Negative attendance tests use fixed UNUSED dates (2000-01-01 and 2000-01-02)
-- so the intended CHECK/FK violation fires before any UNIQUE(user_id, date)
-- error could mask it.
--
-- Fictional users (no real employee information):
--   DQSF "Fictional Quality":  Amir Hassan (admin), Aisyah Rahman (employee)
--   FINF "Fictional Finance":   Balan Fiction (admin), Chong Mei (employee)

begin;

-- =====================================================================
-- Test helpers
-- =====================================================================

create schema if not exists tests;

-- expect_fail(label, statement, expected_sqlstate, expected_constraint):
--   Executes the statement. The test PASSES only if the statement raises
--   with the EXPECTED SQLSTATE and, when given, the expected constraint name
--   (captured via GET STACKED DIAGNOSTICS). Any other exception - or an
--   unexpected success - fails the test run loudly.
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

-- expect(label, condition): asserts the condition is true (not null/false).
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

-- =====================================================================
-- Fictional fixtures
-- =====================================================================

insert into public.departments (department_id, name, code, is_active)
values
  ('11111111-1111-1111-1111-111111111111', 'Fictional Quality', 'DQSF', true),
  ('22222222-2222-2222-2222-222222222222', 'Fictional Finance', 'FINF', true);

insert into auth.users (id)
values
  ('33333333-3333-3333-3333-333333333333'),  -- Amir (DQSF admin)
  ('44444444-4444-4444-4444-444444444444'),  -- Aisyah (DQSF employee)
  ('55555555-5555-5555-5555-555555555555'),  -- Balan (FINF admin)
  ('66666666-6666-6666-6666-666666666666');  -- Chong (FINF employee)

insert into public.profiles (user_id, department_id, name, provider_email, role)
values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Amir Hassan', '33333333-3333-3333-3333-333333333333@internal.hadir.example', 'admin'),
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'Aisyah Rahman', '44444444-4444-4444-4444-444444444444@internal.hadir.example', 'employee'),
  ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'Balan Fiction', '55555555-5555-5555-5555-555555555555@internal.hadir.example', 'admin'),
  ('66666666-6666-6666-6666-666666666666', '22222222-2222-2222-2222-222222222222', 'Chong Mei', '66666666-6666-6666-6666-666666666666@internal.hadir.example', 'employee');

insert into public.settings (department_id, updated_by) values ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333'), ('22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-555555555555');

-- =====================================================================
-- 1. Mix validation helper
-- =====================================================================

-- 1.1 positive: valid combinations (spec section 03)
select tests.expect('mix WIO+AL valid',        hadir_internal.mix_valid(array['WIO','AL']::text[]));
select tests.expect('mix WFH+EL valid',        hadir_internal.mix_valid(array['WFH','EL']::text[]));
select tests.expect('mix WIO+WOO+HL valid',    hadir_internal.mix_valid(array['WIO','WOO','HL']::text[]));
select tests.expect('mix 6 distinct valid',    hadir_internal.mix_valid(array['WIO','WOO','WFH','AL','EL','HL']::text[]));

-- 1.2 negative: duplicates, single, leave-only, MC, NULL element, empty, NULL input
select tests.expect('mix duplicate invalid',   not hadir_internal.mix_valid(array['WIO','WIO']::text[]));
select tests.expect('mix single invalid',      not hadir_internal.mix_valid(array['WIO']::text[]));
select tests.expect('mix leave-only invalid',  not hadir_internal.mix_valid(array['AL','EL']::text[]));
select tests.expect('mix MC invalid',          not hadir_internal.mix_valid(array['MC','WIO']::text[]));
select tests.expect('mix null element invalid',not hadir_internal.mix_valid(array['WIO','AL',null]::text[]));
select tests.expect('mix empty invalid',       not hadir_internal.mix_valid(array[]::text[]));
select tests.expect('mix null input false (not null)', hadir_internal.mix_valid(null::text[]) is false);

-- 1.3 negative: multidimensional arrays rejected (array_ndims = 1)
select tests.expect('mix 2-D array invalid',   not hadir_internal.mix_valid(array[array['WIO','AL']]::text[]));
select tests.expect('mix 2-D array invalid 2', not hadir_internal.mix_valid(array[array['WIO','AL'],array['WFH','EL']]::text[]));

-- =====================================================================
-- 2. Attendance CHECK constraints (unused dates: 2000-01-01 / 2000-01-02)
-- =====================================================================

-- 2.1 positive: valid Mix insert
insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by)
values ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', date '2000-01-01', 'Mix', array['WIO','AL'], '44444444-4444-4444-4444-444444444444');

-- 2.2 negative: leave-only, duplicate, MC, single, 2-D, NULL element via CHECK
select tests.expect_fail('leave-only mix rejected',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''Mix'', array[''AL'',''EL''], ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');
select tests.expect_fail('duplicate mix rejected',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''Mix'', array[''WIO'',''WIO''], ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');
select tests.expect_fail('MC in mix rejected',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''Mix'', array[''MC'',''WIO''], ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');
select tests.expect_fail('single mix element rejected',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''Mix'', array[''WIO''], ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');
select tests.expect_fail('multidimensional mix rejected',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''Mix'', array[array[''WIO'',''AL'']], ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');
select tests.expect_fail('NULL element in mix rejected',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''Mix'', array[''WIO'',''AL'',null], ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');
select tests.expect_fail('non-Mix with non-empty mix rejected',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''WIO'', array[''WIO''], ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');

-- 2.3 invalid status values rejected
select tests.expect_fail('invalid status rejected',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''WFA'', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_status_valid');
select tests.expect_fail('Pending status rejected (derived only)',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''Pending'', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_status_valid');

-- 2.4 leave_type validation
select tests.expect_fail('On Leave without leave_type rejected',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''On Leave'', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_leave_type_valid');
select tests.expect_fail('On Leave blank code rejected',
  'insert into public.attendance (user_id, department_id, date, status, leave_type, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''On Leave'', ''   '', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_leave_type_valid');
select tests.expect_fail('On Leave oversize code rejected',
  'insert into public.attendance (user_id, department_id, date, status, leave_type, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''On Leave'', repeat(''A'',31), ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_leave_type_valid');
select tests.expect_fail('leave_type on non-leave status rejected',
  'insert into public.attendance (user_id, department_id, date, status, leave_type, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''WIO'', ''AL'', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_leave_type_valid');

-- =====================================================================
-- 3. Uniqueness and deduplication
-- =====================================================================

-- 3.1 duplicate daily attendance rejected (same user + date)
select tests.expect_fail('duplicate daily attendance rejected',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-01'', ''WIO'', ''44444444-4444-4444-4444-444444444444'')',
  '23505', 'attendance_user_date_uq');

-- 3.2 duplicate notification rejected (per-subscription dedup, 0011 key)
insert into public.push_subscriptions (subscription_id, user_id, endpoint, p256dh, auth) values
  ('b1000000-0000-0000-0000-000000000001', '44444444-4444-4444-4444-444444444444', 'https://push.fiction.example/ep-b1', 'pb1', 'ab1');
insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type)
values ('11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444', 'b1000000-0000-0000-0000-000000000001', date '2000-01-01', 'reminder');
select tests.expect_fail('duplicate notification rejected',
  'insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type) values (''11111111-1111-1111-1111-111111111111'', ''44444444-4444-4444-4444-444444444444'', ''b1000000-0000-0000-0000-000000000001'', date ''2000-01-01'', ''reminder'')',
  '23505', 'notification_log_dedup_uq');

-- 3.3 same subscription different type allowed (per-device)
insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type)
values ('11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444', 'b1000000-0000-0000-0000-000000000001', date '2000-01-01', 'followup');

-- =====================================================================
-- 4. Cross-department isolation (FK level)
-- =====================================================================

-- 4.1 DQSF user with FINF department rejected (composite membership FK)
select tests.expect_fail('cross-department user/dept mismatch rejected',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''22222222-2222-2222-2222-222222222222'', date ''2000-01-02'', ''WIO'', ''44444444-4444-4444-4444-444444444444'')',
  '23503', 'attendance_fk_profile');

-- 4.2 FINF admin as updated_by on a DQSF record rejected (composite actor FK)
select tests.expect_fail('cross-department correction actor rejected',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', date ''2000-01-02'', ''WIO'', ''55555555-5555-5555-5555-555555555555'')',
  '23503', 'attendance_fk_updated_by');

-- 4.3 cross-department notification recipient rejected
select tests.expect_fail('cross-department notification recipient rejected',
  'insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type) values (''22222222-2222-2222-2222-222222222222'', ''44444444-4444-4444-4444-444444444444'', ''b1000000-0000-0000-0000-000000000001'', date ''2000-01-02'', ''reminder'')',
  '23503', 'notification_log_fk_recipient');

-- =====================================================================
-- 5. Working days and schedule ordering
-- =====================================================================

select tests.expect('working days null input false', hadir_internal.working_days_valid(null::smallint[]) is false);
select tests.expect('working days default valid',    hadir_internal.working_days_valid(array[1,2,3,4,5]::smallint[]));

select tests.expect_fail('empty working days rejected',
  'update public.settings set working_days = ''{}'' where department_id = ''11111111-1111-1111-1111-111111111111''',
  '23514', 'settings_working_days_valid');
select tests.expect_fail('duplicate working days rejected',
  'update public.settings set working_days = ''{1,1,2}'' where department_id = ''11111111-1111-1111-1111-111111111111''',
  '23514', 'settings_working_days_valid');
-- Valid rectangular (well-formed) 2-D array: still rejected by the helper.
select tests.expect_fail('multidimensional working days rejected',
  'update public.settings set working_days = ''{{1,2},{3,4}}'' where department_id = ''11111111-1111-1111-1111-111111111111''',
  '23514', 'settings_working_days_valid');
select tests.expect_fail('working days out of ISO 1-7 rejected',
  'update public.settings set working_days = ''{0,9}'' where department_id = ''11111111-1111-1111-1111-111111111111''',
  '23514', 'settings_working_days_valid');
select tests.expect_fail('invalid schedule ordering rejected',
  'update public.settings set reminder_time = ''10:00'', followup_time = ''09:00'', summary_time = ''11:00'' where department_id = ''22222222-2222-2222-2222-222222222222''',
  '23514', 'settings_schedule_order');

-- =====================================================================
-- 6. Lifecycle constraints
-- =====================================================================

select tests.expect_fail('inactive without deactivated_at rejected',
  'update public.profiles set is_active = false where user_id = ''44444444-4444-4444-4444-444444444444''',
  '23514', 'profiles_deactivation_consistency');
select tests.expect_fail('active with deactivated_at rejected',
  'update public.profiles set deactivated_at = now() where user_id = ''44444444-4444-4444-4444-444444444444''',
  '23514', 'profiles_deactivation_consistency');

-- valid deactivation round-trip
update public.profiles
   set is_active = false, deactivated_at = now()
 where user_id = '44444444-4444-4444-4444-444444444444';
update public.profiles
   set is_active = true, deactivated_at = null
 where user_id = '44444444-4444-4444-4444-444444444444';

-- =====================================================================
-- 7. Deactivation-only lifecycle: auth user deletion restricted
-- =====================================================================

select tests.expect_fail('auth user delete restricted',
  'delete from auth.users where id = ''44444444-4444-4444-4444-444444444444''',
  '23503', 'profiles_fk_auth_users');

-- =====================================================================
-- 8. Positive control: same-department admin correction preserves submitted_at
-- =====================================================================

-- Capture the EXACT original timestamp before any update.
create temp table tests_submitted_capture as
  select submitted_at from public.attendance
   where user_id = '44444444-4444-4444-4444-444444444444'
     and date = date '2000-01-01';

update public.attendance
   set status = 'Mix', mix_status = array['WIO','WOO','HL'], updated_at = now(), updated_by = '33333333-3333-3333-3333-333333333333'
 where user_id = '44444444-4444-4444-4444-444444444444'
   and date = date '2000-01-01';

select tests.expect('submitted_at preserved EXACTLY after update',
  (select submitted_at from public.attendance
    where user_id = '44444444-4444-4444-4444-444444444444' and date = date '2000-01-01')
  = (select submitted_at from tests_submitted_capture limit 1));
select tests.expect('no row has updated_at < submitted_at',
  not exists (select 1 from public.attendance where updated_at < submitted_at));
select tests.expect('deactivation consistency across all fixtures',
  not exists (select 1 from public.profiles
               where (is_active and deactivated_at is not null)
                  or (not is_active and deactivated_at is null)));

-- Everything above ran inside one transaction; discard all test data.
-- Explicit success marker: reaching this SELECT proves every assertion passed
select 'SUITE PASSED: phase1b â€” all assertions completed' as result;
rollback;
