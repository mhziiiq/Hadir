-- HADIR Phase 1F.2 — employee management acceptance suite (rollback-safe).
-- Fictional fixtures; single transaction, rolled back. NOT executed yet.
-- Prerequisites: migrations 0001-0020 applied.
--
-- Notes per instructions:
--  * No direct private-schema helper invocation under simulated roles.
--  * Mutations separated from stored-data verification (reset role between).
--  * Privileged (owner/reset-role) inspection where RLS would hide rows.
--  * Registration tested with pre-inserted fictional auth.users rows
--    with the exact reservation email and trusted marker an Edge call would set.

begin;

create schema if not exists tests;
create or replace function tests.expect_fail(label text, stmt text, expected_sqlstate text)
returns void language plpgsql as $$
declare got text; failed boolean := false;
begin
  begin
    execute stmt;
  exception when others then
    failed := true;
    get stacked diagnostics got = returned_sqlstate;
  end;
  if not failed then
    raise exception 'TEST FAILED: expected rejection but succeeded: %', label;
  end if;
  if got is distinct from expected_sqlstate then
    raise exception 'TEST FAILED: % - expected SQLSTATE %, got %', label, expected_sqlstate, got;
  end if;
end; $$;
create or replace function tests.expect(label text, cond boolean)
returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'TEST FAILED: %', label; end if;
end; $$;
create or replace function tests.become(sub text, session_id text default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_strip_nulls(json_build_object('sub', sub, 'session_id', session_id))::text, true);
end; $$;
grant usage on schema tests to authenticated, anon, service_role;
grant execute on function tests.expect_fail(text, text, text) to authenticated, anon, service_role;
grant execute on function tests.expect(text, boolean) to authenticated, anon, service_role;
grant execute on function tests.become(text, text) to authenticated, anon, service_role;

-- fixtures (fictional only)
insert into public.departments (department_id, name, code, is_active) values
  ('11111111-1111-1111-1111-111111111111', 'Fictional Quality', 'DQSF', true),
  ('22222222-2222-2222-2222-222222222222', 'Fictional Finance', 'FINF', true);
insert into auth.users (id) values
  ('33333333-3333-3333-3333-333333333333'),  -- Amir DQSF admin
  ('44444444-4444-4444-4444-444444444444'),  -- Aisyah DQSF employee
  ('45454545-4545-4545-4545-454545454545'),  -- Adnan DQSF employee (target)
  ('77777777-7777-7777-7777-777777777777'),  -- Nadia DQSF second admin
  ('55555555-5555-5555-5555-555555555555'),  -- Balan FINF admin
  ('61616161-6161-6161-6161-616161616161'),  -- fresh identity 1 (registration)
  ('15151515-1515-1515-1515-151515151515');  -- Intan DQSF unactivated employee
insert into public.profiles (user_id, department_id, name, provider_email, role, is_active, activated_at) values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Amir Hassan', '33333333-3333-3333-3333-333333333333@internal.hadir.example', 'admin',    true, now()),
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'Aisyah Rahman','44444444-4444-4444-4444-444444444444@internal.hadir.example', 'employee', true, now()),
  ('45454545-4545-4545-4545-454545454545', '11111111-1111-1111-1111-111111111111', 'Adnan Fiction','45454545-4545-4545-4545-454545454545@internal.hadir.example', 'employee', true, now()),
  ('77777777-7777-7777-7777-777777777777', '11111111-1111-1111-1111-111111111111', 'Nadia Fiction','77777777-7777-7777-7777-777777777777@internal.hadir.example', 'admin',    true, now()),
  ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'Balan Fiction','55555555-5555-5555-5555-555555555555@internal.hadir.example', 'admin',    true, now()),
  ('15151515-1515-1515-1515-151515151515', '11111111-1111-1111-1111-111111111111', 'Intan Fiction','15151515-1515-1515-1515-151515151515@internal.hadir.example', 'employee', true, null);
insert into public.settings (department_id, updated_by) values
  ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333'),
  ('22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-555555555555');
insert into public.attendance (user_id, department_id, date, status, updated_by) values
  ('45454545-4545-4545-4545-454545454545', '11111111-1111-1111-1111-111111111111', hadir_internal.my_today() - 2, 'WIO', '45454545-4545-4545-4545-454545454545');
insert into public.activation_codes (user_id, department_id, created_by, code_hash, revoked_at) values
  ('45454545-4545-4545-4545-454545454545', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'fict-hash-adnan-1', null),
  ('45454545-4545-4545-4545-454545454545', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'fict-hash-adnan-2', now() - interval '1 day');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('45454545-4545-4545-4545-454545454545', 'https://push.fiction.example/adnan-1', 'pk1', 'ak1'),
  ('45454545-4545-4545-4545-454545454545', 'https://push.fiction.example/adnan-2', 'pk2', 'ak2');

-- =====================================================================
-- 1. REGISTRATION (authorised admin)
-- =====================================================================
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect_fail('R1 authenticated admin cannot reserve directly',
  $$select public.reserve_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman')$$, '42501');
reset role;
set local role anon;
select tests.expect_fail('R2 anonymous cannot reconcile directly',
  $$select public.reconcile_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman')$$, '42501');
reset role;
set local role service_role;
select tests.expect_fail('R3 employee actor cannot reserve',
  $$select public.reserve_employee_registration('44444444-4444-4444-4444-444444444444', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman')$$, '42501');
select tests.expect_fail('R3b unactivated actor cannot reserve',
  $$select public.reserve_employee_registration('15151515-1515-1515-1515-151515151515', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman')$$, '42501');
select public.reserve_employee_registration('33333333-3333-3333-3333-333333333333', null,
  '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman') is not null as reserved;
select tests.expect('R4 a reserved request with no Auth row is pending',
  public.reconcile_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman') = '{"identity_ready":false}'::jsonb);
select tests.expect_fail('R4b same actor and key with changed payload is rejected',
  $$select public.reserve_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Different Name')$$, '23505');
select tests.expect_fail('R4c another department cannot finalize this reservation',
  $$select public.finalize_employee_registration('55555555-5555-5555-5555-555555555555', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman')$$, 'P0001');
reset role;

update auth.users u set email = r.synthetic_email, email_confirmed_at = now(),
  raw_user_meta_data = jsonb_build_object('hadir_provisioning_id', r.provisioning_id)
from hadir_internal.employee_registration_requests r
where u.id = '61616161-6161-6161-6161-616161616161'
  and r.request_id = '61616161-0000-4000-8000-000000000001';
set local role service_role;
select tests.expect_fail('R4d client-editable user metadata cannot establish provenance',
  $$select public.finalize_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman')$$, 'P0001');
reset role;

update auth.users u set raw_app_meta_data = u.raw_user_meta_data, raw_user_meta_data = '{}'::jsonb
where u.id = '61616161-6161-6161-6161-616161616161';
set local role service_role;
select tests.expect('R4e reconciliation recognizes the exact trusted identity',
  public.reconcile_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman') = '{"identity_ready":true}'::jsonb);
select tests.expect('R4f finalization returns the exact creation result',
  public.finalize_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman') =
    '{"user_id":"61616161-6161-6161-6161-616161616161","name":"Aisyah Rahman","role":"employee","is_active":true,"activated":false}'::jsonb);
select tests.expect('R4g retry after a committed finalization resolves to the same result',
  public.reconcile_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000001', 'Aisyah Rahman') =
    '{"result":{"user_id":"61616161-6161-6161-6161-616161616161","name":"Aisyah Rahman","role":"employee","is_active":true,"activated":false}}'::jsonb);
reset role;
select tests.expect('R4h profile stores native UUID and reserved Auth email in the actor department',
  (select count(*) from public.profiles p join auth.users u on p.user_id = u.id
    where p.user_id = '61616161-6161-6161-6161-616161616161' and p.provider_email = u.email
      and p.department_id = '11111111-1111-1111-1111-111111111111'
      and p.role = 'employee' and p.is_active and p.activated_at is null) = 1);
select tests.expect('R4i duplicate name registration leaves both distinct profiles',
  (select count(*) from public.profiles where name = 'Aisyah Rahman') = 2);

-- Even correctly marked Auth rows cannot be attached to a second profile.
set local role service_role;
select public.reserve_employee_registration('33333333-3333-3333-3333-333333333333', null,
  '61616161-0000-4000-8000-000000000002', 'Existing Fictional Identity') is not null as reserved;
reset role;
update auth.users u set email = r.synthetic_email, email_confirmed_at = now(),
  raw_app_meta_data = jsonb_build_object('hadir_provisioning_id', r.provisioning_id)
from hadir_internal.employee_registration_requests r
where u.id = '77777777-7777-7777-7777-777777777777'
  and r.request_id = '61616161-0000-4000-8000-000000000002';
update public.profiles set is_active = false, deactivated_at = now()
where user_id = '33333333-3333-3333-3333-333333333333';
set local role service_role;
select tests.expect_fail('R5 finalization rechecks the actor after reservation',
  $$select public.finalize_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000002', 'Existing Fictional Identity')$$, '42501');
reset role;
update public.profiles set is_active = true, deactivated_at = null
where user_id = '33333333-3333-3333-3333-333333333333';
set local role service_role;
select tests.expect_fail('R6 a reservation cannot bind an Auth identity with an existing admin profile',
  $$select public.finalize_employee_registration('33333333-3333-3333-3333-333333333333', null,
    '61616161-0000-4000-8000-000000000002', 'Existing Fictional Identity')$$, '23505');
reset role;

-- =====================================================================
-- 2. UPDATE NAME (authorised admin, target employee, own dept)
-- =====================================================================
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect('M4 update name returns updated row',
  (select to_jsonb(r) from public.update_employee_name('45454545-4545-4545-4545-454545454545', 'Adnan Renamed') r) =
  '{"user_id":"45454545-4545-4545-4545-454545454545","name":"Adnan Renamed"}'::jsonb);
reset role;
select tests.expect('M4b stored: name updated, dept/role unchanged',
  (select count(*) from public.profiles
    where user_id = '45454545-4545-4545-4545-454545454545'
      and name = 'Adnan Renamed' and role = 'employee'
      and department_id = '11111111-1111-1111-1111-111111111111') = 1);

-- update denial: self, admin target, cross-dept target, employee caller
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect_fail('M5a cannot target self',
  'select public.update_employee_name(''33333333-3333-3333-3333-333333333333'', ''Self'')', '42501');
select tests.expect_fail('M5b cannot target another admin',
  'select public.update_employee_name(''77777777-7777-7777-7777-777777777777'', ''Nadia X'')', '42501');
select tests.expect_fail('M5c cannot target cross-department user',
  'select public.update_employee_name(''55555555-5555-5555-5555-555555555555'', ''Balan X'')', '42501');
select tests.become('44444444-4444-4444-4444-444444444444');  -- employee caller
select tests.expect_fail('M5d employee cannot update names',
  'select public.update_employee_name(''45454545-4545-4545-4545-454545454545'', ''X'')', '42501');
reset role;

-- =====================================================================
-- 3. DEACTIVATE (authorised admin)
-- =====================================================================
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect('M6 deactivate returns row with side-effect counts',
  (select r.user_id = '45454545-4545-4545-4545-454545454545' and not r.is_active
    and r.deactivated_at is not null and r.revoked_codes = 1 and r.disabled_subscriptions = 2
    from public.deactivate_employee('45454545-4545-4545-4545-454545454545') r));

-- stored verification (privileged)
reset role;
select tests.expect('M6b profile deactivated with timestamp',
  (select count(*) from public.profiles
    where user_id = '45454545-4545-4545-4545-454545454545'
      and not is_active and deactivated_at is not null) = 1);
select tests.expect('M6c outstanding code revoked and historical revocation preserved',
  (select count(*) from public.activation_codes
    where user_id = '45454545-4545-4545-4545-454545454545'
      and ((code_hash = 'fict-hash-adnan-1' and revoked_at >= now())
        or (code_hash = 'fict-hash-adnan-2' and revoked_at = now() - interval '1 day'))) = 2);
select tests.expect('M6d both push subscriptions disabled',
  (select count(*) from public.push_subscriptions
    where user_id = '45454545-4545-4545-4545-454545454545'
      and not is_active) = 2);
select tests.expect('M6e attendance history preserved',
  (select count(*) from public.attendance
    where user_id = '45454545-4545-4545-4545-454545454545'
      and date = hadir_internal.my_today() - 2 and status = 'WIO') = 1);

-- immediate eligibility enforcement: deactivated target loses data access
set local role authenticated;
select tests.become('45454545-4545-4545-4545-454545454545');  -- now-deactivated Adnan
select tests.expect('M7 deactivated target sees no profiles via RLS',
  (select count(*) from public.profiles) = 0);
select tests.expect('M7b deactivated target directory RPC empty',
  (select count(*) from public.department_directory()) = 0);
reset role;

-- deactivate denial: self, admin target, cross-dept
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect_fail('M8a cannot deactivate self',
  'select public.deactivate_employee(''33333333-3333-3333-3333-333333333333'')', '42501');
select tests.expect_fail('M8b cannot deactivate another admin',
  'select public.deactivate_employee(''77777777-7777-7777-7777-777777777777'')', '42501');
select tests.become('55555555-5555-5555-5555-555555555555');  -- FINF admin
select tests.expect_fail('M8c cross-department deactivate denied',
  'select public.deactivate_employee(''45454545-4545-4545-4545-454545454545'')', '42501');
reset role;

-- =====================================================================
-- 4. REACTIVATE
-- =====================================================================
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect('M9 reactivate returns active row',
  (select to_jsonb(r) from public.reactivate_employee('45454545-4545-4545-4545-454545454545') r) =
  '{"user_id":"45454545-4545-4545-4545-454545454545","is_active":true,"activated":true}'::jsonb);
reset role;
select tests.expect('M9b stored: active again, activated_at still set (was activated)',
  (select count(*) from public.profiles
    where user_id = '45454545-4545-4545-4545-454545454545'
      and is_active and deactivated_at is null and activated_at = now()) = 1);
select tests.expect('M9c revoked codes NOT restored',
  (select count(*) from public.activation_codes
    where user_id = '45454545-4545-4545-4545-454545454545'
      and revoked_at is null) = 0);
select tests.expect('M9d disabled subscriptions NOT restored',
  (select count(*) from public.push_subscriptions
    where user_id = '45454545-4545-4545-4545-454545454545'
      and is_active) = 0);

-- reactivation of an UNACTIVATED employee must NOT activate them
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select public.deactivate_employee('15151515-1515-1515-1515-151515151515');
select tests.expect('M10 reactivate unactivated Intan',
  (select to_jsonb(r) from public.reactivate_employee('15151515-1515-1515-1515-151515151515') r) =
  '{"user_id":"15151515-1515-1515-1515-151515151515","is_active":true,"activated":false}'::jsonb);
reset role;
select tests.expect('M10b Intan still UNACTIVATED after reactivation',
  (select count(*) from public.profiles
    where user_id = '15151515-1515-1515-1515-151515151515'
      and is_active and activated_at is null) = 1);

-- =====================================================================
-- 5. SESSION CUTOFF (SQL claim simulation)
-- =====================================================================
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('ca000000-0000-4000-8000-000000000001', '45454545-4545-4545-4545-454545454545', now() - interval '1 day', clock_timestamp()),
  ('ca000000-0000-4000-8000-000000000002', '44444444-4444-4444-4444-444444444444', clock_timestamp() + interval '1 second', clock_timestamp()),
  ('ca000000-0000-4000-8000-000000000003', '45454545-4545-4545-4545-454545454545', clock_timestamp() + interval '1 second', clock_timestamp());
set local role authenticated;
select tests.become('45454545-4545-4545-4545-454545454545');
select tests.expect('S1 missing session ID denied after reactivation', not exists (select 1 from public.profiles));
select tests.become('45454545-4545-4545-4545-454545454545', 'invalid!');
select tests.expect('S2 malformed session ID fails closed', not exists (select 1 from public.department_directory()));
select tests.become('45454545-4545-4545-4545-454545454545', 'ca000000-0000-4000-8000-000000000002');
select tests.expect('S3 fresh session of a different user denied', not exists (select 1 from public.departments));
select tests.become('45454545-4545-4545-4545-454545454545', 'ca000000-0000-4000-8000-000000000004');
select tests.expect('S4 nonexistent session denied', not exists (select 1 from public.settings));
select tests.become('45454545-4545-4545-4545-454545454545', 'ca000000-0000-4000-8000-000000000001');
select tests.expect('S5 old session denied after reactivation despite recently updated session row',
  not exists (select 1 from public.attendance));
select tests.expect_fail('S6 attendance submission denied for old session',
  $$select public.submit_attendance('WIO', null, null)$$, '42501');
select tests.become('45454545-4545-4545-4545-454545454545', 'ca000000-0000-4000-8000-000000000003');
select tests.expect('S7 fresh session can read the original attendance',
  (select count(*) from public.attendance where status = 'WIO') = 1);
reset role;

-- =====================================================================
-- 6. DIRECT TABLE MUTATIONS DENIED (authenticated)
-- =====================================================================
set local role authenticated;
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect_fail('M11a direct profiles UPDATE denied',
  'update public.profiles set name = ''Hacked'' where user_id = ''45454545-4545-4545-4545-454545454545''', '42501');
select tests.expect_fail('M11b direct activation_codes UPDATE denied',
  'update public.activation_codes set revoked_at = null', '42501');
select tests.expect_fail('M11c direct push_subscriptions UPDATE denied',
  'update public.push_subscriptions set is_active = true', '42501');
select tests.expect_fail('M11d direct profiles DELETE denied',
  'delete from public.profiles where user_id = ''45454545-4545-4545-4545-454545454545''', '42501');
reset role;

-- Explicit success marker
select 'SUITE PASSED: phase1f2_employee_management — all assertions completed' as result;
rollback;
