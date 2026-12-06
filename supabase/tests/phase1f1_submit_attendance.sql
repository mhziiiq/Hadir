-- HADIR Phase 1F.1 — submit_attendance acceptance suite (rollback-safe).
-- Fictional fixtures; single transaction, rolled back. NOT executed yet.
-- Prerequisites: migrations 0001-0019 applied.
--
-- Role simulation: SET LOCAL ROLE + request.jwt.claims (auth.uid() source),
-- as proven in the prior suites. The RPC is SECURITY DEFINER so the role
-- simulation exercises the real eligibility/EXECUTE gates.
--
-- Fixtures: DQSF active (Amir admin elig; Aisyah emp elig; Intan unactivated;
-- Farah deactivated), FINF active (Balan admin elig), LEGF inactive (Gopal).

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
create or replace function tests.become(sub text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub)::text, true);
end; $$;
grant usage on schema tests to authenticated, anon;
grant execute on function tests.expect_fail(text, text, text) to authenticated, anon;
grant execute on function tests.expect(text, boolean) to authenticated, anon;
grant execute on function tests.become(text) to authenticated, anon;

-- fixtures
insert into public.departments (department_id, name, code, is_active) values
  ('11111111-1111-1111-1111-111111111111', 'Fictional Quality', 'DQSF', true),
  ('22222222-2222-2222-2222-222222222222', 'Fictional Finance', 'FINF', true),
  ('99999999-9999-9999-9999-999999999999', 'Fictional Legacy',  'LEGF', false);
insert into auth.users (id) values
  ('33333333-3333-3333-3333-333333333333'),
  ('44444444-4444-4444-4444-444444444444'),
  ('15151515-1515-1515-1515-151515151515'),
  ('16161616-1616-1616-1616-161616161616'),
  ('55555555-5555-5555-5555-555555555555'),
  ('13131313-1313-1313-1313-131313131313');
insert into public.profiles (user_id, department_id, name, provider_email, role, is_active, activated_at, deactivated_at) values
  ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'Amir Hassan', '33333333-3333-3333-3333-333333333333@internal.hadir.example', 'admin',    true,  now(), null),
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'Aisyah Rahman','44444444-4444-4444-4444-444444444444@internal.hadir.example', 'employee', true,  now(), null),
  ('15151515-1515-1515-1515-151515151515', '11111111-1111-1111-1111-111111111111', 'Intan Fiction','15151515-1515-1515-1515-151515151515@internal.hadir.example', 'employee', true,  null,  null),
  ('16161616-1616-1616-1616-161616161616', '11111111-1111-1111-1111-111111111111', 'Farah Fiction','16161616-1616-1616-1616-161616161616@internal.hadir.example', 'employee', false, now(), now()),
  ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'Balan Fiction','55555555-5555-5555-5555-555555555555@internal.hadir.example', 'admin',    true,  now(), null),
  ('13131313-1313-1313-1313-131313131313', '99999999-9999-9999-9999-999999999999', 'Gopal Fiction','13131313-1313-1313-1313-131313131313@internal.hadir.example', 'employee', true,  now(), null);
insert into public.settings (department_id, updated_by) values
  ('11111111-1111-1111-1111-111111111111', '33333333-3333-3333-3333-333333333333'),
  ('22222222-2222-2222-2222-222222222222', '55555555-5555-5555-5555-555555555555');
-- historical record for Aisyah (must remain unchanged by the RPC)
insert into public.attendance (user_id, department_id, date, status, updated_by) values
  ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', (timezone('Asia/Kuala_Lumpur', now()))::date - 5, 'WOO', '44444444-4444-4444-4444-444444444444');

-- =====================================================================
set local role authenticated;
-- =====================================================================

-- 1. First submission
select tests.become('44444444-4444-4444-4444-444444444444');
select tests.expect('S1 first submission returns own WIO row',
  (select count(*) = 1 and bool_and(r.status = 'WIO' and
    r.date = timezone('Asia/Kuala_Lumpur', now())::date)
   from public.submit_attendance('WIO') r));

-- Simulate an earlier submission inside this rollback-only transaction.
reset role;
update public.attendance
set submitted_at = now() - interval '1 minute',
    updated_at = now() - interval '1 minute'
where user_id = '44444444-4444-4444-4444-444444444444'
  and date = timezone('Asia/Kuala_Lumpur', now())::date;
set local role authenticated;
select tests.become('44444444-4444-4444-4444-444444444444');
select public.submit_attendance('Mix', '{WIO,AL}');
select tests.expect('S2 edit preserves submitted_at and advances updated_at',
  (select status = 'Mix' and mix_status = array['WIO','AL']::text[]
      and submitted_at = now() - interval '1 minute'
       and updated_at = now()
   from public.attendance
   where user_id = '44444444-4444-4444-4444-444444444444'
     and date = timezone('Asia/Kuala_Lumpur', now())::date));

-- 3. Exactly one record per user/date
select tests.expect('S3 exactly one attendance row for user/today',
  (select count(*) from public.attendance
    where user_id = '44444444-4444-4444-4444-444444444444'
      and date = (timezone('Asia/Kuala_Lumpur', now()))::date) = 1);

-- 4. All six valid statuses accepted (Aisyah cycles through the rest)
select tests.expect('S4a WOO accepted', (select count(*) from public.submit_attendance('WOO')) = 1);
select tests.expect('S4b WFH accepted', (select count(*) from public.submit_attendance('WFH')) = 1);
select tests.expect('S4c Mix accepted', (select count(*) from public.submit_attendance('Mix', '{WIO,AL}')) = 1);
select tests.expect('S4d On Leave accepted', (select count(*) from public.submit_attendance('On Leave', '{}', 'AL')) = 1);
select tests.expect('S4e MC accepted', (select count(*) from public.submit_attendance('MC')) = 1);

-- 5. Pending / unknown status rejected
select tests.expect_fail('S5a Pending rejected',
  'select public.submit_attendance(''Pending'')', '23514');
select tests.expect_fail('S5b unknown status rejected',
  'select public.submit_attendance(''WFA'')', '23514');

-- 6. Mix validation (valid + invalid combinations)
select tests.expect('S6a valid Mix (WFH+EL)',
  (select count(*) from public.submit_attendance('Mix', '{WFH,EL}')) = 1);
select tests.expect_fail('S6b leave-only Mix rejected',
  'select public.submit_attendance(''Mix'', ''{AL,EL}'')', '23514');
select tests.expect_fail('S6c duplicate Mix rejected',
  'select public.submit_attendance(''Mix'', ''{WIO,WIO}'')', '23514');
select tests.expect_fail('S6d MC inside Mix rejected',
  'select public.submit_attendance(''Mix'', ''{MC,WIO}'')', '23514');

-- 7. Leave-type validation
select tests.expect_fail('S7a On Leave without code rejected',
  'select public.submit_attendance(''On Leave'')', '23514');
select tests.expect(
  'S7b leave_type on non-leave status automatically cleared',
  (
    select r.status = 'WIO'
       and r.leave_type is null
    from public.submit_attendance(
      'WIO',
      '{}'::text[],
      'AL'
    ) r
  )
);

-- 8. Field clearing on transitions
select public.submit_attendance('Mix', '{WIO,AL}');
select public.submit_attendance('WIO');
select tests.expect('S8a Mix -> WIO clears mix_status',
  (select mix_status = '{}' from public.attendance
    where user_id = '44444444-4444-4444-4444-444444444444'
      and date = (timezone('Asia/Kuala_Lumpur', now()))::date));
select public.submit_attendance('On Leave', '{}', 'HL');
select public.submit_attendance('MC');
select tests.expect('S8b On Leave -> MC clears leave_type',
  (select leave_type is null from public.attendance
    where user_id = '44444444-4444-4444-4444-444444444444'
      and date = (timezone('Asia/Kuala_Lumpur', now()))::date));

-- 9. Unactivated / deactivated / inactive-department rejection
select tests.become('15151515-1515-1515-1515-151515151515');
select tests.expect_fail('S9a unactivated Intan rejected',
  'select public.submit_attendance(''WIO'')', '42501');
select tests.become('16161616-1616-1616-1616-161616161616');
select tests.expect_fail('S9b deactivated Farah rejected',
  'select public.submit_attendance(''WIO'')', '42501');
select tests.become('13131313-1313-1313-1313-131313131313');
select tests.expect_fail('S9c inactive-department Gopal rejected',
  'select public.submit_attendance(''WIO'')', '42501');

-- 10. Admin submitting their OWN attendance
select tests.become('33333333-3333-3333-3333-333333333333');
select public.submit_attendance('WIO');
select tests.expect('S10 eligible admin submits own attendance',
  (select count(*) from public.attendance
   where user_id = '33333333-3333-3333-3333-333333333333'
     and date = timezone('Asia/Kuala_Lumpur', now())::date
     and status = 'WIO') = 1);

-- 11. Verify actual stored rows without RLS hiding unintended writes.
reset role;
select tests.expect('S11a admin write did not touch Aisyah own row',
  (select count(*) from public.attendance
   where user_id = '44444444-4444-4444-4444-444444444444'
     and date = timezone('Asia/Kuala_Lumpur', now())::date
     and status = 'MC') = 1);
-- Scope the owner check to any row linked to these fixture actors/departments.
with fixture_today as (
  select a.* from public.attendance a
  where a.date = timezone('Asia/Kuala_Lumpur', now())::date
    and (
      a.department_id in ('11111111-1111-1111-1111-111111111111',
                          '22222222-2222-2222-2222-222222222222',
                          '99999999-9999-9999-9999-999999999999')
      or exists (
        select 1 from public.profiles p
        where p.department_id in ('11111111-1111-1111-1111-111111111111',
                                  '22222222-2222-2222-2222-222222222222',
                                  '99999999-9999-9999-9999-999999999999')
          and p.user_id in (a.user_id, a.updated_by)
      )
    )
)
select tests.expect('S11b only two eligible fixture callers have submitted today',
  (select count(*) from fixture_today) = 2
  and not exists (
    select 1 from fixture_today a
    where a.department_id <> '11111111-1111-1111-1111-111111111111'
       or a.user_id not in ('33333333-3333-3333-3333-333333333333',
                            '44444444-4444-4444-4444-444444444444')
       or a.updated_by is distinct from a.user_id));

-- 12. Historical record unchanged, checked as its owner.
set local role authenticated;
select tests.become('44444444-4444-4444-4444-444444444444');
select tests.expect('S12 five-days-ago WOO record untouched',
  (select status = 'WOO' and submitted_at = updated_at
   from public.attendance
   where user_id = '44444444-4444-4444-4444-444444444444'
     and date = timezone('Asia/Kuala_Lumpur', now())::date - 5));

-- 13. Configure a guaranteed non-working day using privileged fixture setup.
reset role;
update public.settings
set working_days = array[(extract(isodow from timezone('Asia/Kuala_Lumpur', now()))::integer % 7 + 1)::smallint]
where department_id = '11111111-1111-1111-1111-111111111111';
set local role authenticated;
select tests.become('44444444-4444-4444-4444-444444444444');
select tests.expect('S13 submission allowed on non-working day',
  (select count(*) = 1 and bool_and(status = 'WFH')
   from public.submit_attendance('WFH')));

-- 14. Direct table mutations denied for authenticated
select tests.become('44444444-4444-4444-4444-444444444444');
select tests.expect_fail('S14a direct INSERT denied',
  'insert into public.attendance (user_id, department_id, date, status, updated_by) values (''44444444-4444-4444-4444-444444444444'', ''11111111-1111-1111-1111-111111111111'', (timezone(''Asia/Kuala_Lumpur'', now()))::date, ''WIO'', ''44444444-4444-4444-4444-444444444444'')',
  '42501');
select tests.expect_fail('S14b direct UPDATE denied',
  'update public.attendance set status = ''MC'' where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');
select tests.expect_fail('S14c direct DELETE denied',
  'delete from public.attendance where user_id = ''44444444-4444-4444-4444-444444444444''',
  '42501');

-- 15. Exactly the expected dates and statuses for Aisyah.
select tests.expect('S15 server MYT date and historical record preserved',
  (select count(*) = 2
     and count(*) filter (where date = timezone('Asia/Kuala_Lumpur', now())::date and status = 'WFH') = 1
     and count(*) filter (where date = timezone('Asia/Kuala_Lumpur', now())::date - 5 and status = 'WOO') = 1
   from public.attendance
   where user_id = '44444444-4444-4444-4444-444444444444'));

-- 16. Anonymous rejection
reset role;
set local role anon;
select set_config('request.jwt.claims', '{}', true);
select tests.expect_fail('S16 anon EXECUTE denied',
  'select public.submit_attendance(''WIO'')', '42501');

reset role;

-- Explicit success marker
select 'SUITE PASSED: phase1f1_submit_attendance — all assertions completed' as result;
rollback;
