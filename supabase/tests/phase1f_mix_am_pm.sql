begin;
create schema tests;
create function tests.ok(label text, passed boolean) returns void language plpgsql as $$
begin
  if passed is not true then raise exception 'Mix assertion failed: %', label; end if;
end;
$$;
create function tests.reject(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate = expected then return; end if;
    raise exception 'Mix assertion failed: %, SQLSTATE %', label, sqlstate;
  end;
  raise exception 'Mix assertion failed: % unexpectedly succeeded', label;
end;
$$;
create function tests.become(id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id)::text, true);
$$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;

insert into public.departments(department_id,name,code,is_active) values
 ('a2300000-0000-4000-8000-000000000021','Fictional Mix Fixture','MIXAMPM23',true),
 ('a2300000-0000-4000-8000-000000000022','Fictional Other Mix Fixture','MIXOTHER23',true);
insert into auth.users(id) values ('a2300000-0000-4000-8000-000000000031'),
 ('a2300000-0000-4000-8000-000000000032'), ('a2300000-0000-4000-8000-000000000033'),
 ('a2300000-0000-4000-8000-000000000034');
insert into public.profiles(user_id,department_id,name,role,is_active,activated_at) values
 ('a2300000-0000-4000-8000-000000000031','a2300000-0000-4000-8000-000000000021','Fictional AM PM','employee',true,now()),
 ('a2300000-0000-4000-8000-000000000032','a2300000-0000-4000-8000-000000000021','Fictional Legacy','employee',true,now()),
 ('a2300000-0000-4000-8000-000000000033','a2300000-0000-4000-8000-000000000021','Fictional Masked','admin',true,now()),
 ('a2300000-0000-4000-8000-000000000034','a2300000-0000-4000-8000-000000000022','Fictional Foreign','employee',true,now());

-- Legacy rows, including a two-value one, deliberately have no AM/PM marker.
insert into public.attendance(user_id,department_id,date,status,mix_status,updated_by,submitted_at) values
 ('a2300000-0000-4000-8000-000000000031','a2300000-0000-4000-8000-000000000021',hadir_internal.my_today()-1,
   'Mix','{EL,WOO,WFH}','a2300000-0000-4000-8000-000000000031',now()-interval '1 day'),
 ('a2300000-0000-4000-8000-000000000031','a2300000-0000-4000-8000-000000000021',hadir_internal.my_today(),
   'Mix','{WOO,WIO}','a2300000-0000-4000-8000-000000000031',now()-interval '1 hour'),
 ('a2300000-0000-4000-8000-000000000032','a2300000-0000-4000-8000-000000000021',hadir_internal.my_today(),
   'Mix','{HL,WFH}','a2300000-0000-4000-8000-000000000032',now()),
 ('a2300000-0000-4000-8000-000000000033','a2300000-0000-4000-8000-000000000021',hadir_internal.my_today(),
   'MC','{}','a2300000-0000-4000-8000-000000000033',now()),
 ('a2300000-0000-4000-8000-000000000034','a2300000-0000-4000-8000-000000000022',hadir_internal.my_today(),
   'Mix','{WIO,WFH}','a2300000-0000-4000-8000-000000000034',now());
select set_config('tests.today', hadir_internal.my_today()::text, true) is not null;

set local role authenticated;
select tests.become('a2300000-0000-4000-8000-000000000031');
select tests.ok('M1 own historical 3-value Mix unchanged', (
  select not mix_is_am_pm and mix_status = array['EL','WOO','WFH']
  from public.personal_attendance(current_setting('tests.today')::date-1,current_setting('tests.today')::date-1)));
select tests.ok('M2 same-day legacy pair is not marked AM/PM', (
  select not mix_is_am_pm and mix_status = array['WOO','WIO']
  from public.personal_attendance(current_setting('tests.today')::date,current_setting('tests.today')::date)));
select tests.ok('M3 forward array and original timestamp on explicit same-day edit', (
  select mix_status = array['WIO','WFH'] and submitted_at = now()-interval '1 hour'
     and date = current_setting('tests.today')::date and leave_type is null
  from public.submit_attendance('Mix',array['WIO','WFH'],'unused')));
select tests.ok('M4 forward personal round-trip', (
  select mix_is_am_pm and mix_status = array['WIO','WFH']
  from public.personal_attendance(current_setting('tests.today')::date,current_setting('tests.today')::date)));
select tests.ok('M5 shared forward order', (
  select mix_periods = array['WIO','WFH'] and work_modes = array['WIO','WFH']
  from public.department_attendance() where user_id='a2300000-0000-4000-8000-000000000031'));
select tests.ok('M6 reverse submission preserves time and order', (
  select mix_status = array['WFH','WIO'] and submitted_at = now()-interval '1 hour'
  from public.submit_attendance('Mix',array['WFH','WIO'])));
select tests.ok('M7 reverse personal round-trip', (
  select mix_is_am_pm and mix_status = array['WFH','WIO']
  from public.personal_attendance(current_setting('tests.today')::date,current_setting('tests.today')::date)));
select tests.ok('M8 reverse shared round-trip', (
  select mix_periods = array['WFH','WIO'] and work_modes = array['WFH','WIO']
  from public.department_attendance() where user_id='a2300000-0000-4000-8000-000000000031'));
select tests.ok('M9 AL first preserved on write', (
  select mix_status = array['AL','WIO'] from public.submit_attendance('Mix',array['AL','WIO'])));
select tests.ok('M10 owner retains AM leave code', (
  select mix_status = array['AL','WIO'] from public.personal_attendance(current_setting('tests.today')::date,current_setting('tests.today')::date)));
select tests.ok('M11 shared AM leave masked in place', (
  select mix_periods = array['On Leave','WIO'] and work_modes = array['WIO'] and masked_leave_components=1
  from public.department_attendance() where user_id='a2300000-0000-4000-8000-000000000031'));
select tests.ok('M12 AL second preserved on write', (
  select mix_status = array['WIO','AL'] from public.submit_attendance('Mix',array['WIO','AL'])));
select tests.ok('M13 owner retains PM leave code', (
  select mix_status = array['WIO','AL'] from public.personal_attendance(current_setting('tests.today')::date,current_setting('tests.today')::date)));
select tests.ok('M14 shared PM leave masked with exact safe keys', (
  select mix_periods = array['WIO','On Leave'] and work_modes = array['WIO'] and masked_leave_components=1
    and not (to_jsonb(r) ?| array['mix_status','leave_type','submitted_at','updated_at','provider_email'])
  from public.department_attendance() r where user_id='a2300000-0000-4000-8000-000000000031'));
select tests.ok('M15 two-value legacy shared row has no periods', (
  select status='Mix' and work_modes=array['WFH'] and masked_leave_components=1 and mix_periods is null
  from public.department_attendance() where user_id='a2300000-0000-4000-8000-000000000032'));
select tests.ok('M16 MC stays masked with no periods', (
  select status='On Leave' and mix_periods is null
  from public.department_attendance() where user_id='a2300000-0000-4000-8000-000000000033'));
select tests.ok('M17 shared roster is department scoped', not exists (
  select 1 from public.department_attendance() where user_id='a2300000-0000-4000-8000-000000000034'));
select tests.ok('M18 Mix counts as one response per employee', (
  select total=3 and responded=3 and pending=0 from public.department_attendance_summary()));
select tests.ok('M19 daily history counts Mix as records', (
  select records=3 and mix=2 and on_leave=1
  from public.department_attendance_history(current_setting('tests.today')::date,current_setting('tests.today')::date,'daily')));
select tests.reject('M20 one value', $$select public.submit_attendance('Mix',array['WIO'])$$,'23514');
select tests.reject('M21 three values', $$select public.submit_attendance('Mix',array['WIO','AL','WFH'])$$,'23514');
select tests.reject('M22 duplicates', $$select public.submit_attendance('Mix',array['WIO','WIO'])$$,'23514');
select tests.reject('M23 leave only', $$select public.submit_attendance('Mix',array['AL','EL'])$$,'23514');
select tests.reject('M24 MC inside Mix', $$select public.submit_attendance('Mix',array['MC','WIO'])$$,'23514');
select tests.reject('M25 invalid array indices', $$select public.submit_attendance('Mix','[0:1]={WIO,WFH}'::text[])$$,'23514');
select tests.ok('M26 EL and HL are allowed with work',
 (select mix_status = array['EL','WOO'] from public.submit_attendance('Mix',array['EL','WOO'])));
select tests.ok('M27 HL masks as leave',
 (select mix_status = array['HL','WFH'] from public.submit_attendance('Mix',array['HL','WFH'])));
select tests.ok('M28 shared masking also covers HL and WFH order', (
  select mix_periods=array['On Leave','WFH'] from public.department_attendance()
  where user_id='a2300000-0000-4000-8000-000000000031'));
select tests.ok('M29 Mix to WIO clears obsolete fields and preserves first timestamp', (
  select status='WIO' and mix_status='{}'::text[] and leave_type is null and submitted_at=now()-interval '1 hour'
  from public.submit_attendance('WIO',array['WOO','AL'],'stale')));
select tests.ok('M30 own AM/PM marker clears', (
  select not mix_is_am_pm and mix_status='{}'::text[] from public.personal_attendance(current_setting('tests.today')::date,current_setting('tests.today')::date)));
select tests.ok('M31 shared periods clear', (
  select mix_periods is null from public.department_attendance()
  where user_id='a2300000-0000-4000-8000-000000000031'));
reset role;
select tests.ok('M32 stored caller and department are authoritative', (
  select updated_by=user_id and department_id='a2300000-0000-4000-8000-000000000021'
  from public.attendance where user_id='a2300000-0000-4000-8000-000000000031' and date=hadir_internal.my_today()));
update public.profiles set is_active=false,deactivated_at=now() where user_id='a2300000-0000-4000-8000-000000000031';
set local role authenticated;
select tests.become('a2300000-0000-4000-8000-000000000031');
select tests.reject('M33 inactive cannot submit ordered Mix', $$select public.submit_attendance('Mix',array['WIO','WFH'])$$,'42501');
select tests.ok('M34 inactive loses personal and shared reads',
  not exists(select 1 from public.department_attendance()) and not exists(
  select 1 from public.personal_attendance(current_setting('tests.today')::date,current_setting('tests.today')::date)));
reset role;

rollback;
select 'SUITE PASSED: phase1f_mix_am_pm (34 assertions)' as result;
