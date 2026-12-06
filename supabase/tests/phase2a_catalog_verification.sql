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
funcs as (
  select n.nspname as schema, p.proname,
         pg_get_userbyid(p.proowner) as owner,
         p.prosecdef as definer,
         exists (select 1 from unnest(coalesce(p.proconfig, '{}')) o
                  where o in ('search_path=', 'search_path=""'))
           as empty_search_path
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where (n.nspname = 'hadir_internal')
     or (n.nspname = 'public' and p.proname in
         ('department_attendance','department_attendance_summary',
          'department_attendance_history','personal_attendance',
          'department_directory'))
),
exec_grants as (
  select grantee, routine_name
  from information_schema.routine_privileges
  where routine_schema in ('public','hadir_internal')
    and grantee in ('authenticated','anon','public','service_role')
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
    and grantee in ('authenticated','anon','public')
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
          from pub_tables where tablename in ('activation_codes','attendance','departments','notification_log','profiles','push_subscriptions','settings')) as actual,
         (select count(*) from pub_tables
          where tablename in ('activation_codes','attendance','departments','notification_log','profiles','push_subscriptions','settings')) = 7 as passed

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
  -- V5b: the eleven internal helper functions
  select 'V5b', 'hadir_internal contains the 11 helper functions',
         'hadir_* 8 authz helpers + mix_valid, my_today, working_days_valid',
         (select coalesce(string_agg(proname, ', ' order by proname), '<none>')
          from funcs where schema = 'hadir_internal'),
         (select coalesce(string_agg(proname, ', ' order by proname), '<none>')
          from funcs where schema = 'hadir_internal')
           = 'hadir_auth_uid, hadir_current_department_id, hadir_current_role, hadir_is_active_admin, hadir_is_active_department, hadir_is_active_profile, hadir_is_eligible, hadir_is_eligible_admin, mix_valid, my_today, working_days_valid'

  union all
  -- V6: function ownership (all postgres)
  select 'V6', 'All 16 relevant functions owned by postgres',
         '0 functions with owner <> postgres',
         (select count(*) filter (where owner <> 'postgres')::text || ' of ' || count(*)::text || ' non-postgres-owned'
          from funcs),
         (select count(*) filter (where owner <> 'postgres') = 0 from funcs)

  union all
  -- V6b: SECURITY DEFINER exactly on the 10 trusted functions
  select 'V6b', 'SECURITY DEFINER flags (exactly the 13 trusted functions after 0018)',
         'department_directory, hadir_* 8 authz helpers, personal_attendance',
         (select coalesce(string_agg(proname, ', ' order by proname), '<none>')
          from funcs where definer),
         (select coalesce(string_agg(proname, ', ' order by proname), '<none>')
          from funcs where definer)
           = 'department_attendance, department_attendance_history, department_attendance_summary, department_directory, hadir_auth_uid, hadir_current_department_id, hadir_current_role, hadir_is_active_admin, hadir_is_active_department, hadir_is_active_profile, hadir_is_eligible, hadir_is_eligible_admin, personal_attendance'

  union all
  -- V7: fixed empty search_path on exactly the definer functions.
  -- PostgreSQL stores an empty search_path in proconfig as either
  -- 'search_path=' or 'search_path=""' (value-quoted form) depending on
  -- the DDL path that created the function - BOTH represent an empty
  -- search_path and are accepted; NULL, missing and non-empty values are
  -- still rejected (V7 FAILs on any definer function lacking an empty form).
  select 'V7', 'search_path is empty on exactly the 13 definer functions (0018 added 3) (accepts = and quoted empty forms)',
         'search_path= or search_path="" on exactly the 13 SECURITY DEFINER functions; none missing; none non-definer',
         (select count(*) filter (where empty_search_path)::text || ' with empty search_path; ' || count(*) filter (where definer and not empty_search_path)::text || ' definer functions missing it'
          from funcs),
         (select count(*) filter (where empty_search_path) = 13
            and count(*) filter (where definer and not empty_search_path) = 0
            and count(*) filter (where not definer and empty_search_path) = 0
          from funcs)

  union all
  -- V8: EXECUTE grants (authenticated-only, 13 routines)
  select 'V8', 'EXECUTE granted only to authenticated (13 routines)',
         'authenticated = 13; anon/public/service_role = 0',
         (select count(*) filter (where grantee = 'authenticated')::text || ' authenticated; ' || count(*) filter (where grantee <> 'authenticated')::text || ' other client/service grants'
          from exec_grants),
         (select count(*) filter (where grantee = 'authenticated') = 13
            and count(*) filter (where grantee <> 'authenticated') = 0
          from exec_grants)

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
            and grantee in ('authenticated','anon','public')),
         (select count(*) = 0 from information_schema.column_privileges
          where table_schema = 'public' and table_name = 'profiles'
            and column_name = 'provider_email'
            and grantee in ('authenticated','anon','public'))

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
  -- V16: security_invoker on the masked view
  select 'V16', 'v_department_attendance is security_invoker',
         'reloptions contains security_invoker=true',
         (select coalesce(reloptions::text, '<none>') from view_opts),
         (select coalesce(reloptions::text, '') like '%security_invoker=true%'
          from view_opts)

  union all
  -- V17: no unintended PUBLIC privileges on HADIR tables
  select 'V17', 'No PUBLIC privileges on any of the seven HADIR tables',
         'public-role privileges = 0',
         (select count(*)::text from tab_privs
          where grantee = 'public'
            and table_name in ('departments','profiles','attendance','settings','notification_log','activation_codes','push_subscriptions')),
         (select count(*) = 0 from tab_privs
          where grantee = 'public'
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