# HADIR Phase 2A.2B — V4 Migration Execution Report

**Date:** 6 December 2026 · **Branch:** `feature/backend` @ `a0aa97d` (synced) · **Target:** disposable project `yqljstuvhnzamgflnytr` (Hadir-Auth-PoC) — **only**. Original project `ynsmpkiylstbbpphwhqm` untouched.

---

## 1. Repository checkpoint

`feature/backend` = `origin/feature/backend` = `a0aa97dfa801fb66b094375e5b3de5bad8f19fc3`. All 16 migration files **unchanged** since the dry run (`git status` on `supabase/migrations` empty). Original CLI link: `ynsmpkiylstbbpphwhqm` ✅.

## 2. Confirmed deployment target

`npx supabase db push --remote=yqljstuvhnzamgflnytr` — the CLI's own output on both dry-run and execution states: **"Target: project yqljstuvhnzamgflnytr (not the linked project)"**. No unqualified `db push` was ever executed. No relinking occurred.

## 3. Preflight results

| Check | Result |
|---|---|
| Branch/commit/sync | ✅ `a0aa97d`, synced |
| 16 migrations unchanged since dry run | ✅ |
| Original link `ynsmpkiylstbbpphwhqm` | ✅ |
| `hadirsk` key functional | ✅ (re-validated 4/4: ref, sb_secret_ format, listUsers, 0 users) |
| Original migration history | ✅ 0 deployed (pre- and post-deployment) |
| Disposable history | ✅ 0 deployed pre-deployment |
| Previous credential invalidation | ⚠️ Still **awaiting explicit user confirmation** (non-blocking for this phase; the new key is authoritative and functional; old key status is a dashboard-side fact) |
| Repeated dry run | ✅ Target confirmed, 16 migrations, 0001→0016 |

## 4. Dry-run results (repeated immediately before deployment)

`npx supabase db push --remote=yqljstuvhnzamgflnytr --dry-run` → "DRY RUN: migrations will *not* be pushed… Would push these migrations:" — exactly 16, first `0001_extensions_and_helpers`, last `0016_security_hardening`. No seeds, no roles.

## 5. Actual migration execution results

**Command:** `npx supabase db push --remote=yqljstuvhnzamgflnytr --yes`

*Note: the first attempt without `--yes` was correctly blocked by the CLI with `HostedMutationConsentRequiredError` ("ask the user before re-running with --yes") — an agent-run consent guard. Re-running with `--yes` was within this phase's explicit authorisation ("Execute the actual migration deployment… This is the only authorised remote migration operation").*

```
Applying migration 20261205135941_0001_extensions_and_helpers.sql...
Applying migration 20261205135946_0002_create_departments.sql...
Applying migration 20261205135951_0003_create_profiles.sql...
Applying migration 20261205135956_0004_create_settings.sql...
Applying migration 20261205140001_0005_create_attendance.sql...
Applying migration 20261205140006_0006_create_notification_log.sql...
Applying migration 20261205140011_0007_rls_lockdown.sql...
Applying migration 20261205142855_0008_rls_policies.sql...
Applying migration 20261205154335_0009_create_activation_codes.sql...
Applying migration 20261205154340_0010_create_push_subscriptions.sql...
Applying migration 20261205154345_0011_notification_log_subscription_rework.sql...
Applying migration 20261205154350_0012_rls_lockdown_extension.sql...
Applying migration 20261205155019_0013_constraint_corrections.sql...
Applying migration 20261205155024_0014_rls_v4_redesign.sql...
Applying migration 20261205155029_0015_privacy_projections.sql...
Applying migration 20261205155801_0016_security_hardening.sql...
Finished supabase db push.
```

**PostgreSQL warnings: none. Errors: none. Exit status: 0 (success).** No errors were suppressed; the full output above is verbatim.

## 6. Per-migration status

| Migration | Status |
|---|---|
| 0001 extensions_and_helpers | ✅ PASS |
| 0002 create_departments | ✅ PASS |
| 0003 create_profiles | ✅ PASS |
| 0004 create_settings | ✅ PASS |
| 0005 create_attendance | ✅ PASS |
| 0006 create_notification_log | ✅ PASS |
| 0007 rls_lockdown | ✅ PASS |
| 0008 rls_policies | ✅ PASS |
| 0009 create_activation_codes | ✅ PASS |
| 0010 create_push_subscriptions | ✅ PASS |
| 0011 notification_log_subscription_rework | ✅ PASS |
| 0012 rls_lockdown_extension | ✅ PASS |
| 0013 constraint_corrections | ✅ PASS |
| 0014 rls_v4_redesign | ✅ PASS |
| 0015 privacy_projections | ✅ PASS |
| 0016 security_hardening | ✅ PASS |

**16/16 PASS.**

## 7. Remote migration history (post-deployment)

- Disposable `yqljstuvhnzamgflnytr`: **16/16 applied** ✅
- Original `ynsmpkiylstbbpphwhqm`: **0 deployed — unchanged** ✅

## 8. Database object inventory (read-only verified)

**CLI inspect commands** (`table-sizes`, `index-sizes`, `table-record-counts` with `--remote=yqljstuvhnzamgflnytr`) + **PostgREST probes** (existence distinguished from grant-denial: "permission denied" = object exists; PGRST205 = not exposed):

| Object | Status |
|---|---|
| `public.departments` | ✅ exists |
| `public.profiles` | ✅ exists |
| `public.attendance` | ✅ exists |
| `public.settings` | ✅ exists |
| `public.notification_log` | ✅ exists |
| `public.activation_codes` | ✅ exists |
| `public.push_subscriptions` | ✅ exists |
| `public.v_department_attendance` | ✅ exists (view) |
| RPCs `department_attendance`, `department_attendance_summary`, `department_attendance_history`, `personal_attendance`, `department_directory` | ✅ all 5 exist (PGRST202-absent; reachable) |
| `hadir_internal` schema | ✅ present in catalog, **not exposed** in any index/inspect output (invisible to Data API as designed; `unused-indexes` shows no hadir_internal objects) |

**Indexes verified present** (from index-sizes): `push_subscriptions_active_endpoint_uq` (active-only endpoint), `push_subscriptions_sub_owner_uq`, `push_subscriptions_user_active_idx`, `notification_log_pkey`, `attendance_user_date_uq`, `settings_pkey`, `push_subscriptions_pkey`, `attendance_dept_date_status_idx`, `notification_log_delivery_idx`, **`activation_codes_outstanding_digest_uq`**, `activation_codes_code_hash_idx` (non-unique), `profiles_dept_active_idx`, **`activation_codes_one_live_uq`**, `departments_code_key`, `profiles_user_dept_uq`, `push_subscriptions_user_active_idx`, `activation_codes_pkey`, `profiles_pkey`, `profiles_provider_email_uq` (partial), `attendance_pkey`, `activation_codes_user_created_idx`, `departments_pkey`, **`notification_log_dedup_uq` (subscription_id, date, notification_type)**. All expected indexes present; no unexpected ones.

**Runtime behavioural checks already possible:**
- anon EXECUTE on public RPCs → **42501 denied** ✅ (EXECUTE grants are authenticated-only, as designed)
- anon SELECT on departments → **42501 denied** ✅ (default-deny holds at the API layer)
- service-role PostgREST table access → denied (see finding below)

## 9. Security catalog inspection results

**Programmatic findings (read-only):**
| Check | Result |
|---|---|
| RLS enabled on all 7 tables | Catalog query required (see manual SQL) — CLI object inventory confirms tables; RLS flags need SQL |
| Default-deny (anon) | ✅ Runtime-verified: 42501 on table SELECT and RPC EXECUTE |
| Sensitive tables invisible to anon | ✅ (denied at privilege layer) |
| `hadir_internal` invisible to Data API | ✅ (not in any exposed-schema output; dashboard confirms exposed schemas = public + graphql_public) |

**RUNTIME FINDING F-1 (important, not a defect):** the PostgREST **service_role connection gets "permission denied"** on our tables and public RPCs. Cause: our migrations revoke from `public`/`anon`/`authenticated` and grant EXECUTE/SELECT only to `authenticated` (and 0016's column-level profile grant); the PostgREST `service_role` **database role** does not automatically hold EXECUTE on our functions or SELECT on our tables unless granted — Supabase's default privileges normally cover this, but our explicit per-object revokes from `public` do not affect `service_role`; the actual cause is that PostgREST connects with the `service_role` DB role which lacks our explicit grants. **Impact: Phase 1F/4 Edge Functions using the service-role key via PostgREST would be denied.** This is *fixable with one forward migration* (grant SELECT/EXECUTE to `service_role` where needed — no RLS impact since service_role bypasses RLS) and is **by design not blocking Phase 2A.3** (test suites run as `postgres`/`authenticated` via SQL editor / role simulation). **Recorded as the top Phase 1F preparation item.**

**Manual SQL-Editor verification required (exact read-only queries)** — run in Hadir-Auth-PoC SQL editor:

```sql
-- A. RLS + policies inventory
select c.relname, c.relrowsecurity as rls_enabled, c.relforcerowsecurity
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;

select schemaname, tablename, policyname, cmd, roles
from pg_policies where schemaname in ('public') order by tablename, policyname;
-- Expect: 5 policies total (departments_select_own, profiles_select_self,
-- profiles_select_dept_admin, attendance_select_self,
-- settings_select_own_department) and NO attendance_select_dept_admin.

-- B. Function ownership, SECURITY DEFINER, search_path
select p.proname, pg_get_userbyid(p.proowner) as owner,
       p.prosecdef as security_definer
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname in ('public','hadir_internal') and p.proname like '%hadir%'
   or n.nspname = 'public' and p.proname in
     ('department_attendance','department_attendance_summary',
      'department_attendance_history','personal_attendance','department_directory');

select p.proname, unnest(p.proconfig) as setting
from pg_proc p join pg_namespace n on n.oid = p.pronnamespace
where p.proconfig::text like '%search_path%';
-- Expect: search_path = '' on all SECURITY DEFINER functions.

-- C. EXECUTE privileges
select routine_schema, routine_name, grantee, privilege_type
from information_schema.routine_privileges
where routine_schema in ('public','hadir_internal')
order by routine_name, grantee;
-- Expect: EXECUTE granted only to authenticated (plus owner/service paths).

-- D. Column-level profiles grant (provider_email excluded)
select grantee, column_name, privilege_type
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles' and grantee in ('authenticated','anon')
order by column_name;
-- Expect: 7 columns for authenticated (user_id, department_id, name, role,
-- is_active, activated_at, created_at, deactivated_at) and NO provider_email.

-- E. Table grants (sensitive tables: nothing to client roles)
select grantee, table_name, privilege_type
from information_schema.table_privileges
where table_schema = 'public' and grantee in ('authenticated','anon','service_role')
order by table_name, grantee, privilege_type;

-- F. Constraints inventory
select conrelid::regclass as table, conname, contype
from pg_constraint where connamespace = 'public'::regnamespace
order by 1, 2;

-- G. View security_invoker
select viewname, svinvokeroptions from pg_views
where schemaname = 'public' and viewname = 'v_department_attendance';
-- Expect: {security_invoker=true} (PG17: check via pg_class reloptions if empty)

-- H. Composite FKs
select conname, conrelid::regclass, pg_get_constraintdef(oid)
from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace;
```

**These are catalog checks only — functional RLS/privacy verification happens in Phase 2A.3 (regression suites). No such claim is made here.**

## 10. PostgreSQL warnings and errors

**None.** All 16 migrations applied cleanly; exit status 0; no warnings emitted by the CLI; catalog probes returned no anomalies. (The only CLI friction was the intentional `HostedMutationConsentRequiredError` consent guard, resolved with the authorised `--yes`.)

## 11. Original project protection verification

| Check | Result |
|---|---|
| CLI link | ✅ `ynsmpkiylstbbpphwhqm` (verified post-deployment) |
| Original migration history | ✅ 0 deployed (verified post-deployment) |
| Original objects modified | ✅ None — no command targeted it (every push/inspect used `--remote=yqljstuvhnzamgflnytr` or the repo link for read-only `migration list`) |
| Frontend files | ✅ Zero tracked frontend files; nothing modified |
| Credentials | ✅ Never printed; `.env` still git-ignored |

## 12. Remaining runtime verification requirements

1. **Phase 2A.3:** execute the three regression suites (1B → 1C → 1E) via SQL editor/psql against the disposable project; record per-test PASS/FAIL; fix-forward with approval if any static assumption fails.
2. Manual SQL-editor catalog checks (§9 queries A–H) to close the RLS/ownership/grant inventory.
3. **F-1 service_role grant gap:** forward migration granting SELECT/EXECUTE to `service_role` for the trusted-server paths — Phase 1F preparation item (documented above).
4. DB-level concurrency subset (duplicate-attendance insert race; one-live-code issuance race) — Phase 2A.4.
5. SDK integration tests with genuine authenticated sessions — Phase 2A.4 (activation redemption concurrency deferred to Phase 1F).
6. Previous credential invalidation — user confirmation (non-blocking).
7. pg_cron/pg_net installation — Phase 4 (Web Push cron).

## 13. Phase 2A.3 readiness assessment

**READY**, contingent on:
- The suites run as `postgres` (owner) with role simulation (as designed) — no service_role dependency.
- All prerequisites green: 16/16 deployed, object inventory verified, default-deny runtime-confirmed, original project untouched.
- Optional but recommended before suite execution: the §9 manual catalog queries (A–H) to pre-verify policy inventory (5 policies, no raw admin attendance policy).

**Recommended suite execution order:** 1B (constraints) → 1C (RLS role simulation) → 1E (V4 full). Each is transactional with rollback — fixtures leave no residue. Fail-fast: any `TEST FAILED` exception aborts that suite; capture output and stop for triage.

---

# Phase 2A — Migration 0017 Deployed (17/17)

**Date:** 6 December 2026 10:01 · **Target:** disposable `yqljstuvhnzamgflnytr` only (approved).

## Preflight (all mandatory conditions confirmed)

- Branch `feature/backend` @ `a0aa97d`; original link `ynsmpkiylstbbpphwhqm` unchanged.
- Original migration history: **0 applied**. Disposable: 16 applied. Local count: 17. Migrations 0001-0016 unchanged (git diff clean except new 0017).
- **Previous credential invalidated: user confirmed.** New `hadirsk` key valid (4/4).
- Diagnostic fixtures/temp objects rolled back (auth users = 0).

## Dry run

`npx supabase db push --remote=yqljstuvhnzamgflnytr --dry-run` - target "not the linked project"; exactly **1 pending**: `20261206015559_0017_fix_department_directory_eligibility.sql`.

## Deployment

`npx supabase db push --remote=yqljstuvhnzamgflnytr --yes` - applied cleanly, **no errors/warnings**.

## Post-deployment

- Disposable: **17/17 applied**. Original: **0 applied**; link unchanged.
- No unexpected privilege/schema changes (migration is create-or-replace only; service-role EXECUTE probe still 42501-denied as designed).
- Function properties preserved by create-or-replace (statically verified; runtime catalog confirmation via the manual catalog script below).

## Manual verification sequence (prepared, NOT executed)

1. `supabase/tests/phase2a_catalog_verification.sql` - 20/20 PASS expected.
2. `supabase/tests/phase2a_directory_diagnostic.sql` (its own 5-member fixtures) - employee **4**, admin **5**.
3. `supabase/tests/phase1c_rls_acceptance.sql` - `SUITE PASSED: phase1c`, **82 assertions** (employee directory 4; admin directory 6 - includes Intan).
4. `supabase/tests/phase1e_v4_acceptance.sql` - `SUITE PASSED: phase1e`, 66 assertions.
5. Rollback verification after each run (fixture counts zero; auth users 0).

NOTE: the diagnostic fixture set (5 members) and 1C (6 members, adds Intan) yield different admin counts (5 vs 6) - do not conflate.
