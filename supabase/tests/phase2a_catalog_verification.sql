-- HADIR Phase 2A.3A Ã¢â‚¬â€ Consolidated catalog verification (READ-ONLY, revised).
-- Single result set: one row per verification (check_id, description,
-- expected, actual, PASS/FAIL) plus a final computed summary row.
-- Every PASS is computed live from the catalogs - nothing is hardcoded.
-- Execute as one script in the disposable project (yqljstuvhnzamgflnytr)
-- SQL Editor. PostgreSQL 17.12 compatible.

with
pub_tables as (
  select tablename from pg_tables where schemaname = 'public'
),
rls_flags as (
  select c.relname, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
),
policies as (
  select tablename, policyname from pg_policies where schemaname = 'public'
),
expected_execute(signature, role_name) as (
  values
    ('hadir_internal.hadir_auth_uid()', 'authenticated'),
    ('hadir_internal.hadir_current_department_id()', 'authenticated'),
    ('hadir_internal.hadir_current_role()', 'authenticated'),
    ('hadir_internal.hadir_is_active_admin()', 'authenticated'),
    ('hadir_internal.hadir_is_active_department()', 'authenticated'),
    ('hadir_internal.hadir_is_active_profile()', 'authenticated'),
    ('hadir_internal.hadir_is_eligible()', 'authenticated'),
    ('hadir_internal.hadir_is_eligible_admin()', 'authenticated'),
    ('public.department_attendance(date)', 'authenticated'),
    ('public.department_attendance_summary()', 'authenticated'),
    ('public.department_attendance_history(date,date,text)', 'authenticated'),
    ('public.personal_attendance(date,date)', 'authenticated'),
    ('public.department_directory()', 'authenticated'),
    ('public.submit_attendance(text,text[],text)', 'authenticated'),
    ('public.update_employee_name(uuid,text)', 'authenticated'),
    ('public.deactivate_employee(uuid)', 'authenticated'),
    ('public.reactivate_employee(uuid)', 'authenticated'),
    ('public.reserve_employee_registration(uuid,text,uuid,text)', 'service_role'),
    ('public.reconcile_employee_registration(uuid,text,uuid,text)', 'service_role'),
    ('public.finalize_employee_registration(uuid,text,uuid,text)', 'service_role'),
    ('public.issue_activation_code(uuid,text,uuid,text)', 'service_role'),
    ('public.claim_activation_code(text)', 'service_role'),
    ('public.finalize_activation_code(uuid,uuid,uuid)', 'service_role'),
    ('public.update_settings(smallint[],time,time,time,boolean)', 'authenticated'),
    ('public.register_push_subscription(text,text,text)', 'authenticated'),
    ('public.remove_push_subscription(uuid)', 'authenticated'),
    ('public.claim_notification_deliveries(integer)', 'service_role'),
    ('public.prepare_notification_delivery(uuid,uuid)', 'service_role'),
    ('public.finish_notification_delivery(uuid,uuid,text,integer)', 'service_role')
),
funcs as (
  select p.oid, n.nspname as schema, p.proname,
         pg_get_userbyid(p.proowner) as owner,
         p.prosecdef as definer,
         exists (select 1 from unnest(coalesce(p.proconfig, '{}')) o
                 where o in ('search_path=', 'search_path=""')) as empty_search_path,
         p.proacl, p.proowner
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'hadir_internal'
     or (n.nspname = 'public' and (
          p.proname = 'register_employee' or
          exists (select 1 from expected_execute e where e.signature like ('public.' || p.proname || '(%'))))
),
expected_acl as (
  select to_regprocedure(signature)::oid as oid, role_name from expected_execute
),
effective_execute as (
  select f.oid, r.role_name
  from funcs f cross join (values ('anon'), ('authenticated'), ('service_role')) r(role_name)
  where has_function_privilege(r.role_name, f.oid, 'EXECUTE')
  union all
  select f.oid, 'PUBLIC'
  from funcs f cross join lateral aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a
  where a.grantee = 0 and a.privilege_type = 'EXECUTE'
),
private_tables as (
  select c.oid, c.relname, c.relrowsecurity, c.relforcerowsecurity, c.relacl, c.relowner
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'hadir_internal' and c.relkind = 'r'
),
col_privs as (
  select column_name
  from information_schema.column_privileges
  where table_schema = 'public' and table_name = 'profiles'
    and grantee = 'authenticated' and privilege_type = 'SELECT'
),
tab_privs as (
  select table_name, grantee
  from information_schema.table_privileges
  where table_schema = 'public'
    and grantee in ('authenticated','anon','PUBLIC')
),
fks as (
  select conname, array_length(conkey, 1) as ncols
  from pg_constraint
  where contype = 'f' and connamespace = 'public'::regnamespace
),
idx_defs as (
  select indexname, indexdef from pg_indexes where schemaname = 'public'
),
view_opts as (
  select c.reloptions
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'v_department_attendance'
    and c.relkind = 'v'
),
checks as (
  -- V1: all seven application tables exist
  select 'V1' as check_id,
         'All seven application tables exist in public schema'::text as description,
         'activation_codes, attendance, departments, notification_log, profiles, push_subscriptions, settings'::text as expected,
         (select coalesce(string_agg(tablename, ', ' order by tablename), '<none>')
          from pub_tables) as actual,
         (select string_agg(tablename, ', ' order by tablename) from pub_tables)
           = 'activation_codes, attendance, departments, notification_log, profiles, push_subscriptions, settings' as passed

  union all
  select 'V1c', 'Exact private infrastructure table inventory and RLS',
         'activation_redemption_budget, employee_registration_requests, employee_session_cutoffs, RLS enabled',
         (select string_agg(relname, ', ' order by relname) from private_tables),
         (select string_agg(relname, ', ' order by relname)
              = 'activation_redemption_budget, employee_registration_requests, employee_session_cutoffs'
             and bool_and(relrowsecurity and not relforcerowsecurity) from private_tables)
           and not exists (select 1 from pg_policies where schemaname = 'hadir_internal')

  union all
  select 'V1d', 'Private infrastructure tables have owner-only access',
         'No client/service table or column privileges and no PUBLIC ACL',
         (select count(*)::text || ' private tables checked' from private_tables),
         not exists (
           select 1 from private_tables t
           cross join lateral aclexplode(coalesce(t.relacl, acldefault('r', t.relowner))) acl
           where acl.grantee = 0
         )
         and not exists (
           select 1 from private_tables t
           cross join (values ('anon'), ('authenticated'), ('service_role')) r(role_name)
           where has_table_privilege(r.role_name, t.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
              or has_any_column_privilege(r.role_name, t.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
         )
         and not has_schema_privilege('authenticated', 'hadir_internal', 'USAGE')
         and not has_schema_privilege('anon', 'hadir_internal', 'USAGE')

  union all
  -- V1b: masked view exists
  select 'V1b', 'Masked attendance view exists',
         'v_department_attendance present in pg_views',
         (select coalesce(string_agg(viewname, ', '), '<none>') from pg_views
          where schemaname = 'public' and viewname = 'v_department_attendance'),
         (select count(*) from pg_views
          where schemaname = 'public' and viewname = 'v_department_attendance') = 1

  union all
  -- V2: RLS enabled on all seven tables, FORCE off
  select 'V2', 'RLS enabled on all seven tables (FORCE off)',
         '7/7 tables rls_enabled=true, 0 with force_rls',
         (select count(*)::text || ' enabled, ' || count(*) filter (where not relrowsecurity)::text || ' disabled, ' || count(*) filter (where relforcerowsecurity)::text || ' forced'
          from rls_flags where relname in ('activation_codes','attendance','departments','notification_log','profiles','push_subscriptions','settings')),
         (select count(*) filter (where relrowsecurity) = 7
            and count(*) filter (where relforcerowsecurity) = 0
          from rls_flags where relname in ('activation_codes','attendance','departments','notification_log','profiles','push_subscriptions','settings'))

  union all
  -- V3: exact policy inventory
  select 'V3', 'RLS policy inventory (exact set)',
         'attendance.attendance_select_self, departments.departments_select_own, profiles.profiles_select_dept_admin, profiles.profiles_select_self, settings.settings_select_own_department',
         (select coalesce(string_agg(tablename || '.' || policyname, ', ' order by tablename, policyname), '<none>') from policies),
         (select coalesce(string_agg(tablename || '.' || policyname, ', ' order by tablename, policyname), '<none>') from policies)
           = 'attendance.attendance_select_self, departments.departments_select_own, profiles.profiles_select_dept_admin, profiles.profiles_select_self, settings.settings_select_own_department'

  union all
  -- V4: raw administrator attendance policy absent
  select 'V4', 'Raw administrator attendance policy is ABSENT',
         'attendance_select_dept_admin count = 0',
         (select count(*)::text from policies
          where tablename = 'attendance' and policyname = 'attendance_select_dept_admin'),
         (select count(*) = 0 from policies
          where tablename = 'attendance' and policyname = 'attendance_select_dept_admin')

  union all
  -- V5: private schema exists
  select 'V5', 'Private hadir_internal schema exists',
         'schema count = 1',
         (select count(*)::text from pg_namespace where nspname = 'hadir_internal'),
         (select count(*) = 1 from pg_namespace where nspname = 'hadir_internal')

  union all
  select 'V5b', 'Exact private helper inventory',
         'enqueue_due_notifications, hadir_auth_uid, hadir_current_department_id, hadir_current_role, hadir_is_active_admin, hadir_is_active_department, hadir_is_active_profile, hadir_is_eligible, hadir_is_eligible_admin, lock_activation_employee, lock_eligible_caller, lock_employee_admin, lock_registration, mix_valid, my_today, notification_delivery_details, registration_identity, registration_result, session_meets_cutoff, working_days_valid',
         (select string_agg(proname, ', ' order by proname) from funcs where schema = 'hadir_internal'),
         (select string_agg(proname, ', ' order by proname) from funcs where schema = 'hadir_internal')
           = 'enqueue_due_notifications, hadir_auth_uid, hadir_current_department_id, hadir_current_role, hadir_is_active_admin, hadir_is_active_department, hadir_is_active_profile, hadir_is_eligible, hadir_is_eligible_admin, lock_activation_employee, lock_eligible_caller, lock_employee_admin, lock_registration, mix_valid, my_today, notification_delivery_details, registration_identity, registration_result, session_meets_cutoff, working_days_valid'

  union all
  select 'V6', 'HADIR routines owned by postgres',
         '0 non-postgres-owned routines',
         (select count(*) filter (where owner <> 'postgres')::text from funcs),
         (select count(*) filter (where owner <> 'postgres') = 0 from funcs)

  union all
  select 'V6b', 'Exact SECURITY DEFINER inventory',
         'claim_activation_code, claim_notification_deliveries, deactivate_employee, department_attendance, department_attendance_history, department_attendance_summary, department_directory, finalize_activation_code, finalize_employee_registration, finish_notification_delivery, hadir_auth_uid, hadir_current_department_id, hadir_current_role, hadir_is_active_admin, hadir_is_active_department, hadir_is_active_profile, hadir_is_eligible, hadir_is_eligible_admin, issue_activation_code, personal_attendance, prepare_notification_delivery, reactivate_employee, reconcile_employee_registration, register_push_subscription, remove_push_subscription, reserve_employee_registration, submit_attendance, update_employee_name, update_settings',
         (select string_agg(proname, ', ' order by proname) from funcs where definer),
         (select string_agg(proname, ', ' order by proname) from funcs where definer)
           = 'claim_activation_code, claim_notification_deliveries, deactivate_employee, department_attendance, department_attendance_history, department_attendance_summary, department_directory, finalize_activation_code, finalize_employee_registration, finish_notification_delivery, hadir_auth_uid, hadir_current_department_id, hadir_current_role, hadir_is_active_admin, hadir_is_active_department, hadir_is_active_profile, hadir_is_eligible, hadir_is_eligible_admin, issue_activation_code, personal_attendance, prepare_notification_delivery, reactivate_employee, reconcile_employee_registration, register_push_subscription, remove_push_subscription, reserve_employee_registration, submit_attendance, update_employee_name, update_settings'

  union all
  select 'V7', 'All SECURITY DEFINER routines have empty search_path',
         '29 SECURITY DEFINER routines with empty search_path',
         (select count(*) filter (where definer and empty_search_path)::text from funcs),
         (select count(*) filter (where definer and empty_search_path) = 29
            and count(*) filter (where definer and not empty_search_path) = 0 from funcs)

  union all
  select 'V8', 'Exact effective EXECUTE grants by signature',
         '20 authenticated, 9 service_role, 0 anon/PUBLIC, old registration signature absent',
         (select format('%s authenticated, %s service_role, %s anon/PUBLIC',
            count(*) filter (where role_name = 'authenticated'),
            count(*) filter (where role_name = 'service_role'),
            count(*) filter (where role_name in ('anon', 'PUBLIC'))) from effective_execute),
         to_regprocedure('public.register_employee(uuid,text)') is null
           and not exists (select * from expected_acl except select * from effective_execute)
           and not exists (select * from effective_execute except select * from expected_acl)

  union all
  -- V9: authenticated profiles column privileges (exact 8 columns)
  select 'V9', 'Authenticated SELECT on profiles limited to 8 non-sensitive columns',
         'activated_at, created_at, deactivated_at, department_id, is_active, name, role, user_id',
         (select coalesce(string_agg(column_name, ', ' order by column_name), '<none>') from col_privs),
         (select coalesce(string_agg(column_name, ', ' order by column_name), '<none>') from col_privs)
           = 'activated_at, created_at, deactivated_at, department_id, is_active, name, role, user_id'

  union all
  -- V10: provider_email not client-readable
  select 'V10', 'provider_email has no client-role column grant',
         'provider_email grants to authenticated/anon/public = 0',
         (select count(*)::text from information_schema.column_privileges
          where table_schema = 'public' and table_name = 'profiles'
            and column_name = 'provider_email'
            and grantee in ('authenticated','anon','PUBLIC')),
         (select count(*) = 0 from information_schema.column_privileges
          where table_schema = 'public' and table_name = 'profiles'
            and column_name = 'provider_email'
            and grantee in ('authenticated','anon','PUBLIC'))

  union all
  -- V11: sensitive tables fully locked down
  select 'V11', 'No client privileges on activation_codes, push_subscriptions, notification_log',
         'client-role privileges on sensitive tables = 0',
         (select count(*)::text from tab_privs
          where table_name in ('activation_codes','push_subscriptions','notification_log')),
         (select count(*) = 0 from tab_privs
          where table_name in ('activation_codes','push_subscriptions','notification_log'))

  union all
  -- V12: composite foreign keys (7 expected, each 2-column)
  -- NOTE: uses ncols (projected in the fks CTE); conkey itself is NOT
  -- projected, so it must not be referenced downstream.
  select 'V12', 'Composite FKs present (7 expected, each referencing 2 columns)',
         'activation_codes_fk_issuer, activation_codes_fk_target, attendance_fk_profile, attendance_fk_updated_by, notification_log_fk_recipient, notification_log_fk_subscription_owner, settings_fk_updated_by',
         (select coalesce(string_agg(conname, ', ' order by conname), '<none>')
          from fks where ncols = 2),
         (select count(*) filter (where ncols = 2
            and conname in ('activation_codes_fk_issuer','activation_codes_fk_target','attendance_fk_profile','attendance_fk_updated_by','notification_log_fk_recipient','notification_log_fk_subscription_owner','settings_fk_updated_by')) = 7
          from fks)

  union all
  -- V13: activation-code partial unique indexes
  select 'V13', 'Both activation-code partial unique indexes exist (one-live + outstanding-digest)',
         'UNIQUE ... WHERE (used_at IS NULL AND revoked_at IS NULL) on user_id and on code_hash',
         (select coalesce(string_agg(indexdef, ' | '), '<none>') from idx_defs
          where indexname in ('activation_codes_one_live_uq','activation_codes_outstanding_digest_uq')),
         (select count(*) = 2 from idx_defs
          where indexname in ('activation_codes_one_live_uq','activation_codes_outstanding_digest_uq')
            and indexdef like 'CREATE UNIQUE INDEX%'
            and indexdef like '%WHERE%')

  union all
  -- V14: active-only endpoint uniqueness
  select 'V14', 'push_subscriptions active-only endpoint unique index',
         'UNIQUE (endpoint) WHERE (is_active)',
         (select coalesce(indexdef, '<none>') from idx_defs
          where indexname = 'push_subscriptions_active_endpoint_uq'),
         (select coalesce(indexdef, '') like 'CREATE UNIQUE INDEX%'
            and coalesce(indexdef, '') like '%endpoint%'
            and coalesce(indexdef, '') like '%WHERE%'
          from idx_defs where indexname = 'push_subscriptions_active_endpoint_uq')

  union all
  -- V15: notification deduplication unique
  select 'V15', 'notification_log per-subscription dedup unique index',
         'UNIQUE (subscription_id, date, notification_type)',
         (select coalesce(indexdef, '<none>') from idx_defs
          where indexname = 'notification_log_dedup_uq'),
         (select coalesce(indexdef, '') like 'CREATE UNIQUE INDEX%'
            and coalesce(indexdef, '') like '%subscription_id%'
            and coalesce(indexdef, '') like '%notification_type%'
          from idx_defs where indexname = 'notification_log_dedup_uq')

  union all
  -- V16: preexisting view security plus the additive AM/PM projection.
  select 'V16', 'Masked view is security_invoker and AM/PM contracts are present',
         'security_invoker=true, mix_periods text[], mix_is_am_pm boolean and validated constraint',
         (select coalesce(reloptions::text, '<none>') from view_opts),
         (select coalesce(reloptions::text, '') like '%security_invoker=true%' from view_opts)
         and exists (
           select 1 from pg_attribute a
           where a.attrelid='public.v_department_attendance'::regclass
             and a.attname='mix_periods' and a.atttypid='text[]'::regtype and not a.attisdropped
         )
         and exists (
           select 1 from pg_attribute a
           where a.attrelid='public.attendance'::regclass
             and a.attname='mix_is_am_pm' and a.atttypid='boolean'::regtype and a.attnotnull and not a.attisdropped
         )
         and exists (
           select 1 from pg_constraint c where c.conrelid='public.attendance'::regclass
             and c.conname='attendance_am_pm_mix_valid' and c.convalidated
         )
         and position('mix_periods text[]' in pg_get_function_result(to_regprocedure('public.department_attendance(date)'))) > 0
         and position('mix_is_am_pm boolean' in pg_get_function_result(to_regprocedure('public.personal_attendance(date,date)'))) > 0

  union all
  -- V17: no unintended PUBLIC privileges on HADIR tables
  select 'V17', 'No PUBLIC privileges on any of the seven HADIR tables',
         'public-role privileges = 0',
         (select count(*)::text from tab_privs
          where grantee = 'PUBLIC'
            and table_name in ('departments','profiles','attendance','settings','notification_log','activation_codes','push_subscriptions')),
         (select count(*) = 0 from tab_privs
          where grantee = 'PUBLIC'
            and table_name in ('departments','profiles','attendance','settings','notification_log','activation_codes','push_subscriptions'))
),
summary as (
  select count(*) as total,
         count(*) filter (where passed) as passed,
         count(*) filter (where passed is not true) as failed
  from checks
)
select check_id, description, expected, actual,
       case when passed then 'PASS' else 'FAIL' end as status
from checks
union all
select 'SUMMARY',
       'Final summary: total checks / passed / failed',
       'total = passed (0 failed)',
       (select format('%s / %s / %s', total, passed, failed) from summary),
       case when (select failed = 0 from summary) then 'ALL CHECKS PASSED'
            else (select format('%s CHECK(S) FAILED', failed) from summary) end
from (select 1) s;
