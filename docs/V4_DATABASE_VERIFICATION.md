# HADIR Phase 1E.7 — Database Regression Tests and Final Verification

**Date:** 6 December 2026 · **Branch:** `feature/backend` @ `3fa6126` (base) · **Status:** Local only. No deployment, no commits, no remote changes.

---

## 1. Final migration inventory (16)

| # | Migration | Phase |
|---|---|---|
| 0001 | extensions_and_helpers (hadir_internal, my_today/mix_valid/working_days_valid) | 1E.2 |
| 0002 | create_departments | 1A (V4-compliant, unchanged) |
| 0003 | create_profiles (provider_email, activated_at, dept/active index) | 1E.2 |
| 0004 | create_settings (09:30, updated_by composite FK) | 1E.2 |
| 0005 | create_attendance (helper path only) | 1A/1E.2 |
| 0006 | create_notification_log (provider_id removed, interim) | 1E.2 |
| 0007 | rls_lockdown (5 tables) | 1C (unchanged) |
| 0008 | rls_policies (helpers → hadir_internal) | 1C/1E.2 |
| 0009 | create_activation_codes | 1E.3 |
| 0010 | create_push_subscriptions | 1E.3 |
| 0011 | notification_log_subscription_rework | 1E.3 |
| 0012 | rls_lockdown_extension (7 tables) | 1E.3 |
| 0013 | constraint_corrections (digest unique, active-endpoint unique, claim-pair) | 1E.4 |
| 0014 | rls_v4_redesign (CRITICAL leak removed, eligible gating, OD-4) | 1E.5 |
| 0015 | privacy_projections (masked view + 5 RPCs) | 1E.6 |
| 0016 | security_hardening (Part F corrections) | **1E.7 (new)** |

## 2. Regression test inventory

| Suite | Status | Coverage |
|---|---|---|
| [phase1b_acceptance.sql](../supabase/tests/phase1b_acceptance.sql) | **REVISED for V4** | All V3 constraint coverage retained: Mix matrix, attendance CHECKs, uniqueness, FK isolation, working days, lifecycle, submitted_at exactness. Fixtures updated: `provider_email` (synthetic internal), settings `updated_by` (admin-first), notification fixtures carry `subscription_id` (per-device dedup). Prerequisites: 0001–0016. |
| [phase1c_rls_acceptance.sql](../supabase/tests/phase1c_rls_acceptance.sql) | **REVISED for V4** | Role-simulation structure retained; policy expectations updated: departments own-dept only (OD-4), admin raw attendance = own rows only (CRITICAL fix — was 2 rows, now 0), helpers via `hadir_internal`, fixtures with `activated_at`/`provider_email`. Unactivated-user coverage lives in the 1E suite. |
| [phase1e_v4_acceptance.sql](../supabase/tests/phase1e_v4_acceptance.sql) | **NEW** | D1–D16 constraints (digest uniqueness, one-live-code, claim-pair, lifecycle, active-endpoint, historical-inactive reuse, notification ownership + per-device dedup, multi-device rows); E1–E34 RLS (all roles × all tables × RPCs, provider_email column denial, view denial, sensitive-table denial, anon denial, cross-department, mutations); P1–P13 privacy (MC mask, Mix masking, own-detail, Pending derived, Mix=1, exact WIO, admins included, unactivated excluded, empty denominator, records-not-people, no rate, deactivated history visible). |

**Failing assertions were not removed to make suites pass** — expectations were *changed only where the V4 requirement changed* (e.g. admin raw attendance 2→0 rows is the intended CRITICAL fix, labelled in-suite).

**Concurrency (T-series) — separate from single-transaction SQL:** requires two simultaneous sessions (cannot run inside one transaction): T1 parallel redemption → one session; T2 parallel issuance → one live code; T3 redemption vs deactivation race; plus parallel same-day attendance submits (upsert, Phase 1F RPC). Documented in 0009; executed in Phase 2 with two connections.

## 3. Static validation results

- **Grammar:** 16/16 migrations parse individually and **sequentially in order**; 3/3 test suites parse (two literal-quoting defects in the 1E suite were caught by the parser and fixed — documented, not silently). **Scope clarification: sequential grammar parsing validates syntax and identifier ordering ONLY. It is NOT proof that the migrations will execute successfully on PostgreSQL** — execution-order dependency errors that the parser cannot see (privilege timing, function volatility in CHECK contexts, index/constraint creation semantics) surface only at runtime (Phase 2).
- **Semantic:** 0016 column-level grant excludes `provider_email`; sensitive re-revokes; 1E fixtures (2 active + 1 inactive dept, duplicate names, unactivated, deactivated, multi-device, all six statuses, rollback-final, no real emails); 1B/1C revision markers (provider_email, subscription_id, updated_by, hadir_internal paths, activated_at, CRITICAL-fix expectations); no stale `hador` references; no BOM anywhere.
- **NOT runtime-verified:** every assertion above is design/static. **No test has been executed against PostgreSQL.** No runtime PASS is claimed anywhere.

## 4. Security findings and corrections (Part F)

| # | Finding | Verdict | Correction |
|---|---|---|---|
| F-1 | profiles table SELECT grants expose `provider_email` (raw path bypasses directory masking) | **CONFIRMED DEFECT** | 0016: revoke table-level SELECT; grant **column-level** SELECT (user_id, department_id, name, role, is_active, activated_at, created_at, deactivated_at) — `provider_email` now unreadable by any client role; pinned by test E3b (42501) |
| F-2 | hadir_internal USAGE/EXECUTE vs authenticated RLS/RPC execution | **Design-level compatible only** — policy expressions are intended to be evaluated with the table owner's privileges in the standard non-FORCE-RLS configuration (no client USAGE needed); invoker RPCs call helpers as the caller, which has EXECUTE (0014 grants); definer RPCs run as owner. **CAVEAT: this claim is design-level, not runtime-proven.** RLS policy expressions do not *universally* execute with table-owner privileges in every PostgreSQL/PostgREST configuration; actual schema USAGE, function EXECUTE, invoker vs SECURITY DEFINER behaviour under authenticated execution **require runtime verification (Phase 2)**. If runtime testing contradicts the design, the fix is narrow: grant USAGE on hadir_internal + helper EXECUTE to authenticated (no data exposure — helpers only return booleans/uuid derived from auth.uid()). | Phase 2 runtime verification item |
| F-3 | SECURITY DEFINER ownership/search_path/caller checks | **Verified** — all 8 helpers + 2 definer RPCs: owner postgres, `search_path=''`, explicit auth.uid()/eligibility predicates | none |
| F-4 | obsolete V3 helper/policy alternative paths | **Verified none** — old policies dropped in 0014; remaining 1C helper functions are policy-unused and still enforce active checks | none |
| F-5 | cross-user push endpoint conflicts | **Confirmed design posture** — deny-by-default stands (no client access at all); rebinding requires trusted-function ownership verification beyond identity+keys; recorded for the 1F contract | documented (no SQL change; deny already total) |
| F-6 | historical attendance after deactivation vs today eligibility | **Verified correct + pinned** — history RPC includes deactivated members' records; today roster/summary exclude them (roster filters is_active+activated) | tests H1 (P13), E20; documented |
| F-7 | activation lookup vs stale claims/expiry/deactivation races | **Verified safe** (outstanding-digest unique, claim state machine, retirement-before-replacement); redemption-function races covered by T-series | none (schema) |

## 5. Remaining runtime verification requirements (Phase 2)

1. Apply migrations 0001–0016 to the **disposable** project (after `migration list --remote` re-check on the Hadir project).
2. Execute the three suites in order (1B → 1C → 1E) via SQL editor/psql with role simulation; record actual SQLSTATEs and fix forward if any static assumption is wrong.
3. T-series concurrency tests (two sessions).
4. **PostgREST/SDK integration tests** — SQL role simulation is *necessary but not sufficient*: repeat E-series through the real REST API with genuine Supabase sessions (anon key + user JWTs from the Phase 1D-provisioned flow) asserting HTTP-level behaviour (401/403/404 semantics, zero-row filtering, RPC response shapes).
5. Projection output-shape verification (P-series) against actual results.

## 6. Test execution instructions (disposable project, Phase 2)

```
# 0. Pre-check (Hadir project!): remote migration history still empty
npx supabase migration list --remote

# 1. Point the CLI at the DISPOSABLE project (or run db push from a linked clone)
#    then: npx supabase db push   (disposable project ref only)

# 2. Run suites (SQL editor or psql), one file per run:
#    supabase/tests/phase1b_acceptance.sql    (fixtures + constraints, rolls back)
#    supabase/tests/phase1c_rls_acceptance.sql (role-simulated RLS, rolls back)
#    supabase/tests/phase1e_v4_acceptance.sql (V4 constraints+RLS+privacy, rolls back)

# 3. T-series concurrency: open TWO psql/SQL sessions; run the T1/T2/T3 scripts
#    (to be authored in Phase 2 alongside the redemption function).

# 4. SDK integration: reuse supabase/poc/auth-v4 patterns (run-rls-assert.mjs)
#    with genuine sessions against the disposable project.

# 5. Cleanup: all suites roll back; only the schema persists. Drop schema or
#    reset the disposable project when done.
```

Fixture setup/cleanup: each suite is self-contained inside one transaction with `rollback` — no cross-suite state. Fictional data only.

## 7. Deployment readiness checklist

- [x] 16 migrations, statically validated, ordered, empty-database executable
- [x] RLS enabled on all 7 tables; policies per V4 matrix; zero client mutations
- [x] provider_email column-level protection (0016)
- [x] Masked projections implemented; no alternative raw path (view ungranted)
- [x] Test suites revised/authored (static only)
- [ ] **Runtime execution of all suites (Phase 2) — NOT DONE**
- [ ] T-series concurrency (Phase 2)
- [ ] PostgREST/SDK integration tests (Phase 2)
- [ ] Mutation RPCs + activation Edge Functions (Phase 1F)
- [ ] Remote migration history re-verified empty immediately before `db push`
- [ ] Hadir production project migration — only after all above pass, with explicit approval

## 8. Recommended Git staging list

**Stage:**
- All 16 migrations (`supabase/migrations/*.sql`)
- All 3 test suites (`supabase/tests/*.sql`)
- `docs/V4_DATABASE_VERIFICATION.md`, `V4_DATABASE_AUDIT.md`, `V4_SCHEMA_REVISION.md`, `V4_SCHEMA_EXTENSIONS.md`, `V4_CONSTRAINTS_REVIEW.md`, `V4_RLS_SECURITY.md`, `V4_PRIVACY_PROJECTIONS.md`
- `docs/API_CONTRACT.md` (modified — V4 RPC contracts appended)
- `docs/BACKEND_SETUP.md`, `docs/V4_RECONCILIATION.md`, `docs/V4_AUTH_POC.md` (already committed in 3fa6126 — no action)

**Exclude:** requirements PDFs (`Document/`), one-off PoC diagnostics (`diag-e5.mjs`, `find-leftover.mjs`, `delete-leftover.mjs`, `verify-clean.mjs`), git-ignored runtime artifacts (`.env`, `.poc-uuids.json`, `node_modules/`).

## 9. Recommended commit message

```
feat(db): implement V4 schema, RLS and privacy projections (Phase 1E)

- Revise undeployed V3 migrations in place: synthetic provider_email
  identities, activated_at lifecycle, 09:30 followup default, settings
  actor FK, hadir_internal private helper schema.
- Add activation_codes (HMAC digests, one-live-code, claim state
  machine, outstanding-digest uniqueness for code-only redemption),
  push_subscriptions (active-only endpoint uniqueness, ownership
  composite FK target) and per-subscription notification dedup.
- Full V4 RLS redesign: removes raw admin attendance access (privacy
  leak), own-department scoping, activated-profile gating, zero client
  access to sensitive tables.
- Masked projections: department roster/summary/history, personal
  full-detail and directory RPCs; MC masked as On Leave (OD-9
  provisional); no leave codes or timestamps in shared reads.
- Security hardening: column-level profiles grant hides provider_email.
- Revised 1B/1C suites + new V4 acceptance suite (statically validated
  only; runtime execution planned for Phase 2 on the disposable
  project).

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>
```

## 10. Remaining blockers

1. **All runtime verification** (suites, T-series, SDK integration) — Phase 2, disposable project.
2. Mutation RPCs and activation/subscribe Edge Functions — Phase 1F (OD-6 admin email/password auth included).
3. OD-9 final team confirmation (MC masking), directory member-state visibility for admins.
4. Web Push delivery worker + cron — Phase 4.
5. Frontend integration (api.js/auth.jsx swap) — Phase 3, blocked on 1F contracts.

---

# F-2 Resolution (Phase 2A.3B, 6 December 2026)

**Runtime verdict: Scenario A.** Direct `hador_internal` helper invocation by authenticated/anon is denied (42501) **by design**; every actual RLS policy (departments/profiles/attendance/settings) and all five public read RPCs execute correctly **without** client schema USAGE. The earlier F-2 caveat is resolved at runtime: policy expression evaluation does not require caller-side USAGE in the deployed configuration; the invoker RPCs' internal helper calls succeed under authenticated.

Consequently: **migration 0017 (USAGE grant) is unnecessary and not created**; the private-schema lockdown stands; F-2 is closed as a test-side compatibility defect (Phase 1C revised accordingly). Full regression and SDK verification remain pending before this is treated as production-proven.

---

# Directory RPC Defect & Correction (Phase 2A, 6 December 2026)

Runtime-confirmed defect: `department_directory()` employee branch omitted `p.is_active`, exposing previously-activated-deactivated members to eligible employees (evidence: 5 rows incl. deactivated Farah; expected 4). Corrective forward-only migration **0017** prepared (NOT deployed): `create or replace` with `hador_is_eligible_admin() OR (p.is_active AND p.activated_at IS NOT NULL)`. All security properties preserved; migrations 0001–0016 untouched. The other four read RPCs audited clean (history retention of deactivated members is intended V4 behaviour). The 1C suite now covers all three member lifecycle states plus admin full-roster visibility (82 assertions); 1E validated unchanged (E10/E14/E19 unaffected). B1.4 diagnostic false-negatives were infrastructure artefacts (owner-role helper calls without JWT claims). Full runtime verification of 0017 pending deployment approval.


---

# Phase 1F.1 ? submit_attendance: ACCEPTED (runtime)

**Date:** 6 December 2026 ? **Result:** migration 0019 deployed (19/19 on disposable); `phase1f1_submit_attendance.sql` **all assertions passed**; all nine rollback verification counts confirmed **zero** (profiles, attendance, settings, departments, notification_log, push_subscriptions, activation_codes, auth.users, tests schema). Overlapping-transaction verification remains deferred (T-series).

### Phase 1F.2 employee management (accepted on disposable)

Migration 0020 is applied on `yqljstuvhnzamgflnytr`. The hosted Data API returned HTTP 406 with `PGRST106` for `hadir_internal`. `register-employee` version 1 is ACTIVE with gateway `verify_jwt=false`. The handler verifies user JWTs and administrator eligibility before provisioning.

| Verification | Result |
| --- | --- |
| Catalog | 22/22 passed |
| Rollback-safe employee management SQL | 48/48 passed |
| Local mocked Edge scenarios | 9/9 passed |
| Hosted Edge and genuine SDK | 95/95 passed, exit code 0, marker `SUITE PASSED: phase1f2_runtime (95 assertions)` |
| Independent database transactions | 3/3 passed |
| Residue after SQL rollback and after SDK fixture cleanup | All 12 counts zero |

The SDK run verified concurrent same-key convergence, stable replay, changed-payload conflict, duplicate names, identity provenance and recovery. The recovery cases staged real committed reservation, Auth creation and finalization states and replayed through Edge. Hosted transport fault injection was outside that coverage. Owner inspection found six reservations, five verified finalized profiles and one deliberately spoofed unfinished Auth identity with no profile.

Missing and invalid JWTs and an authenticated employee were denied. A separate malformed Authorization request returned 401 and left no reservation. The genuine expired-signed-JWT case is deferred. The earlier runner retained tokens only in memory and removed the fixtures after testing. A new token would need to age through its configured lifetime. No signing or global Auth configuration was changed. For the deferred test, use a fictional eligible administrator's genuine token after its recorded expiry, submit a fresh request ID, require 401, and independently verify zero new Auth identities, profiles and reservations.

The lifecycle tests confirmed that the original native session, a session established while inactive, and the original session after a successful native refresh remained blocked after reactivation. A fresh native session restored HADIR access and could read preserved attendance. The cutoff controls HADIR application access. Native refresh remains governed by Supabase Auth.

Independent hosted SQL transactions observed a lock wait and post-lock rejection in each case:

1. Employee management waited on an administrator profile update, then denied once the administrator became ineligible.
2. Registration reservation waited on the same administrator eligibility change, then denied.
3. Attendance submission waited on employee deactivation, then denied without replacing the employee's prior submission.

Those are the three verified transaction races. Other deferred cases, including overlapping same-day attendance upserts and future activation or push worker races, remain unverified.

The SDK cleanup removed the dedicated fixture department, related rows, and all eight captured Auth identities, including the unfinished spoof. A separate owner-scoped read verified zero departments, profiles, settings, attendance, activation codes, push subscriptions, notification log, Auth users, tests schema, registration requests, session cutoffs and Auth sessions. The checkpoint recheck returned zero for all 12 again.

To rerun after approval, use the disposable project only. Provision the two confirmed fictional Auth identities `f2-runtime-admin@internal.hadir.example` and `f2-runtime-employee@internal.hadir.example` and create active, activated profiles and settings in a dedicated department with no previous fixture state. Run `node supabase/poc/auth-v4/run-phase1f2.mjs yqljstuvhnzamgflnytr` with the disposable credential variables supplied securely in process. Capture the original fixture Auth UUIDs and Auth rows matched by reserved email before removing the ledger. On success or failure, remove scoped application and private rows in FK order, then hard-delete only the captured fictional Auth identities and recheck all 12 counts.

Caller access review for 0020 covers five read RLS policies, the five masked or personal read RPCs and `submit_attendance`. These use the cutoff-aware eligibility helpers. The three employee management RPCs and the three registration service RPCs check the cutoff in the lock-and-authorize path. Legacy active and scope helpers enforce it as well. `auth.uid()` and the internal identity wrapper continue to identify callers. The masked roster keeps lifecycle-based target membership. The registration Edge Function is the only existing production Edge authorization path.

### Batch A (0021, accepted on disposable)

PGlite applied 0001?0021 locally with stubbed Supabase Auth tables and claim functions. The Batch A rollback suite passed 37/37 assertions, the updated catalog passed 22/22 checks, and all 13 local residue counts were zero. The existing 1F.2 SQL suite also executed successfully in the same database. Strict TypeScript checking used Supabase JS 2.120.0 declarations. Eleven mocked activation Edge scenarios passed, covering authorization, code normalization and HMAC, budget rejection, identity mismatch, uncertain finalization, and token-only responses. On disposable project `yqljstuvhnzamgflnytr`, the dry run listed only 0021, which was then applied. The HMAC secret name was present. Both activation Edge Functions were deployed and are ACTIVE at version 1 with gateway JWT verification disabled. Issuance verifies the JWT in the handler.

Hosted catalog: 22/22 as owner. Rollback SQL: 37/37. Genuine SDK: 59/59, exit code 0, marker `SUITE PASSED: phase1f_batch_a_runtime (59 assertions)`. Missing and invalid bearer credentials, employee callers, and cross-department targets were independently denied. Inspection before the SDK run confirmed no activation codes or redemption budget row and unchanged fixture Auth and profile counts.

Concurrent redemption returned one successful session and one rejection. Inspection found two completed claims matching the first activation and returning-employee sessions, one revoked code, no outstanding codes, the original activation timestamp preserved, and both device rows disabled. An independently saturated disposable budget returned a credential-free HTTP 429. SQL verified claim/finalization rejection after reissuance and on mismatched claims or sessions. Mocked Edge tests verified that uncertain finalization withholds credentials. Hosted Auth/transport fault injection and the earlier expired-signed-JWT test remain deferred.

The three captured Auth identities and their scoped rows were removed. All 13 hosted residue counts were zero after restoring the isolated budget to its empty baseline. Both endpoint registration and later delivery have distinct responsibilities. The worker must apply the provider allowlist again at send time, reject redirects, and block DNS resolution or connections to private, loopback, link-local, or reserved addresses through network egress controls before sending.

After approval, target the disposable project explicitly. Confirm 0001?0020 are applied and 0021 is absent before the dry run. Provision the base64-encoded, 32-random-byte secret `HADIR_ACTIVATION_HMAC_KEY` via the disposable project's Edge Secrets settings. Use a stable key for the test run and preserve its value outside the repository. Changing the key makes outstanding codes invalid.

```powershell
$env:DO_NOT_TRACK = '1'
npx.cmd supabase@3.5.0 migration list --remote=yqljstuvhnzamgflnytr
npx.cmd supabase@3.5.0 db push --remote=yqljstuvhnzamgflnytr --dry-run
npx.cmd supabase@3.5.0 db push --remote=yqljstuvhnzamgflnytr --yes
npx.cmd supabase@3.5.0 db query --remote=yqljstuvhnzamgflnytr --file supabase/tests/phase2a_catalog_verification.sql --yes
npx.cmd supabase@3.5.0 db query --remote=yqljstuvhnzamgflnytr --file supabase/tests/phase1f_batch_a.sql --yes
npx.cmd supabase@3.5.0 functions deploy generate-activation-code --remote=yqljstuvhnzamgflnytr --use-api --no-verify-jwt --yes
npx.cmd supabase@3.5.0 functions deploy redeem-activation-code --remote=yqljstuvhnzamgflnytr --use-api --no-verify-jwt --yes
npx.cmd supabase@3.5.0 functions list --remote=yqljstuvhnzamgflnytr
node --env-file=supabase/poc/auth-v4/.env supabase/poc/auth-v4/run-batch-a.mjs yqljstuvhnzamgflnytr
```

Before the last command, provision confirmed fictional Auth users `batch-a-sdk-admin@internal.hadir.example`, `batch-a-sdk-employee@internal.hadir.example` and `batch-a-sdk-other@internal.hadir.example`. Capture their native UUIDs. Create a dedicated active department with settings, an activated administrator profile for the first identity, and an active unactivated profile named `Fictional Batch A Employee` for the second. Put the third in a separate active fixture department with an activated employee profile. Match each profile's private provider email to its Auth identity. Use only these fixtures. Ensure no existing subscriptions, activation codes, or cutoff rows for the fixtures. The runner supports both `SUPABASE_*` and `POC_SUPABASE_*` for disposable URL, anon key and service-role key.

Run catalog SQL with the owner because the CLI read-only role filters the information_schema column-grant rows. Require the SQL marker, catalog summary, SDK exit code 0, and `SUITE PASSED: phase1f_batch_a_runtime (59 assertions)`. Two concurrent Edge redemptions must produce one winner. Provider fault cases and independent database lock tests remain separate from static and mocked checks.

For cleanup on success or failure, stop calls and wait for in-flight work. Delete only the captured fixture rows in FK order, including any notifications before subscriptions and activation codes, settings, attendance and cutoff rows before profiles. Delete fixture departments last, then delete the three captured Auth identities by UUID after verifying their emails. Confirm all 12 fixture residue categories are zero and verify the private budget separately. The budget is a global runtime counter. Preserve it when other traffic exists. In an isolated disposable run, capture its baseline before the SDK suite and restore that baseline after requests settle. The SQL suite changes the budget only inside its rollback transaction.

### Batches B/C (0022, disposable backend verified; fallback disabled)

Native PostgreSQL 17 on loopback applied 0001?0022 with local Auth stubs. The notification suite passed 29/29. Three additional tests used genuinely overlapping transactions. An enqueue waited on a duplicate and inserted nothing after the first transaction committed. Separate workers used SKIP LOCKED to claim different rows. A duplicate finish waited and was rejected after the first completion committed. PGlite also passed the 37 Batch A SQL assertions and 22 catalog checks with zero rows across the 13 residue categories. The final transport suite passed 11/11 and worker authorization/dispatch mocks passed 4/4. Strict TypeScript, real local VAPID signing and encryption, SQL and Node syntax checks passed.

Hosted 0022 was the sole dry-run migration and is applied to `yqljstuvhnzamgflnytr`. Catalog 22/22, notification rollback SQL 29/29, Batch A rollback SQL 37/37, and Phase 1F.2 rollback SQL 48/48 passed. The 31-assertion genuine frontend-path smoke passed with exit code 0. Two hosted overlapping transactions confirmed disjoint worker claims and rejection of a replayed completion after a real lock wait. Overlapping enqueue deduplication was verified locally.

The disposable worker is ACTIVE at version 4 with gateway JWT verification disabled and application-level scheduler authorization. Missing and wrong keys returned 401, GET returned 405, and the authorized empty POST returned 200. The worker/VAPID names and two Vault entries are configured. The disposable VAPID contact is fictional. Use a monitored contact before production.

The first hosted transport failed closed at TLS. The replacement dials the checked literal IP with Deno TCP and starts TLS using the provider hostname, with certificate checks enabled. The hosted worker blocked a loopback URL and a provider lookalike before egress, encrypted the two fictional provider requests, and received 404 and 410 from the allowed Google and Mozilla endpoints. Both expired fixture devices were disabled. Mixed public/private DNS, TLS mismatch, and redirect rejection were covered by local transport tests. No controlled live browser subscription or hosted redirect/mismatched-certificate endpoint was available.

The scheduler transaction failed closed with `SCHEDULER_SECRET_SURFACE_NOT_PRIVATE`. The newly installed pg_net queue is accessible to client roles by default. Its owner is `supabase_admin`, and the hosted `postgres` role lacks grant authority. The guarded revoke and scheduling transaction rolled back. Vault reads are denied to client roles. No Cron job was created and no worker credential entered the pg_net request queue. Supabase documents that these extension grants cannot be changed per hosted project. Keeping the schema outside the Data API and limiting database login roles reduces access but preserves the shared queue ACL. The selected fallback keeps worker credentials out of pg_net. Keep Supabase Cron disabled. [Supabase pg_net privilege guidance](https://supabase.com/kb/troubleshooting/revoking-access-to-pg_net-objects-has-no-effect-0bbc16)

Both captured fictional Auth identities and their scoped records were removed. All 13 residue counts were zero. The Cron job and network request queue counts were zero. The Phase 1F.2 expired-signed-JWT case, hosted activation fault injection, and browser delivery remain deferred.

For an approved replay, keep the scheduler paused and isolate the fixtures from frontend accounts. Migration 0022 is already applied on disposable. The commands below show the original deployment and verification sequence.

```powershell
$env:DO_NOT_TRACK = '1'
npx.cmd supabase@3.5.0 migration list --remote=yqljstuvhnzamgflnytr
npx.cmd supabase@3.5.0 db push --remote=yqljstuvhnzamgflnytr --dry-run
npx.cmd supabase@3.5.0 db push --remote=yqljstuvhnzamgflnytr --yes
npx.cmd supabase@3.5.0 db query --remote=yqljstuvhnzamgflnytr --yes --file supabase/tests/phase2a_catalog_verification.sql
npx.cmd supabase@3.5.0 db query --remote=yqljstuvhnzamgflnytr --yes --file supabase/tests/phase1f_notifications.sql
npx.cmd supabase@3.5.0 functions deploy send-attendance-notifications --remote=yqljstuvhnzamgflnytr --use-api --no-verify-jwt --yes
npx.cmd supabase@3.5.0 functions list --remote=yqljstuvhnzamgflnytr
```

Required Edge values are `HADIR_PUSH_WORKER_KEY` (32 random bytes encoded as unpadded base64url), `HADIR_VAPID_PUBLIC_KEY`, `HADIR_VAPID_PRIVATE_KEY`, and `HADIR_VAPID_SUBJECT` (a monitored `mailto:` address). The worker uses hosted `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Only the VAPID public key is shared with the frontend. Keep the VAPID pair stable after subscriptions exist. In Vault set `hadir_push_worker_key` to the same worker credential and `hadir_push_anon_key` to the disposable gateway key. Use the dashboards or securely provision these through the maintainer's secret manager.

For the frontend-path smoke, provision confirmed fictional Auth user `batch-b-smoke-admin@internal.hadir.example` and record its native UUID. Create an active isolated department with settings and its one active, activated admin profile. Start with no attendance or registration requests for this fixture. Do not run across MYT midnight. Run:

```powershell
node --env-file=supabase/poc/auth-v4/.env supabase/poc/auth-v4/run-batch-b-smoke.mjs yqljstuvhnzamgflnytr
```

Require exit 0 and `SUITE PASSED: phase1f_batch_b_smoke (31 assertions)`. The runner verifies registration, code-only authentication, personal MC detail, shared masking, own-only raw data, same-day edits, dashboard aggregates, deactivation and restoration with a fresh native session. Capture the printed fictional request ID. Before cleanup, retrieve the employee Auth UUID through the actor's exact request and reserved email, including partially provisioned requests. Follow Phase 1F.2's scoped FK cleanup and verify all 13 residue categories. Restore the redemption budget baseline only on an isolated disposable run.

### Disposable scheduler fallback (GitHub Actions, opt-in)

The workflow `.github/workflows/hadir-disposable-notifications.yml` targets only the disposable worker. It takes the same worker key as `x-hadir-worker-key` and uses the disposable project key as `apikey`. The runner needs neither a service-role credential nor a VAPID private key. The repository guard, default-branch guard, and missing-by-default enable variable keep the feature branch inert. There is no checkout, webhook receiver, externally controlled URL, repository token permission, or redirect following.

Local verification uses `node --test supabase/tests/notification_scheduler.test.mjs`. All eight scheduler tests and actionlint passed. The tests run the workflow's actual inline script against mocked responses without any credentials or network calls. The worker, migration, and frontend API contract are unchanged by the scheduler.

GitHub polls at minutes 02, 07, ..., 57 hourly. The database owns the MYT clock and department settings. The 15-minute enqueue window catches ordinary missed or late ticks. An outage beyond that window can skip an event, and old queued work expires under the worker's 45-minute delivery window. One repository concurrency group prevents overlapping scheduled and manual runs without canceling an active run. One run makes at most four sequential batches of 12 with a per-request timeout and a five-minute job limit. Deduplication and claim fencing remain in Postgres. The workflow can report worker invocation and finalization counts independently of browser delivery. GitHub can delay or drop scheduled events. [GitHub scheduling and default-branch rules](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

After separate permission to enable live delivery:

1. Confirm the organizer permits the automation under the event's onboarding rules and get repository administrator approval. The public competition listing requires the repository and a live link and does not specify GitHub Actions policy. The default branch observed during preparation was `main`. [Competition listing](https://hackathon.ilmu.ai/competitions/2)
2. In GitHub **Settings > Environments**, create `hadir-disposable-notifications` and restrict deployment branches to `main`. Add environment secrets `HADIR_DISPOSABLE_WORKER_KEY` (the existing disposable Edge worker key) and `HADIR_DISPOSABLE_SUPABASE_API_KEY` (the disposable publishable or legacy anon key). Transfer from the approved private secret source directly into GitHub Secrets. Keep values out of shell arguments, logs, files and repository variables. Leave the Supabase Cron job absent and the unused Vault entries idle.
3. Review and merge the workflow to `main`. Then set repository Actions variable `HADIR_DISPOSABLE_SCHEDULER_ENABLED` to lowercase `true`. Run **HADIR disposable notifications > Run workflow** on `main`, inspect the aggregate result, and confirm a subsequent scheduled invocation. Previously verified worker authentication and transport results are documented above. For real device acceptance, use a consenting fictional browser subscription.
4. To pause, set the enable variable to `false` or remove it and wait for an in-flight run to finish. Observe the queue and remove only approved fixtures.

Worker policy: poll once per minute, enqueue within 15 minutes of each MYT schedule, and permit delivery within 45 minutes on the same MYT day. Each claim leases a row for two minutes and allows up to three attempts. Safe DNS failures and explicit retryable HTTP responses use 2/5 minute minimum delays. An abandoned claim or ambiguous connection outcome fails closed. HTTP 404/410 disables the subscribed endpoint without deleting its history. The Edge worker rechecks eligibility after DNS and directly before creating the encrypted request. A committed eligibility change after that recheck cannot recall an in-flight push. Outbound delivery uses checked IPv4 A answers, a pinned literal IP, provider TLS identity and Host, and zero redirects. Confirm the hosted runtime can connect using this transport before enabling scheduling.
