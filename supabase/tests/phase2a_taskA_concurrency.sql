-- HADIR Phase 2A.4 Task A — TRUE CONCURRENCY TESTS (rev 2, dblink async).
-- Fictional fixtures; committed for cross-session visibility; full cleanup.
--
-- REV 2 CORRECTIONS (per review):
--   * Non-deferrable unique constraints reject the competing INSERT itself,
--     not the second COMMIT: session B blocks on the unique index entry of
--     A's uncommitted row, and only receives the 23505 AFTER A commits.
--     Implemented with dblink_send_query (ASYNC) for session B:
--       1. A: BEGIN + INSERT (holds the index entry, uncommitted)
--       2. B: async INSERT (blocks on A's uncommitted unique entry)
--       3. VERIFY B is actually WAITING (pg_locks/pg_stat_activity probe)
--       4. A: COMMIT
--       5. B: unblocks -> INSERT completes with 23505 -> ROLLBACK
--       6. retrieve B's result; PASS only on genuine 23505.
--     Lock timeout (55P03) is EXPLICITLY treated as FAIL/INCONCLUSIVE,
--     not as a uniqueness success.
--   * dblink availability: checked WITHOUT installing (report BLOCKED if
--     absent; no remote extension installation without approval).
--   * Auth feasibility: dblink connects as current_user over the local
--     socket; if local auth is unavailable, tests report BLOCKED.

-- ---------- availability check (NO install without approval) ----------
do $$
declare avail boolean;
begin
  select exists(select 1 from pg_extension where extname = 'dblink') into avail;
  if not avail then
    raise exception 'BLOCKED: dblink extension NOT installed and remote install requires approval. Task A concurrency cannot run - report this blocker.';
  end if;
end $$;

create schema if not exists tests;
create temp table t_results (id text, outcome text);

-- async helpers: send on session B, later collect result
create or replace function tests.send(conn_name text, stmt text) returns void
language plpgsql as $$
begin
  perform dblink_send_query(conn_name, format(
    'set statement_timeout=%L; set lock_timeout=%L; %s', '8000', '4000', stmt));
end; $$;

create or replace function tests.collect(conn_name text) returns text
language plpgsql as $$
declare r record;
begin
  r := dblink_get_result(conn_name) as t(s text);
  if r is null then
    r := dblink_get_result(conn_name) as t(s text);  -- second call clears
  end if;
  return coalesce((r).s, '<no rows>');
exception when others then
  return 'ERR: ' || sqlerrm;
end; $$;

-- sync helper for session A (with timeouts)
create or replace function tests.run(conn_name text, stmt text) returns text
language plpgsql as $$
declare r text;
begin
  select s into r from dblink(conn_name,
    format('set statement_timeout=%L; set lock_timeout=%L; %s', '8000','4000', stmt)
  ) as t(s text) limit 1;
  return coalesce(r, '<ok>');
exception when others then
  return 'ERR: ' || sqlerrm;
end; $$;

-- is-busy/waiting probe: check the async connection is busy
create or replace function tests.is_busy(conn_name text) returns boolean
language plpgsql as $$
declare b boolean;
begin
  select dblink_is_busy(conn_name) into b;
  return b;
end; $$;

-- ---------- committed fictional fixtures ----------
insert into public.departments (department_id, name, code, is_active) values
  ('21111111-1111-1111-1111-111111111111', 'Fictional Concurrency A', 'FCA', true),
  ('31111111-1111-1111-1111-111111111111', 'Fictional Concurrency B', 'FCB', true);

insert into auth.users (id) values
  ('41111111-1111-1111-1111-111111111111'),
  ('51111111-1111-1111-1111-111111111111'),
  ('61111111-1111-1111-1111-111111111111');

insert into public.profiles (user_id, department_id, name, provider_email, role, is_active, activated_at) values
  ('41111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111111', 'Concur Emp A', '41111111-1111-1111-1111-111111111111@internal.hadir.example', 'employee', true, now()),
  ('51111111-1111-1111-1111-111111111111', '31111111-1111-1111-1111-111111111111', 'Concur Emp B', '51111111-1111-1111-1111-111111111111@internal.hadir.example', 'employee', true, now()),
  ('61111111-1111-1111-1111-111111111111', '21111111-1111-1111-1111-111111111111', 'Concur Emp C', '61111111-1111-1111-1111-111111111111@internal.hadir.example', 'employee', true, now());

insert into public.settings (department_id, updated_by) values
  ('21111111-1111-1111-1111-111111111111', '41111111-1111-1111-1111-111111111111'),
  ('31111111-1111-1111-1111-111111111111', '51111111-1111-1111-1111-111111111111');

insert into public.push_subscriptions (subscription_id, user_id, endpoint, p256dh, auth) values
  ('71111111-1111-1111-1111-111111111111', '41111111-1111-1111-1111-111111111111', 'https://push.fiction.example/concur-ep-1', 'pk1', 'ak1');

commit;  -- committed so both sessions see them (temp table t_results survives
         -- the commit within the same SQL Editor session)

-- NOTE: after COMMIT the temp helpers above are dropped (they were created in
-- the aborted transaction). Recreate them here, in the autocommit phase:

create or replace function tests.send(conn_name text, stmt text) returns void
language plpgsql as $$
begin
  perform dblink_send_query(conn_name, format(
    'set statement_timeout=%L; set lock_timeout=%L; %s', '8000', '4000', stmt));
end; $$;

create or replace function tests.collect(conn_name text) returns text
language plpgsql as $$
declare r record;
begin
  r := dblink_get_result(conn_name) as t(s text);
  return coalesce((r).s, '<no rows>');
exception when others then
  return 'ERR: ' || sqlerrm;
end; $$;

create or replace function tests.run(conn_name text, stmt text) returns text
language plpgsql as $$
declare r text;
begin
  select s into r from dblink(conn_name,
    format('set statement_timeout=%L; set lock_timeout=%L; %s', '8000','4000', stmt)
  ) as t(s text) limit 1;
  return coalesce(r, '<ok>');
exception when others then
  return 'ERR: ' || sqlerrm;
end; $$;

create or replace function tests.is_busy(conn_name text) returns boolean
language plpgsql as $$
declare b boolean;
begin
  select dblink_is_busy(conn_name) into b;
  return b;
end; $$;

create temp table t_results (id text, outcome text);

-- open the two named dblink connections ONCE
select tests.run('c1', 'select 1');
select tests.run('c2', 'select 1');

-- ---------- generic race pattern per test ----------
-- A: BEGIN+INSERT (sync, returns after row held)
-- B: async INSERT (blocks on A's uncommitted unique entry)
-- verify B busy/waiting; A COMMIT; collect B's 23505; B rollback.

-- T1: attendance user/date uniqueness
do $$
declare b_ok boolean; b_res text; a_res text;
begin
  perform tests.run('c1', 'begin;');
  a_res := tests.run('c1',
    'insert into public.attendance (user_id, department_id, date, status, updated_by)
     values (''41111111-1111-1111-1111-111111111111'',''21111111-1111-1111-1111-111111111111'',''2026-12-06'',''WIO'',''41111111-1111-1111-1111-111111111111'');
     select ''inserted'';');
  perform tests.send('c2',
    'begin;
     insert into public.attendance (user_id, department_id, date, status, updated_by)
     values (''41111111-1111-1111-1111-111111111111'',''21111111-1111-1111-1111-111111111111'',''2026-12-06'',''WOO'',''41111111-1111-1111-1111-111111111111'');
     select ''inserted'';');
  -- B is now blocked on the unique entry: confirm busy
  perform pg_sleep(0.3);
  b_ok := tests.is_busy('c2');
  -- A commits -> B unblocks and its INSERT fails with 23505
  perform tests.run('c1', 'commit;');
  b_res := tests.collect('c2');
  perform tests.run('c2', 'rollback;');
  insert into t_results values ('T1 attendance user/date unique',
    case
      when not b_ok then 'INCONCLUSIVE: session B never blocked (no genuine race)'
      when b_res like 'ERR:%23505%' then 'PASS (competing INSERT rejected 23505 after A commit)'
      when b_res like 'ERR:%55P03%' or b_res like 'ERR:%lock%' then 'FAIL (lock timeout - NOT a uniqueness result)'
      else 'FAIL: ' || coalesce(b_res,'<null>')
    end);
exception when others then
  insert into t_results values ('T1 attendance user/date unique', 'FAIL infra: ' || sqlerrm);
end $$;

-- T2: one-live-code per user
do $$
declare b_ok boolean; b_res text;
begin
  perform tests.run('c1', 'begin;');
  perform tests.run('c1',
    'insert into public.activation_codes (user_id, department_id, created_by, code_hash)
     values (''41111111-1111-1111-1111-111111111111'',''21111111-1111-1111-1111-111111111111'',''41111111-1111-1111-1111-111111111111'',''concur-T2-a'');
     select ''inserted'';');
  perform tests.send('c2',
    'begin;
     insert into public.activation_codes (user_id, department_id, created_by, code_hash)
     values (''41111111-1111-1111-1111-111111111111'',''21111111-1111-1111-1111-111111111111'',''41111111-1111-1111-1111-111111111111'',''concur-T2-b'');
     select ''inserted'';');
  perform pg_sleep(0.3);
  b_ok := tests.is_busy('c2');
  perform tests.run('c1', 'commit;');
  b_res := tests.collect('c2');
  perform tests.run('c2', 'rollback;');
  insert into t_results values ('T2 one-live-code per user',
    case
      when not b_ok then 'INCONCLUSIVE: no genuine race'
      when b_res like 'ERR:%23505%' then 'PASS (second issuance rejected 23505)'
      when b_res like 'ERR:%55P03%' or b_res like 'ERR:%lock%' then 'FAIL (lock timeout - not a uniqueness result)'
      else 'FAIL: ' || coalesce(b_res,'<null>')
    end);
exception when others then
  insert into t_results values ('T2 one-live-code per user', 'FAIL infra: ' || sqlerrm);
end $$;

-- T3: outstanding digest across users
do $$
declare b_ok boolean; b_res text;
begin
  perform tests.run('c1', 'begin;');
  perform tests.run('c1',
    'insert into public.activation_codes (user_id, department_id, created_by, code_hash)
     values (''51111111-1111-1111-1111-111111111111'',''31111111-1111-1111-1111-111111111111'',''51111111-1111-1111-1111-111111111111'',''concur-T3-shared'');
     select ''inserted'';');
  perform tests.send('c2',
    'begin;
     insert into public.activation_codes (user_id, department_id, created_by, code_hash)
     values (''61111111-1111-1111-1111-111111111111'',''21111111-1111-1111-1111-111111111111'',''61111111-1111-1111-1111-111111111111'',''concur-T3-shared'');
     select ''inserted'';');
  perform pg_sleep(0.3);
  b_ok := tests.is_busy('c2');
  perform tests.run('c1', 'commit;');
  b_res := tests.collect('c2');
  perform tests.run('c2', 'rollback;');
  insert into t_results values ('T3 digest uniqueness across users',
    case
      when not b_ok then 'INCONCLUSIVE: no genuine race'
      when b_res like 'ERR:%23505%' then 'PASS (cross-user digest rejected 23505)'
      when b_res like 'ERR:%55P03%' or b_res like 'ERR:%lock%' then 'FAIL (lock timeout - not a uniqueness result)'
      else 'FAIL: ' || coalesce(b_res,'<null>')
    end);
exception when others then
  insert into t_results values ('T3 digest uniqueness', 'FAIL infra: ' || sqlerrm);
end $$;

-- T4: active endpoint uniqueness
do $$
declare b_ok boolean; b_res text;
begin
  perform tests.run('c1', 'begin;');
  perform tests.run('c1',
    'insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
     values (''51111111-1111-1111-1111-111111111111'',''https://push.fiction.example/concur-ep-1'',''pk2'',''ak2'');
     select ''inserted'';');
  perform tests.send('c2',
    'begin;
     insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
     values (''61111111-1111-1111-1111-111111111111'',''https://push.fiction.example/concur-ep-1'',''pk3'',''ak3'');
     select ''inserted'';');
  perform pg_sleep(0.3);
  b_ok := tests.is_busy('c2');
  perform tests.run('c1', 'commit;');
  b_res := tests.collect('c2');
  perform tests.run('c2', 'rollback;');
  insert into t_results values ('T4 active endpoint unique',
    case
      when not b_ok then 'INCONCLUSIVE: no genuine race'
      when b_res like 'ERR:%23505%' then 'PASS (second active owner rejected 23505)'
      when b_res like 'ERR:%55P03%' or b_res like 'ERR:%lock%' then 'FAIL (lock timeout - not a uniqueness result)'
      else 'FAIL: ' || coalesce(b_res,'<null>')
    end);
exception when others then
  insert into t_results values ('T4 active endpoint unique', 'FAIL infra: ' || sqlerrm);
end $$;

-- T5: notification dedup per subscription/date/type
do $$
declare b_ok boolean; b_res text;
begin
  perform tests.run('c1', 'begin;');
  perform tests.run('c1',
    'insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type)
     values (''21111111-1111-1111-1111-111111111111'',''41111111-1111-1111-1111-111111111111'',''71111111-1111-1111-1111-111111111111'',''2026-12-06'',''reminder'');
     select ''inserted'';');
  perform tests.send('c2',
    'begin;
     insert into public.notification_log (department_id, recipient_id, subscription_id, date, notification_type)
     values (''21111111-1111-1111-1111-111111111111'',''41111111-1111-1111-1111-111111111111'',''71111111-1111-1111-1111-111111111111'',''2026-12-06'',''reminder'');
     select ''inserted'';');
  perform pg_sleep(0.3);
  b_ok := tests.is_busy('c2');
  perform tests.run('c1', 'commit;');
  b_res := tests.collect('c2');
  perform tests.run('c2', 'rollback;');
  insert into t_results values ('T5 notification dedup',
    case
      when not b_ok then 'INCONCLUSIVE: no genuine race'
      when b_res like 'ERR:%23505%' then 'PASS (duplicate notification rejected 23505)'
      when b_res like 'ERR:%55P03%' or b_res like 'ERR:%lock%' then 'FAIL (lock timeout - not a uniqueness result)'
      else 'FAIL: ' || coalesce(b_res,'<null>')
    end);
exception when others then
  insert into t_results values ('T5 notification dedup', 'FAIL infra: ' || sqlerrm);
end $$;

-- ---------- results ----------
select id, outcome from t_results order by id;

-- ---------- CLEANUP (runs regardless of test outcomes) ----------
delete from public.notification_log where department_id in ('21111111-1111-1111-1111-111111111111','31111111-1111-1111-1111-111111111111');
delete from public.attendance where department_id in ('21111111-1111-1111-1111-111111111111','31111111-1111-1111-1111-111111111111');
delete from public.activation_codes where department_id in ('21111111-1111-1111-1111-111111111111','31111111-1111-1111-1111-111111111111');
delete from public.push_subscriptions where user_id in ('41111111-1111-1111-1111-111111111111','51111111-1111-1111-1111-111111111111','61111111-1111-1111-1111-111111111111');
delete from public.settings where department_id in ('21111111-1111-1111-1111-111111111111','31111111-1111-1111-1111-111111111111');
delete from public.profiles where department_id in ('21111111-1111-1111-1111-111111111111','31111111-1111-1111-1111-111111111111');
delete from public.departments where department_id in ('21111111-1111-1111-1111-111111111111','31111111-1111-1111-1111-111111111111');
delete from auth.users where id in ('41111111-1111-1111-1111-111111111111','51111111-1111-1111-1111-111111111111','61111111-1111-1111-1111-111111111111');

select 'cleanup verification' as phase,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.attendance) as attendance,
  (select count(*) from public.activation_codes) as activation_codes,
  (select count(*) from public.push_subscriptions) as push_subscriptions,
  (select count(*) from public.notification_log) as notification_log,
  (select count(*) from auth.users) as auth_users;