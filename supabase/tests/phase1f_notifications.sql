-- Owner-run rollback suite. No egress, project calls or provider credentials.
begin;
create schema tests;
create function tests.ok(label text, ok boolean) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'Notification assertion failed: %', label; end if;
end;
$$;
grant usage on schema tests to service_role;
grant execute on function tests.ok(text, boolean) to service_role;

insert into public.departments (department_id,name,code,is_active) values
 ('bc000000-0000-4000-8000-000000000001','Fictional Push','BCPUSH',true);
insert into auth.users (id) values
 ('bc000000-0000-4000-8000-000000000011'),('bc000000-0000-4000-8000-000000000012'),
 ('bc000000-0000-4000-8000-000000000013'),('bc000000-0000-4000-8000-000000000014');
insert into public.profiles (user_id,department_id,name,role,activated_at)
select u.id,'bc000000-0000-4000-8000-000000000001','Fictional Push Member',
       case when u.id='bc000000-0000-4000-8000-000000000011' then 'admin' else 'employee' end,
       case when u.id <> 'bc000000-0000-4000-8000-000000000014' then timestamptz '2020-01-01Z' end
from auth.users u where u.id in ('bc000000-0000-4000-8000-000000000011','bc000000-0000-4000-8000-000000000012',
 'bc000000-0000-4000-8000-000000000013','bc000000-0000-4000-8000-000000000014');
insert into public.settings(department_id,updated_by) values
 ('bc000000-0000-4000-8000-000000000001','bc000000-0000-4000-8000-000000000011');
insert into public.push_subscriptions (subscription_id,user_id,endpoint,p256dh,auth,is_active) values
 ('bc000000-0000-4000-8000-000000000021','bc000000-0000-4000-8000-000000000011','https://fcm.googleapis.com/fcm/send/fixture-admin','fixture','fixture',true),
 ('bc000000-0000-4000-8000-000000000022','bc000000-0000-4000-8000-000000000012','https://fcm.googleapis.com/fcm/send/fixture-employee','fixture','fixture',true),
 ('bc000000-0000-4000-8000-000000000023','bc000000-0000-4000-8000-000000000012','https://fcm.googleapis.com/fcm/send/fixture-employee-2','fixture','fixture',true),
 ('bc000000-0000-4000-8000-000000000024','bc000000-0000-4000-8000-000000000013','https://fcm.googleapis.com/fcm/send/fixture-disabled','fixture','fixture',false),
 ('bc000000-0000-4000-8000-000000000025','bc000000-0000-4000-8000-000000000014','https://fcm.googleapis.com/fcm/send/fixture-unactivated','fixture','fixture',true);
insert into public.attendance (department_id,user_id,date,status,updated_by) values
 ('bc000000-0000-4000-8000-000000000001','bc000000-0000-4000-8000-000000000011','2030-01-07','WIO','bc000000-0000-4000-8000-000000000011');

select tests.ok('N1 anon cannot claim', not has_function_privilege('anon','public.claim_notification_deliveries(integer)','execute'));
select tests.ok('N2 authenticated cannot read delivery secrets', not has_function_privilege('authenticated','public.prepare_notification_delivery(uuid,uuid)','execute'));
select tests.ok('N3 authenticated cannot complete jobs', not has_function_privilege('authenticated','public.finish_notification_delivery(uuid,uuid,text,integer)','execute'));
select tests.ok('N4 weekend skipped', hadir_internal.enqueue_due_notifications('2030-01-06 00:00Z')=0);
select tests.ok('N5 before 08:00 MYT skipped', hadir_internal.enqueue_due_notifications('2030-01-06 23:59Z')=0);
select tests.ok('N6 Monday 08:00 MYT queues three eligible devices', hadir_internal.enqueue_due_notifications('2030-01-07 00:00Z')=3);
select tests.ok('N7 repeat and second tick deduplicate', hadir_internal.enqueue_due_notifications('2030-01-07 00:01Z')=0);
select tests.ok('N8 pending employee devices only at 09:30 MYT', hadir_internal.enqueue_due_notifications('2030-01-07 01:30Z')=2);
select tests.ok('N9 admin summary only at 10:00 MYT', hadir_internal.enqueue_due_notifications('2030-01-07 02:00Z')=1);
select tests.ok('N10 outside the enqueue window skipped', hadir_internal.enqueue_due_notifications('2030-01-08 00:15Z')=0);
select tests.ok('N11 migrated date and types exact', (
 select count(*)=6 and count(*) filter(where notification_type='reminder')=3
 and count(*) filter(where notification_type='followup' and recipient_id='bc000000-0000-4000-8000-000000000012')=2
 and count(*) filter(where notification_type='summary' and recipient_id='bc000000-0000-4000-8000-000000000011')=1
 from public.notification_log where date='2030-01-07' and department_id='bc000000-0000-4000-8000-000000000001'));
update public.settings set reminders_enabled=false where department_id='bc000000-0000-4000-8000-000000000001';
select tests.ok('N12 disabled settings skip enqueue', hadir_internal.enqueue_due_notifications('2030-01-08 00:00Z')=0);
update public.settings set reminders_enabled=true where department_id='bc000000-0000-4000-8000-000000000001';
update public.departments set is_active=false where department_id='bc000000-0000-4000-8000-000000000001';
select tests.ok('N13 inactive department skipped', hadir_internal.enqueue_due_notifications('2030-01-08 00:00Z')=0);
update public.departments set is_active=true where department_id='bc000000-0000-4000-8000-000000000001';

update public.notification_log set delivery_state='sending', worker_claim_id='bc000000-0000-4000-8000-000000000031', lease_until='2030-01-07 02:10Z'
where date='2030-01-07' and notification_type='summary' and department_id='bc000000-0000-4000-8000-000000000001';
select tests.ok('N14 summary exposes aggregate only',
 (select hadir_internal.notification_delivery_details(notification_id,worker_claim_id,'2030-01-07 02:01Z')->'summary'
   = '{"total":3,"responded":1}'::jsonb
  from public.notification_log where worker_claim_id='bc000000-0000-4000-8000-000000000031'));
select tests.ok('N15 lease expiry prevents preparation',
 (select hadir_internal.notification_delivery_details(notification_id,worker_claim_id,'2030-01-07 02:10Z') is null
   from public.notification_log where worker_claim_id='bc000000-0000-4000-8000-000000000031'));
update public.notification_log set delivery_state='sending', worker_claim_id='bc000000-0000-4000-8000-000000000032', lease_until='2030-01-07 01:33Z'
where date='2030-01-07' and notification_type='followup' and subscription_id='bc000000-0000-4000-8000-000000000022';
select tests.ok('N16 pending follow-up valid before response',
 (select hadir_internal.notification_delivery_details(notification_id,worker_claim_id,'2030-01-07 01:31Z') is not null
   from public.notification_log where worker_claim_id='bc000000-0000-4000-8000-000000000032'));
insert into public.attendance (department_id,user_id,date,status,updated_by) values
 ('bc000000-0000-4000-8000-000000000001','bc000000-0000-4000-8000-000000000012','2030-01-07','WFH','bc000000-0000-4000-8000-000000000012');
select tests.ok('N17 fresh response suppresses follow-up delivery',
 (select hadir_internal.notification_delivery_details(notification_id,worker_claim_id,'2030-01-07 01:31Z') is null
   from public.notification_log where worker_claim_id='bc000000-0000-4000-8000-000000000032'));
update public.push_subscriptions set is_active=false where subscription_id='bc000000-0000-4000-8000-000000000021';
select tests.ok('N18 disabled device suppressed just before send',
 (select hadir_internal.notification_delivery_details(notification_id,worker_claim_id,'2030-01-07 02:01Z') is null
   from public.notification_log where worker_claim_id='bc000000-0000-4000-8000-000000000031'));

-- Queue mechanics use today's date and deliberately disable automatic enqueue.
update public.settings set reminders_enabled=false where department_id='bc000000-0000-4000-8000-000000000001';
delete from public.notification_log where department_id='bc000000-0000-4000-8000-000000000001';
insert into public.notification_log (notification_id,department_id,recipient_id,date,notification_type,subscription_id)
values ('bc000000-0000-4000-8000-000000000041','bc000000-0000-4000-8000-000000000001','bc000000-0000-4000-8000-000000000012',
 (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date,'reminder','bc000000-0000-4000-8000-000000000022');
set local role service_role;
select set_config('tests.claim',claim_id::text,true) is not null
from public.claim_notification_deliveries(1) where notification_id='bc000000-0000-4000-8000-000000000041';
select tests.ok('N19 competing worker cannot reacquire sending job',
 not exists(select 1 from public.claim_notification_deliveries(1) where notification_id='bc000000-0000-4000-8000-000000000041'));
select tests.ok('N20 stale claim cannot complete',not public.finish_notification_delivery(
 'bc000000-0000-4000-8000-000000000041','bc000000-0000-4000-8000-000000000099','sent'));
select tests.ok('N21 transient result finishes claim',public.finish_notification_delivery(
 'bc000000-0000-4000-8000-000000000041',current_setting('tests.claim')::uuid,'retry',240));
reset role;
select tests.ok('N22 provider delay respected and claim cleared', (
 select attempts=1 and delivery_state='queued' and worker_claim_id is null and lease_until is null
  and next_attempt_at-updated_at=interval '4 minutes' from public.notification_log
  where notification_id='bc000000-0000-4000-8000-000000000041'));
set local role service_role;
select tests.ok('N23 no retry before due time',
 not exists(select 1 from public.claim_notification_deliveries(1) where notification_id='bc000000-0000-4000-8000-000000000041'));
reset role;
update public.notification_log set attempts=2,next_attempt_at=now()-interval '1 second'
where notification_id='bc000000-0000-4000-8000-000000000041';
set local role service_role;
select tests.ok('N24 third retry is terminal', (select public.finish_notification_delivery(notification_id,claim_id,'retry')
 from public.claim_notification_deliveries(1) where notification_id='bc000000-0000-4000-8000-000000000041'));
reset role;
select tests.ok('N25 terminal row records three attempts', (select attempts=3 and delivery_state='failed'
 from public.notification_log where notification_id='bc000000-0000-4000-8000-000000000041'));
update public.notification_log set attempts=0,delivery_state='queued',next_attempt_at=now()-interval '1 second'
where notification_id='bc000000-0000-4000-8000-000000000041';
set local role service_role;
select tests.ok('N26 gone response completes with disable action', (select public.finish_notification_delivery(notification_id,claim_id,'gone')
 from public.claim_notification_deliveries(1) where notification_id='bc000000-0000-4000-8000-000000000041'));
reset role;
select tests.ok('N27 gone disables only its own device', (select not is_active from public.push_subscriptions
 where subscription_id='bc000000-0000-4000-8000-000000000022') and (select is_active from public.push_subscriptions
 where subscription_id='bc000000-0000-4000-8000-000000000023'));
update public.notification_log set delivery_state='sending', worker_claim_id='bc000000-0000-4000-8000-000000000033',
 lease_until=now()-interval '1 second' where notification_id='bc000000-0000-4000-8000-000000000041';
set local role service_role;
select tests.ok('N28 ambiguous expired lease never reclaims the job',
 not exists(select 1 from public.claim_notification_deliveries(1) where notification_id='bc000000-0000-4000-8000-000000000041'));
reset role;
select tests.ok('N29 ambiguous job is failed with no lease', (select delivery_state='failed' and worker_claim_id is null
 from public.notification_log where notification_id='bc000000-0000-4000-8000-000000000041'));

rollback;
select 'SUITE PASSED: phase1f_notifications (29 assertions)' as result;
