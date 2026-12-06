-- Run as owner on a scratch database or approved disposable project.
begin;
create schema tests;
create function tests.ok(p_label text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'Batch A assertion failed: %', p_label; end if;
end;
$$;
create function tests.denied(p_label text, p_sql text, p_state text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then return; end if;
    raise exception 'Batch A assertion failed: %, expected %, received %', p_label, p_state, sqlstate;
  end;
  raise exception 'Batch A assertion failed: % unexpectedly succeeded', p_label;
end;
$$;
create function tests.as_user(p_id uuid, p_session uuid default null) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'session_id', p_session)::text, true);
$$;
grant usage on schema tests to anon, authenticated, service_role;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into public.departments (department_id, name, code, is_active) values
 ('ba000000-0000-4000-8000-000000000001','Fictional Batch A','BATCHA',true),
 ('ba000000-0000-4000-8000-000000000002','Fictional Other Department','BATCHB',true);
insert into auth.users (id,email,email_confirmed_at) values
 ('ba000000-0000-4000-8000-000000000011','batch-admin@internal.hadir.example',now()),
 ('ba000000-0000-4000-8000-000000000012','batch-employee@internal.hadir.example',now()),
 ('ba000000-0000-4000-8000-000000000013','batch-other@internal.hadir.example',now());
insert into public.profiles (user_id,department_id,name,role,provider_email,activated_at) values
 ('ba000000-0000-4000-8000-000000000011','ba000000-0000-4000-8000-000000000001','Fictional Admin','admin','batch-admin@internal.hadir.example',now()),
 ('ba000000-0000-4000-8000-000000000012','ba000000-0000-4000-8000-000000000001','Fictional Employee','employee','batch-employee@internal.hadir.example',null),
 ('ba000000-0000-4000-8000-000000000013','ba000000-0000-4000-8000-000000000002','Fictional Other','employee','batch-other@internal.hadir.example',now());
insert into public.settings (department_id,updated_by) values
 ('ba000000-0000-4000-8000-000000000001','ba000000-0000-4000-8000-000000000011');

insert into hadir_internal.activation_redemption_budget as b (singleton,window_start,attempts)
values (true,clock_timestamp()+interval '1 minute',1)
on conflict on constraint activation_redemption_budget_pkey do update
set window_start=excluded.window_start, attempts=excluded.attempts;

set local role anon;
select tests.denied('A1 anonymous cannot claim', $$select public.claim_activation_code(repeat('a',64))$$,'42501');
reset role;
set local role authenticated;
select tests.as_user('ba000000-0000-4000-8000-000000000011');
select tests.denied('A2 administrator cannot issue raw digest directly', $$select public.issue_activation_code(
 'ba000000-0000-4000-8000-000000000011',null,'ba000000-0000-4000-8000-000000000012',repeat('a',64))$$,'42501');
reset role;
set local role service_role;
select tests.denied('A3 cross-department issuance denied', $$select public.issue_activation_code(
 'ba000000-0000-4000-8000-000000000011',null,'ba000000-0000-4000-8000-000000000013',repeat('a',64))$$,'42501');
select tests.denied('A4 employee actor denied', $$select public.issue_activation_code(
 'ba000000-0000-4000-8000-000000000013',null,'ba000000-0000-4000-8000-000000000012',repeat('a',64))$$,'42501');
select tests.ok('A5 full-day expiry returned', public.issue_activation_code(
 'ba000000-0000-4000-8000-000000000011',null,'ba000000-0000-4000-8000-000000000012',repeat('a',64)) > now()+interval '23 hours');
select public.issue_activation_code('ba000000-0000-4000-8000-000000000011',null,
 'ba000000-0000-4000-8000-000000000012',repeat('b',64));
select tests.denied('A6 historical digest cannot be reissued', $$select public.issue_activation_code(
 'ba000000-0000-4000-8000-000000000011',null,'ba000000-0000-4000-8000-000000000012',repeat('a',64))$$,'23505');
select tests.ok('A7 revoked code rejected', public.claim_activation_code(repeat('a',64)) = '{"status":"invalid"}');
select set_config('tests.activation_claim',public.claim_activation_code(repeat('b',64))::text,true) is not null;
select tests.ok('A8 first claim selects expected identity',
 current_setting('tests.activation_claim')::jsonb @> '{"status":"claimed","user_id":"ba000000-0000-4000-8000-000000000012"}');
select tests.ok('A9 second claim rejected', public.claim_activation_code(repeat('b',64)) = '{"status":"invalid"}');
reset role;
select tests.ok('A10 exact state and TTL persisted',
 (select count(*)=1 from public.activation_codes where code_hash=repeat('b',64) and used_at is null
  and revoked_at is null and claimed_at is not null and expires_at-created_at=interval '24 hours'));
select tests.ok('A11 claim alone leaves profile unactivated',
 (select activated_at is null from public.profiles where user_id='ba000000-0000-4000-8000-000000000012'));

insert into auth.sessions (id,user_id,created_at,updated_at) values
 ('ba000000-0000-4000-8000-000000000021','ba000000-0000-4000-8000-000000000012',clock_timestamp(),clock_timestamp()),
 ('ba000000-0000-4000-8000-000000000022','ba000000-0000-4000-8000-000000000013',clock_timestamp(),clock_timestamp());
set local role service_role;
select tests.ok('A12 mismatched native session denied', not public.finalize_activation_code(
 (current_setting('tests.activation_claim')::jsonb->>'activation_id')::uuid,
 (current_setting('tests.activation_claim')::jsonb->>'claim_id')::uuid,'ba000000-0000-4000-8000-000000000022'));
select tests.ok('A13 mismatched claim denied', not public.finalize_activation_code(
 (current_setting('tests.activation_claim')::jsonb->>'activation_id')::uuid,
 'ba000000-0000-4000-8000-000000000099','ba000000-0000-4000-8000-000000000021'));
select tests.ok('A14 valid claim finalized', public.finalize_activation_code(
 (current_setting('tests.activation_claim')::jsonb->>'activation_id')::uuid,
 (current_setting('tests.activation_claim')::jsonb->>'claim_id')::uuid,'ba000000-0000-4000-8000-000000000021'));
select tests.ok('A15 finalization cannot replay', not public.finalize_activation_code(
 (current_setting('tests.activation_claim')::jsonb->>'activation_id')::uuid,
 (current_setting('tests.activation_claim')::jsonb->>'claim_id')::uuid,'ba000000-0000-4000-8000-000000000021'));
select tests.ok('A16 redeemed code cannot claim again', public.claim_activation_code(repeat('b',64)) = '{"status":"invalid"}');
reset role;
select tests.ok('A17 invalid and repeated attempts charged',
 (select attempts=5 from hadir_internal.activation_redemption_budget where singleton));
select tests.ok('A18 activation timestamp and code committed together',
 (select p.activated_at=c.used_at from public.profiles p join public.activation_codes c using(user_id) where c.code_hash=repeat('b',64)));
insert into public.activation_codes (user_id,department_id,created_by,code_hash,created_at,expires_at)
values ('ba000000-0000-4000-8000-000000000012','ba000000-0000-4000-8000-000000000001',
 'ba000000-0000-4000-8000-000000000011',repeat('d',64),now()-interval '2 days',now()-interval '1 day');
set local role service_role;
select tests.ok('A19 expired outstanding code rejected', public.claim_activation_code(repeat('d',64)) = '{"status":"invalid"}');
select public.issue_activation_code('ba000000-0000-4000-8000-000000000011',null,
 'ba000000-0000-4000-8000-000000000012',repeat('e',64));
select set_config('tests.activation_claim',public.claim_activation_code(repeat('e',64))::text,true) is not null;
select public.issue_activation_code('ba000000-0000-4000-8000-000000000011',null,
 'ba000000-0000-4000-8000-000000000012',repeat('f',64));
reset role;
insert into auth.sessions (id,user_id,created_at,updated_at) values
 ('ba000000-0000-4000-8000-000000000023','ba000000-0000-4000-8000-000000000012',clock_timestamp(),clock_timestamp());
set local role service_role;
select tests.ok('A20 reissuance revokes an in-flight claim', not public.finalize_activation_code(
 (current_setting('tests.activation_claim')::jsonb->>'activation_id')::uuid,
 (current_setting('tests.activation_claim')::jsonb->>'claim_id')::uuid,'ba000000-0000-4000-8000-000000000023'));
reset role;
update hadir_internal.activation_redemption_budget set attempts=120,window_start=clock_timestamp()+interval '1 minute';
set local role service_role;
select tests.ok('A21 durable budget rejects more requests', public.claim_activation_code(repeat('c',64)) = '{"status":"rate_limited"}');
reset role;

set local role authenticated;
select tests.as_user('ba000000-0000-4000-8000-000000000011');
select tests.ok('S1 settings return persisted schedule',
 (select s.department_id='ba000000-0000-4000-8000-000000000001' and s.working_days=array[1,3,7]::smallint[]
     and s.reminder_time=time '08:10' and s.followup_time=time '09:15' and s.summary_time=time '10:25'
     and not s.reminders_enabled and s.updated_by='ba000000-0000-4000-8000-000000000011'
  from public.update_settings(array[1,3,7]::smallint[],'08:10','09:15','10:25',false) s));
select tests.denied('S2 duplicate working days rejected',
 $$select public.update_settings(array[2,2]::smallint[],'08:10','09:15','10:25',true)$$,'22023');
select tests.denied('S3 invalid time ordering rejected',
 $$select public.update_settings(array[2]::smallint[],'09:15','09:15','10:25',true)$$,'22023');
select tests.denied('S4 null enabled rejected',
 $$select public.update_settings(array[2]::smallint[],'08:15','09:15','10:25',null)$$,'22023');

select tests.as_user('ba000000-0000-4000-8000-000000000012','ba000000-0000-4000-8000-000000000021');
select tests.denied('S5 employee cannot change settings',
 $$select public.update_settings(array[2]::smallint[],'08:15','09:15','10:25',true)$$,'42501');
select tests.denied('P1 unsafe outbound host denied',
 $$select public.register_push_subscription('https://127.0.0.1/device','B'||repeat('A',86),repeat('A',22))$$,'22023');
select tests.denied('P2 malformed key denied',
 $$select public.register_push_subscription('https://fcm.googleapis.com/fcm/send/fixture1','short',repeat('A',22))$$,'22023');
select set_config('tests.subscription_id',public.register_push_subscription(
 'https://fcm.googleapis.com/fcm/send/fixture1','B'||repeat('A',86),repeat('A',22))::text,true) is not null;
select tests.ok('P3 same endpoint and keys returns the same UUID', public.register_push_subscription(
 'https://fcm.googleapis.com/fcm/send/fixture1','B'||repeat('A',86),repeat('A',22))=current_setting('tests.subscription_id')::uuid);
select tests.denied('P4a existing endpoint cannot be rebound to modified keys',
 $$select public.register_push_subscription('https://fcm.googleapis.com/fcm/send/fixture1','B'||repeat('A',86),'B'||repeat('A',21))$$,'23505');
select tests.ok('P4 distinct devices get distinct UUIDs', public.register_push_subscription(
 'https://updates.push.services.mozilla.com/wpush/v2/fixture2','B'||repeat('A',86),repeat('A',22))<>current_setting('tests.subscription_id')::uuid);
select tests.denied('P5 client cannot read subscription keys', $$select p256dh,auth from public.push_subscriptions$$,'42501');
reset role;
insert into public.notification_log (department_id,recipient_id,date,notification_type,subscription_id)
values ('ba000000-0000-4000-8000-000000000001','ba000000-0000-4000-8000-000000000012',
 current_date,'reminder',current_setting('tests.subscription_id')::uuid);
set local role authenticated;
select tests.as_user('ba000000-0000-4000-8000-000000000012','ba000000-0000-4000-8000-000000000021');
select tests.ok('P6 owner removes subscription', public.remove_push_subscription(current_setting('tests.subscription_id')::uuid));
select tests.ok('P7 repeat removal is a no-op', not public.remove_push_subscription(current_setting('tests.subscription_id')::uuid));
select tests.as_user('ba000000-0000-4000-8000-000000000013','ba000000-0000-4000-8000-000000000022');
select tests.denied('P8 cross-user endpoint conflict includes inactive rows',
 $$select public.register_push_subscription('https://fcm.googleapis.com/fcm/send/fixture1','B'||repeat('A',86),repeat('A',22))$$,'23505');
select tests.ok('P9 cannot remove another user subscription', not public.remove_push_subscription(current_setting('tests.subscription_id')::uuid));
reset role;
select tests.ok('P10 notification history survives removal', exists (
 select 1 from public.notification_log n join public.push_subscriptions ps using(subscription_id)
 where n.subscription_id=current_setting('tests.subscription_id')::uuid and not ps.is_active));

rollback;
select 'SUITE PASSED: phase1f_batch_a (37 assertions)' as result;
