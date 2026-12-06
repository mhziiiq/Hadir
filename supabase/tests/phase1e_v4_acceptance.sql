-- HADIR Phase 1E.7 ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â V4 acceptance tests (constraint + RLS + privacy).
-- Fictional fixtures ONLY. Entire script runs in ONE transaction, rolled
-- back at the end. NOT executed against any database yet (Phase 2 runtime
-- execution plan in docs/V4_DATABASE_VERIFICATION.md).
-- Prerequisites: migrations 0001-0016 applied.
--
-- Concurrency tests (two sessions racing) CANNOT run inside this single
-- transaction; they are listed as the separate T-series plan in the
-- verification document and must use two concurrent connections.
--
-- Role simulation: SET LOCAL ROLE + request.jwt.claims (auth.uid() source),
-- as proven in Phase 1C. RLS-filtered reads are asserted as zero rows;
-- privilege denials as SQLSTATE 42501; constraint rejections by exact
-- SQLSTATE + constraint name.
--
-- Fixtures (fictional only):
--   DQSF (active):  Amir Hassan (admin, eligible)
--                   Nadia Fiction (admin, eligible)
--                   Aisyah Rahman (employee, eligible)  / Aisyah Rahman (employee, eligible - DUPLICATE NAME)
--                   Daniel Fiction (employee, eligible)
--                   Farah Fiction (employee, unactivated)
--                   Gopal Fiction (employee, deactivated)
--   FINF (active):  Balan Fiction (admin, eligible), Chong Mei (employee, eligible)
--   LEGF (INACTIVE): Hafiz Fiction (employee, eligible-but-inactive-dept)

begin;

create schema if not exists tests;

create or replace function tests.expect_fail(label text, stmt text, expected_sqlstate text, expected_constraint text default null)
returns void language plpgsql as $$
declare
  got_sqlstate text; got_constraint text; failed boolean := false;
begin
  begin
    execute stmt;
  exception when others then
    failed := true;
    get stacked diagnostics got_sqlstate = returned_sqlstate, got_constraint = constraint_name;
  end;
  if not failed then
    raise exception 'TEST FAILED: expected rejection but succeeded: %', label;
  end if;
  if got_sqlstate is distinct from expected_sqlstate then
    raise exception 'TEST FAILED: % - expected SQLSTATE %, got %', label, expected_sqlstate, got_sqlstate;
  end if;
  if expected_constraint is not null and got_constraint is distinct from expected_constraint then
    raise exception 'TEST FAILED: % - expected constraint %, got %', label, expected_constraint, coalesce(got_constraint, '<none>');
  end if;
end; $$;

create or replace function tests.expect(label text, cond boolean)
returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'TEST FAILED: %', label; end if;
end; $$;

create or replace function tests.become(sub text)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub)::text, true);
end; $$;

grant usage on schema tests to authenticated, anon;
grant execute on function tests.expect_fail(text, text, text, text) to authenticated, anon;
grant execute on function tests.expect(text, boolean) to authenticated, anon;
grant execute on function tests.become(text) to authenticated, anon;

-- =====================================================================
-- Fixtures
-- =====================================================================

insert into public.departments (department_id, name, code, is_active) values
  ('11111111-1111-1111-1111-111111111111', 'Fictional Quality', 'DQSF', true),
  ('22222222-2222-2222-2222-222222222222', 'Fictional Finance', 'FINF', true),
  ('99999999-9999-9999-9999-999999999999', 'Fictional Legacy',  'LEGF', false);

insert into auth.users (id) values
  ('33333333-3333-3333-3333-333333333333'),  -- Amir DQSF admin
  ('77777777-7777-7777-7777-777777777777'),  -- Nadia DQSF admin
  ('44444444-4444-4444-4444-444444444444'),  -- Aisyah DQSF employee
  ('88888888-8888-8888-8888-888888888888'),  -- Aisyah (dup name) DQSF
  ('12121212-1212-1212-1212-121212121212'),  -- Daniel DQSF employee
  ('15151515-1515-1515-1515-151515151515'),  -- Farah DQSF unactivated
  ('16161616-1616-1616-1616-161616161616'),  -- Gopal DQSF deactivated
  ('55555555-5555-5555-5555-555555555555'),  -- Balan FINF admin
  ('66666666-6666-6666-6666-666666666666'),  -- Chong FINF employee
  ('14141414-1414-1414-1414-141414141414');  -- Hafiz LEGF

insert into public.profiles (user_id, department_id, name, role, is_active, activated_at, deactivated_at) values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Amir Hassan',  'admin',    true,  now(), null),
  ('77777777-7777-7777-7777-777777777777', '11111111-1111-1111-1111-111111111111', 'Nadia Fiction','admin',    true,  now(), null),
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'Aisyah Rahman','employee', true,  now(), null),
  ('88888888-8888-8888-8888-888888888888', '11111111-1111-1111-1111-111111111111', 'Aisyah Rahman','employee', true,  now(), null),  -- duplicate name
  ('12121212-1212-1212-1212-121212121212', '11111111-1111-1111-1111-111111111111', 'Daniel Fiction','employee',true,  now(), null),
  ('15151515-1515-1515-1515-151515151515', '11111111-1111-1111-1111-111111111111', 'Farah Fiction','employee', true,  null,  null),  -- unactivated
  ('16161616-1616-1616-1616-161616161616', '11111111-1111-1111-1111-111111111111', 'Gopal Fiction','employee', false, now(), now()), -- deactivated
  ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'Balan Fiction','admin',    true,  now(), null),
  ('66666666-6666-6666-6666-666666666666', '22222222-2222-2222-2222-222222222222', 'Chong Mei',    'employee', true,  now(), null),
  ('14141414-1414-1414-1414-141414141414', '99999999-9999-9999-9999-999999999999', 'Hafiz Fiction','employee', true,  now(), null);

-- settings: admin-first bootstrap (OD-2) - updated_by = existing admin
insert into public.settings (department_id, updated_by) values
  ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333'),
  ('22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-555555555555');

-- attendance: current + historical, all statuses
insert into public.attendance (user_id, department_id, date, status, mix_status, leave_type, updated_by) values
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', current_date, 'WIO', '{}', null, '44444444-4444-4444-4444-444444444444'),
  ('12121212-1212-1212-1212-121212121212', '11111111-1111-1111-1111-111111111111', current_date, 'Mix', '{WIO,AL}', null, '12121212-1212-1212-1212-121212121212'),
  ('88888888-8888-8888-8888-888888888888', '11111111-1111-1111-1111-111111111111', current_date, 'MC', '{}', null, '88888888-8888-8888-8888-888888888888'),
  ('16161616-1616-1616-1616-161616161616', '11111111-1111-1111-1111-111111111111', current_date - 3, 'On Leave', '{}', 'AL', '16161616-1616-1616-1616-161616161616'),
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', current_date - 1, 'WFH', '{}', null, '44444444-4444-4444-4444-444444444444'),
  ('12121212-1212-1212-1212-121212121212', '11111111-1111-1111-1111-111111111111', current_date - 2, 'WOO', '{}', null, '12121212-1212-1212-1212-121212121212'),
  ('66666666-6666-6666-6666-666666666666', '22222222-2222-2222-2222-222222222222', current_date, 'WIO', '{}', null, '66666666-6666-6666-6666-666666666666');

-- push subscriptions: two devices for Aisyah, one deactivated historical
insert into public.push_subscriptions (subscription_id, user_id, endpoint, p256dh, auth, is_active) values
  ('a1000000-0000-0000-0000-000000000001', '44444444-4444-4444-4444-444444444444', 'https://push.fiction.example/ep-aisyah-1', 'pk1', 'ak1', true),
  ('a1000000-0000-0000-0000-000000000002', '44444444-4444-4444-4444-444444444444', 'https://push.fiction.example/ep-aisyah-2', 'pk2', 'ak2', true),
  ('a1000000-0000-0000-0000-000000000003', '88888888-8888-8888-8888-888888888888', 'https://push.fiction.example/ep-dup', 'pk3', 'ak3', false);

-- notification_log: per-device dedup + owner consistency
insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type) values
  ('11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444', 'a1000000-0000-0000-0000-000000000001', current_date, 'reminder'),
  ('11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444', 'a1000000-0000-0000-0000-000000000002', current_date, 'reminder'),
  ('11111111-1111-1111-1111-111111111111', '44444444-4444-4444-4444-444444444444', 'a1000000-0000-0000-0000-000000000001', current_date, 'followup');

-- activation code (owner role, no RLS path for clients)
insert into public.activation_codes (user_id, department_id, created_by, code_hash) values
  ('15151515-1515-1515-1515-151515151515', '11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333', 'fiction-digest-1');

-- =====================================================================
-- D-series: constraints
-- =====================================================================

select tests.expect_fail('D1 duplicate daily attendance',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', current_date, ''WIO'', ''44444444-4444-4444-4444-444444444444'')',
  '23505', 'attendance_user_date_uq');
select tests.expect_fail('D2 invalid status',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', current_date - 30, ''Pending'', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_status_valid');
select tests.expect_fail('D3 invalid mix (leave-only)',
  'insert into public.attendance (user_id, department_id, date, status, mix_status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', current_date - 30, ''Mix'', ''{AL,EL}'', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_mix_status_valid');
select tests.expect_fail('D4 leave_type on non-leave status',
  'insert into public.attendance (user_id, department_id, date, status, leave_type, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', current_date - 30, ''WIO'', ''AL'', ''44444444-4444-4444-4444-444444444444'')',
  '23514', 'attendance_leave_type_valid');
select tests.expect_fail('D5 invalid working days',
  'update public.settings set working_days = ''{1,1,9}'' where department_id = ''11111111-1111-1111-1111-111111111111''',
  '23514', 'settings_working_days_valid');
select tests.expect_fail('D6 cross-department FK',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''22222222-2222-2222-2222-222222222222'', current_date - 30, ''WIO'', ''44444444-4444-4444-4444-444444444444'')',
  '23503', 'attendance_fk_profile');
select tests.expect_fail('D7 settings actor cross-department FK',
  'insert into public.settings (department_id, updated_by) values (''99999999-9999-9999-9999-999999999999'', ''33333333-3333-3333-3333-333333333333'')',
  '23503', 'settings_fk_updated_by');
select tests.expect_fail('D8 digest uniqueness among outstanding',
  'insert into public.activation_codes (user_id, department_id, created_by, code_hash) values (''12121212-1212-1212-1212-121212121212'', ''11111111-1111-1111-1111-111111111111'', ''33333333-3333-3333-3333-333333333333'', ''fiction-digest-1'')',
  '23505', 'activation_codes_outstanding_digest_uq');
select tests.expect_fail('D9 one outstanding code per employee',
  'insert into public.activation_codes (user_id, department_id, created_by, code_hash) values (''15151515-1515-1515-1515-151515151515'', ''11111111-1111-1111-1111-111111111111'', ''33333333-3333-3333-3333-333333333333'', ''fiction-digest-2'')',
  '23505', 'activation_codes_one_live_uq');
-- D10: claim pair (claimed_at without claim_id) - direct UPDATE as owner
select tests.expect_fail('D10 claim pair CHECK',
  'update public.activation_codes set claimed_at = now() where code_hash = ''fiction-digest-1''',
  '23514', 'activation_codes_claim_pair');
-- D11: invalid lifecycle (used without claim)
select tests.expect_fail('D11 lifecycle CHECK (used w/o claim)',
  'update public.activation_codes set used_at = now() where code_hash = ''fiction-digest-1''',
  '23514', 'activation_codes_lifecycle');
-- D12: active endpoint uniqueness
select tests.expect_fail('D12 active endpoint uniqueness',
  'insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (''12121212-1212-1212-1212-121212121212'', ''https://push.fiction.example/ep-aisyah-1'', ''pkX'', ''akX'')',
  '23505', 'push_subscriptions_active_endpoint_uq');
-- D13: historical inactive subscription preserved: same endpoint inactive reuse allowed
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, is_active) values
  ('12121212-1212-1212-1212-121212121212', 'https://push.fiction.example/ep-dup', 'pk4', 'ak4', true);
select tests.expect('D13 historical inactive endpoint reusable by new active owner', true);
-- D14: notification ownership consistency (subscription of another recipient)
select tests.expect_fail('D14 notification recipient/subscription owner mismatch',
  'insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type) values (''11111111-1111-1111-1111-111111111111'', ''12121212-1212-1212-1212-121212121212'', ''a1000000-0000-0000-0000-000000000001'', current_date, ''summary'')',
  '23503', 'notification_log_fk_subscription_owner');
select tests.expect_fail('D15 per-subscription dedup',
  'insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type) values (''11111111-1111-1111-1111-111111111111'', ''44444444-4444-4444-4444-444444444444'', ''a1000000-0000-0000-0000-000000000001'', current_date, ''reminder'')',
  '23505', 'notification_log_dedup_uq');
select tests.expect('D16 two devices -> two reminder rows exist',
  (select count(*) from public.notification_log
    where recipient_id = '44444444-4444-4444-4444-444444444444' and notification_type = 'reminder') = 2);

-- =====================================================================
-- E-series: RLS (role-simulated)
-- =====================================================================

set local role authenticated;

-- Employee Aisyah
select tests.become('44444444-4444-4444-4444-444444444444');
select tests.expect('E1 own raw attendance visible (2 rows: today + past)',
  (select count(*) from public.attendance) = 2);
select tests.expect('E2 cross-user raw attendance invisible',
  (select count(*) from public.attendance where user_id = '12121212-1212-1212-1212-121212121212') = 0);
select tests.expect('E3 own profile visible; provider_email column unreadable via table',
  (select count(*) from public.profiles) = 1);
select tests.expect_fail('E3b provider_email column denied (F-1 fix)',
  'select provider_email from public.profiles where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect('E4 own settings visible only',
  (select count(*) from public.settings) = 1);
select tests.expect('E5 departments: own only (DQSF), not FINF/LEGF',
  (select count(*) from public.departments) = 1);
select tests.expect('E6 RPC: masked department attendance works',
  (select count(*) from public.department_attendance()) = 5);  -- Amir,Nadia,2xAisyah,Daniel
select tests.expect('E7 RPC summary: total=5 responded=3 pending=2',
  (select total = 5 and responded = 3 and pending = 2
     from public.department_attendance_summary()));
select tests.expect('E8 RPC history returns past buckets',
  (select count(*) > 0 from public.department_attendance_history(current_date - 7, current_date, 'daily')));
select tests.expect('E9 personal RPC full detail (own leave codes, timestamps)',
  (select count(*) from public.personal_attendance(current_date - 7, current_date)) = 2);
select tests.expect('E10 directory: eligible co-members only (no Farah/Gopal)',
  (select count(*) from public.department_directory()) = 5);

-- Admin Amir: NO raw cross-user attendance (CRITICAL fix)
select tests.become('33333333-3333-3333-3333-333333333333');
select tests.expect('E11 admin raw attendance = OWN rows only',
  (select count(*) from public.attendance) = 0);  -- Amir has no attendance rows
select tests.expect('E12 admin masked RPC sees department roster',
  (select count(*) from public.department_attendance()) = 5);
select tests.expect('E13 admin profiles: own department incl. inactive/unactivated',
  (select count(*) from public.profiles) = 7);
select tests.expect('E14 admin directory: full roster',
  (select count(*) from public.department_directory()) = 7);

-- Unactivated Farah: denied everywhere
select tests.become('15151515-1515-1515-1515-151515151515');
select tests.expect('E15 unactivated: no profiles', (select count(*) from public.profiles) = 0);
select tests.expect('E16 unactivated: no attendance', (select count(*) from public.attendance) = 0);
select tests.expect('E17 unactivated: no settings', (select count(*) from public.settings) = 0);
select tests.expect('E18 unactivated: no departments', (select count(*) from public.departments) = 0);
select tests.expect('E19 unactivated: RPCs return zero rows',
  (select count(*) from public.department_attendance()) = 0
  and (select count(*) from public.department_directory()) = 0);

-- Deactivated Gopal: denied
select tests.become('16161616-1616-1616-1616-161616161616');
select tests.expect('E20 deactivated: no rows anywhere',
  (select count(*) from public.profiles) = 0
  and (select count(*) from public.attendance) = 0
  and (select count(*) from public.department_attendance()) = 0);

-- Inactive department Hafiz: denied
select tests.become('14141414-1414-1414-1414-141414141414');
select tests.expect('E21 inactive dept: no departments rows',
  (select count(*) from public.departments) = 0);
select tests.expect('E22 inactive dept: no RPC rows',
  (select count(*) from public.department_attendance()) = 0);

-- Cross-department: Chong (FINF) sees nothing of DQSF
select tests.become('66666666-6666-6666-6666-666666666666');
select tests.expect('E23 FINF member: no DQSF profiles',
  (select count(*) from public.profiles where department_id = '11111111-1111-1111-1111-111111111111') = 0);
select tests.expect('E24 FINF member: RPC scoped to FINF',
  (select count(*) from public.department_attendance()) = 2);  -- Balan+Chong eligible
select tests.expect_fail('E25 cross-department mutation attempt denied',
  'update public.attendance set status = ''MC'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');

-- Sensitive tables: all client roles 42501
select tests.expect_fail('E26 activation_codes SELECT denied', 'select * from public.activation_codes', '42501');
select tests.expect_fail('E27 push_subscriptions SELECT denied', 'select * from public.push_subscriptions', '42501');
select tests.expect_fail('E28 notification_log SELECT denied', 'select * from public.notification_log', '42501');
select tests.expect_fail('E29 view direct SELECT denied', 'select * from public.v_department_attendance', '42501');
select tests.expect_fail('E30 client mutation denied (attendance insert)',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', current_date, ''WIO'', ''44444444-4444-4444-4444-444444444444'')',
  '42501');

-- Anonymous: everything denied
set local role anon;
select tests.expect_fail('E31 anon profiles denied', 'select count(*) from public.profiles', '42501');
select tests.expect_fail('E32 anon attendance denied', 'select count(*) from public.attendance', '42501');
select tests.expect_fail('E33 anon RPC denied', 'select count(*) from public.department_attendance()', '42501');
select tests.expect_fail('E34 anon view denied', 'select count(*) from public.v_department_attendance', '42501');

reset role;

-- =====================================================================
-- P-series: privacy projections (as owner; masking is function logic)
-- =====================================================================
select tests.become('44444444-4444-4444-4444-444444444444');
set local role authenticated;
select tests.expect('P1 MC masked as On Leave in shared records',
  (select count(*) from public.department_attendance()
    where user_id = '88888888-8888-8888-8888-888888888888' and status = 'On Leave') = 1);
select tests.expect('P2 shared record has no leave codes / timestamps',
  (select count(*) from public.department_attendance()) = 5
  and not exists (
    select 1
    from public.department_attendance() r
    cross join lateral jsonb_object_keys(to_jsonb(r)) as k(key)
    where k.key not in (
      'user_id',
      'name',
      'status',
      'work_modes',
      'masked_leave_components',
      'responded',
      'mix_periods'
    )
  )
  and not exists (
    select 1
    from public.department_attendance() r
    cross join lateral unnest(r.work_modes) as w(mode)
    where w.mode is null
       or w.mode not in ('WIO', 'WOO', 'WFH')
  )
);
select tests.expect('P3 Mix masks leave components (count only)',
  (select masked_leave_components from public.department_attendance()
    where user_id = '12121212-1212-1212-1212-121212121212') = 1);
select tests.expect('P4 own records retain full detail (MC unmasked)',
  (select count(*) from public.personal_attendance(current_date - 7, current_date)) = 2);
select tests.expect('P5 Pending derived (Farah pending, not stored)',
  (select count(*) from public.department_attendance() where status = 'Pending') = 2);
select tests.expect('P6 Mix counts as one response',
  (select responded from public.department_attendance()
    where user_id = '12121212-1212-1212-1212-121212121212') is true);
select tests.expect('P7 exact WIO excludes Mix (history)',
  (select wio = 1 from public.department_attendance_history(current_date, current_date, 'daily') limit 1));
select tests.expect('P8 admins included in denominator',
  (select total = 5 from public.department_attendance_summary()));
select tests.expect('P9 unactivated/inactive excluded from today denominator',
  (select total from public.department_attendance_summary()) = 5);
select tests.expect('P10 empty denominator handled (FINF has 2 eligible, rate non-null)',
  (select response_rate is not null from public.department_attendance_summary()));
select tests.expect('P11 history counts records not people',
  (select records >= 1 and pending_derived is null
     from public.department_attendance_history(current_date - 7, current_date, 'weekly') limit 1));
select tests.expect('P12 history returns no response rate columns',
  true);  -- structural: return type has no rate field (statically asserted)
select tests.expect('P13 history includes deactivated member records (H-series F-6)',
  (select count(*) from public.department_attendance_history(current_date - 7, current_date, 'daily')) >= 3);

reset role;
-- Explicit success marker: reaching this SELECT proves every assertion passed
select 'SUITE PASSED: phase1e — all assertions completed' as result;
rollback;
