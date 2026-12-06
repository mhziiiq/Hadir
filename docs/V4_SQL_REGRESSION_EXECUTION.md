# HADIR Phase 2A.3A — Catalog Verification & SQL Regression Preparation

**Date:** 6 December 2026 · **Status:** Preparation only. No remote writes, no fixtures, no auth users, no migration/privilege changes, no commits. New `hadirsk` key preserved; previous-credential invalidation still **unconfirmed** (recorded as a hard gate for any execution that introduces test users/fixtures).

---

## 1. Credential requirement (B) — status

- Previous credential invalidation: **STILL UNCONFIRMED** — flagged, not waived. The 2A.2B deployment proceeded under its own explicit authorisation; this preparation phase introduces **nothing** to the remote database (read-only scripts prepared, nothing executed).
- Gate going forward: **no test users or fixtures may be inserted (i.e. 1C and 1E suites may not execute) until the user confirms the previous credential has been invalidated.** The catalog script and the 1B suite insert no auth users; the 1B suite still inserts table fixtures (rolled back) — see §3 execution gating.

## 2. Service-role finding (C) — recorded

- F-1 recorded in [docs/V4_MIGRATION_EXECUTION.md](V4_MIGRATION_EXECUTION.md) §9 and the test plan: the PostgREST `service_role` connection lacks SELECT/EXECUTE on HADIR objects (our grants target `authenticated` by design).
- **Recorded as a Phase 1F implementation dependency** — trusted backend functions will define their actual service-role needs; **no unrestricted SELECT/EXECUTE grants**; future grants must be least-privilege and driven by the real requirements of the Edge Functions/RPCs (e.g. EXECUTE on specific trusted functions; targeted table access only where the trusted function cannot be SECURITY DEFINER).
- No grants or migrations were modified during this preparation.

## 3. Consolidated catalog verification script (D) — prepared

**File:** [supabase/tests/phase2a_catalog_verification.sql](../supabase/tests/phase2a_catalog_verification.sql)

Read-only (catalog SELECTs only), 17 labelled verification sections (V1–V17), each with an explicit EXPECT comment for manual review:

| # | Verifies |
|---|---|
| V1/V1b | 7 tables + masked view exist |
| V2 | RLS enabled on all 7 (force_rls = false) |
| V3 | Exact 5-policy inventory |
| V4 | `attendance_select_dept_admin` ABSENT (raw-admin leak removed) |
| V5/V5b | `hadir_internal` schema + 11 functions |
| V6 | Ownership (postgres) + SECURITY DEFINER flags (8 helpers + 2 definer RPCs = true; invoker RPCs + 3 pure helpers = false) |
| V7 | `search_path = ''` on exactly the 10 definer functions |
| V8 | EXECUTE only for `authenticated` on the 13 granted functions; no anon/public/service_role rows |
| V9 | Authenticated profile column privileges = exactly 8 columns |
| V10 | `provider_email` NOT client-readable (0 grants) |
| V11 | Zero client privileges on the 3 sensitive tables |
| V17 | Zero PUBLIC privileges on all 7 HADIR tables |
| V12 | Composite FKs (7 composite + singles, definitions printed) |
| V13 | Both activation partial uniques (one-live + outstanding-digest) |
| V14 | Active-only endpoint unique |
| V15 | Per-subscription notification dedup |
| V16 | `security_invoker=true` reloptions on the view |

Not relying on object existence or anon probes — this is direct catalog inspection.

## 4. SQL regression suite review (E)

| Property | 1B | 1C | 1E |
|---|---|---|---|
| Fictional fixtures only | ✅ (`.example`/`.fiction`/synthetic internal emails; fixed 2000-dates) | ✅ | ✅ (incl. duplicate names, `.fiction` endpoints) |
| Explicit transaction | ✅ `begin;` … `rollback;` | ✅ | ✅ |
| Rollback of all fixtures | ✅ (single wrapping transaction; temp capture table is transaction-local) | ✅ | ✅ |
| Meaningful assertion failures | ✅ `expect_fail` (SQLSTATE + constraint name via GET STACKED DIAGNOSTICS) / `expect` raise `TEST FAILED: <label>` with details | ✅ | ✅ |
| Role/session restoration | n/a (no role switching) | ✅ `reset role;` before rollback | ✅ `reset role;` ×2 |
| psql meta-commands | ✅ none | ✅ none | ✅ none |
| No persistent object modification | ✅ (temp table only; `tests` schema + functions created **inside the transaction** → rolled back) | ✅ | ✅ |
| Persistent Auth users | ✅ none created (fixtures rolled back) | ✅ | ✅ |
| Explicit success result | ⚠️ see below | ⚠️ | ⚠️ |

**One genuine gap found and fixed this phase (without removing any assertion): the suites had NO explicit success marker.** If every assertion passes, the run ends silently at `rollback;`. SQL Editor users would see "Success. No rows returned" with no confirmation that assertions actually ran. **Fix:** appended a final sentinel to each suite:

```sql
-- Explicit success marker: reaching this SELECT proves every assertion passed
select 'SUITE PASSED: phaseXX — all assertions completed' as result;
rollback;
```

(The `create or replace function` statements are DDL-in-transaction (fully supported in PostgreSQL) and roll back cleanly; `tests` schema likewise. The 1B temp table is temp-by-definition.)

**SQL Editor compatibility — one documented limitation (not a blocker):** the suites rely on **role simulation** (`set local role authenticated` + `set_config('request.jwt.claims', …, true)`). Both are transaction-local, which is exactly what our single wrapping transaction provides — **but this requires the SQL Editor to execute the whole script as ONE unit.** The Supabase SQL Editor runs a pasted script as a single batch; if any tooling splits it per-statement, `SET LOCAL` semantics break. Recommendation: execute via the SQL Editor's full-script Run (default behaviour), or via psql (`-f`) which guarantees it. **1B has no role switching at all** — it is fully Editor-safe.

## 5. Manual execution instructions (F)

**Order: catalog verification → 1B → 1C → 1E.**

| Step | File (local path) | Method | Expected success | On failure |
|---|---|---|---|---|
| 1 | `C:\Users\TUF GAMING\Desktop\Codethon Projects\2026\Hadir\supabase\tests\phase2a_catalog_verification.sql` | Paste full file into Hadir-Auth-PoC SQL Editor → Run | Every section matches its `-- EXPECT:` comment; final line "CATALOG VERIFICATION COMPLETE" | Note the V-number whose result deviates; capture the section output; do NOT change anything — report the deviation |
| 2 | `...\supabase\tests\phase1b_acceptance.sql` | Same (single batch Run) | Final output: `SUITE PASSED: phase1b — all assertions completed` (then rollback, "no rows returned"-style completion) | An error `TEST FAILED: <label> …` names the exact assertion; capture full error incl. SQLSTATE/constraint |
| 3 | `...\supabase\tests\phase1c_rls_acceptance.sql` | Same — **requires whole-script single-batch execution** (SET LOCAL) | `SUITE PASSED: phase1c — all assertions completed` | Same capture procedure; check `reset role` was reached |
| 4 | `...\supabase\tests\phase1e_v4_acceptance.sql` | Same requirement | `SUITE PASSED: phase1e — all assertions completed` | Same |

**Gating before steps 2–4 (per B):** steps 2–4 insert fictional fixtures (1B: table rows only; 1C/1E: table rows + transaction-rolled-back `auth.users` rows). **Do not execute 1C/1E until previous-credential invalidation is confirmed.** 1B inserts no auth users; its execution is a judgement call for the user (fixtures are table-only and rolled back, but it IS a remote write within the transaction — recommend awaiting the same confirmation for uniformity).

## 6. Failure-handling strategy (G) — confirmed procedure

1. Identify the exact failed assertion from the `TEST FAILED: <label>` message (label maps to the D/E/P series).
2. Triage: **fixture defect** (wrong expectation/data in the test) vs **database defect** (schema/RLS behaviour deviates from V4) — the label + SQLSTATE + constraint name distinguish these (e.g. 23514 vs unexpected zero rows).
3. Capture SQLSTATE + sanitised details; no credentials/tokens appear in suite output by construction.
4. Verify rollback: after a failed run, re-run the catalog script (or `select count(*) from public.profiles` → 0 rows) to confirm zero residue.
5. Preserve all valid assertions — fix only the defective one.
6. **Never modify applied migrations** (16 are applied on the disposable project) — confirmed schema defects get **forward corrective migrations** (0017+), reviewed and approved first.
7. No migration-history reset/repair without explicit approval (disposable project: `migration repair` or dashboard reset are the recovery options, both requiring approval).
8. If a failure stems from a *test* assumption that contradicted runtime reality, the suite file may be corrected (it is not an applied migration), with the change documented.

## 7. Remaining blockers

| ID | Blocker | Gate for |
|---|---|---|
| B-1 | **Previous credential invalidation unconfirmed** | Executing 1C/1E suites (auth-user fixtures) — and recommended for 1B too |
| B-2 | Catalog script + suites require manual SQL-Editor/psql execution (no local SQL tooling) | All of §5 |
| B-3 | (Carried) service_role grant gap — Phase 1F dependency, least-privilege design required | Phase 1F only |

## 8. Update to docs/V4_RUNTIME_TEST_PLAN.md

Appended this phase's preparation results (below) — the plan's §"2A.3 readiness" is now: catalog script prepared, suites audited + success-sentinels added, execution gated on B-1.

---

# Phase 2A.3A Addendum — V7 False Negative Resolved

**Date:** 6 December 2026 09:18 · **Status:** verification-script defect corrected; **no database defect; no migration required.**

## Diagnostic evidence

The consolidated catalog verification executed successfully with **19/20 PASS**. The single failure (V7) claimed all 10 SECURITY DEFINER functions were missing an explicitly empty `search_path`. A separate read-only PostgreSQL diagnostic confirmed the functions are correct:

| Function property | Confirmed value (all 10 definer functions) |
|---|---|
| `security_definer` | `true` |
| `raw_configuration` (pg_proc.proconfig) | `["search_path=""]"]` — value-quoted empty form |
| configured search_path | `""` (empty) |

## Root cause — catalog representation mismatch (script defect)

The V7 predicate tested only `proconfig = 'search_path='`. PostgreSQL stores an empty `search_path` in `pg_proc.proconfig` in **either** representation depending on the DDL path that created the function:

- `'search_path='` (unquoted empty)
- `'search_path=""'` (value-quoted empty)

The deployed migrations created the functions via the CLI's migration runner, which normalises to the value-quoted form — the predicate matched nothing → **false negative**. The database was correct all along.

## Correction applied (`supabase/tests/phase2a_catalog_verification.sql`)

1. The `funcs` CTE's `empty_search_path` predicate now accepts **both valid empty representations**: `o in ('search_path=', 'search_path=""')`.
2. **Rejection behaviour preserved:** NULL, missing, and any non-empty `search_path` configuration still FAIL V7 — a definer function with `search_path=public,pg_catalog` or with no proconfig entry does not match either accepted form.
3. All 10 expected SECURITY DEFINER functions are still verified **individually** (the V7 count predicate requires exactly 10 `empty_search_path` among the 16 relevant functions, zero definer functions missing it, and zero non-definer functions carrying it — unchanged).
4. All 20 verification checks and the computed summary row preserved; single-statement, read-only, no hardcoded PASS — all re-validated statically (grammar + structure).

## Reconciled result

**Manually reconciled catalog verification: 20/20 PASS** (19 automated + V7 confirmed correct by direct diagnostic evidence). The final automated rerun of the corrected script is **pending** manual SQL Editor execution.

**No new migration, no changes to the 16 deployed migrations, no function or privilege alterations, no remote execution, no commits. Previous-credential invalidation remains a hard gate before any fixture-based testing.**

---

# Phase 2A.3B Update — Catalog 20/20 PASS; 1B Helper-Reference Defect Corrected

**Date:** 6 December 2026 09:23 · **Status:** all three regression suites corrected locally; ready for manual execution. No migrations touched; no database objects/privileges changed; no remote execution; no commits.

## Catalog verification: final automated result

**20/20 PASS** (total 20, passed 20, failed 0) — the corrected V7 predicate ran clean. All 16 deployed migrations remain intact.

## Phase 1B runtime failure — root cause

First suite execution failed at line 103: `ERROR 42883: function public.hadir_mix_valid(text[]) does not exist`.

**Root cause (confirmed against the deployed catalog and migration 0001):** the Phase 1E.2 schema revision moved and renamed the validator helpers — final signatures: `hador_internal.my_today()`, `hador_internal.mix_valid(mix_status text[])`, `hador_internal.working_days_valid(days smallint[])` — with **identical argument types and semantics** to the V3 forms (verified by extracting all `create or replace function` signatures from migrations 0001–0016). The Phase 1E.7 suite revision converted the *policy-helper* references but missed the standalone validator calls in 1B (a test-side defect; the database was correct — as independently confirmed by the 20/20 catalog run).

## Corrections applied (test files only)

| Suite | Defect | Correction |
|---|---|---|
| 1B | 15 obsolete `public.hadir_mix_valid` / `public.hadir_working_days_valid` calls (V3 names/schemas) | Mapped to `hadir_internal.mix_valid` / `hadir_internal.working_days_valid` (signatures verified identical before applying — no behavioural difference, so no assertion semantics changed) |
| 1C | 2 `expect_fail` string payloads inserting into `profiles (…, email, …)` with `@hadir.example` values | Payloads must be schema-valid so the **privilege** denial (42501) fires — a nonexistent column would fail at parse-analysis with 42703 instead. Columns changed to the V4 set (`provider_email`, synthetic `@internal.hadir.example` values). The *assertion* is unchanged: INSERT by employee/anon must be denied (42501) |
| 1E | none found | already V4-clean |

## Comprehensive schema-to-test audit (all 15 dimensions)

Cross-referenced every object, column list, constraint/index name, SQLSTATE expectation and fixture order against the schema produced by migrations 0001–0016:

- **Function calls:** all resolve (no unknown calls in any suite).
- **Insert column lists:** all V4-valid (`provider_email`, `activated_at` in fixtures; settings inserts carry `updated_by`; notification inserts carry `subscription_id`).
- **Constraint names in expect_fail:** all exist — the three activation/endpoint "unknown constraint" audit hits were **index** names (partial uniques), which is exactly what GET STACKED DIAGNOSTICS reports for unique-index violations; all three verified defined in 0009/0010/0013.
- **provider_id:** absent everywhere.
- **Fixture dependency order:** correct in all suites (departments → auth.users → profiles → settings → subscriptions → notifications/attendance).
- **Role simulation:** `set local role` + transaction-local `request.jwt.claims`; success markers and final `rollback;` preserved.
- **Assertion preservation:** **no assertions weakened, removed, or re-pointed to easier expectations** — 1B remains 45 assertions, 1C 61, 1E 66; the only changes are name/schema mappings with verified-identical behaviour and schema-valid denial payloads.

## Audit results per suite

| Suite | Assertions (orig → revised) | Obsolete refs found | Fixture defects found | Corrections |
|---|---|---|---|---|
| 1B | 45 → 45 | 15 helper calls | 0 | helper mapping (same semantics) |
| 1C | 61 → 61 | 0 function refs | 2 schema-invalid denial payloads | payload columns/values |
| 1E | 66 → 66 | 0 | 0 | none |

## Remaining runtime uncertainties (beyond grammar/audit)

- 42501-before-42703 ordering for the corrected denial payloads (privilege check at parse-analysis vs execution) — expected but unproven until execution.
- RLS policy expression evaluation under `set local role authenticated` with the simulated JWT GUC (the F-2 design-level caveat: policy expressions *should* execute with owner privileges; if runtime disagrees, the narrow documented fix is USAGE/EXECUTE grants on `hadir_internal` — a Phase 1F decision, not a test change).
- GET STACKED DIAGNOSTICS constraint-name reporting for index-backed uniques (expected: index name).
- Suite execution remains gated on **previous-credential invalidation** (hard gate, unchanged).

---

# Phase 2A.3B Addendum — F-2 Private-Schema Permission Failure Investigation

**Date:** 6 December 2026 09:30 · **Confirmed runtime:** migrations 16/16; catalog 20/20; **Phase 1B 45/45 PASS**; post-suite rollback verified (nine fixture counts zero). Phase 1C failed at line 168: `42501 permission denied for schema hadir_internal`.

## Root cause analysis

**Active role at line 168:** `authenticated` (`set local role authenticated` at line 137; the failing assertion is the "helper current_department_id works" test).

**Privilege inventory (migrations, verified):**
- Schema USAGE: 0001 and 0014 both **revoke** `usage on schema hadir_internal` from `anon, authenticated` (deliberate: Data-API invisibility). **No USAGE grant exists for any role.**
- Function EXECUTE: 0008/0014 **grant** `execute` on all 8 authorisation helpers to `authenticated`.
- In PostgreSQL, EXECUTE is insufficient without **USAGE on the containing schema** — hence 42501 on direct invocation. This is the previously documented F-2 runtime uncertainty, now confirmed.

**Affected direct invocations under simulated roles:**
- 1C: 6 assertions (lines 168–176, 308) — helper "no-recursion"/behaviour probes.
- 1B: none (owner-role calls only — **this is why 1B passed 45/45**).
- 1E: none directly, **but 26 RPC-call assertions depend on 5 public invoker RPCs** (0015) that internally call `hadir_internal` helpers **as the caller** (SECURITY INVOKER semantics) — these may hit the same 42501 → potential Scenario B.

**Are the direct invocations testing supported behaviour?** The 1C helper probes test **internal implementation details** (helper return values), not the V4 API surface — the application never calls helpers directly; it goes through policies and the 5 RPCs. However, the *invoker RPCs* are supported behaviour and are the real risk.

## Diagnostic script (deliverable)

[supabase/tests/phase2a_f2_diagnostic.sql](../supabase/tests/phase2a_f2_diagnostic.sql) — transactional (rolls back), fictional fixtures, simulated JWT, D1–D8 probes with per-probe error capture (plpgsql `tests.try` helper — never aborts the run), consolidated results table **and a computed verdict row** (not hardcoded):

| Probe | What it tests | Scenario A expected | Scenario B expected |
|---|---|---|---|
| D1 | direct helper call under authenticated | FAIL 42501 | FAIL 42501 |
| D2 | departments SELECT through actual RLS policy | PASS (1 row) | permission FAIL |
| D3 | profiles SELECT (own) through policy | PASS (1 row) | permission FAIL |
| D4 | attendance SELECT (own) through policy | PASS (1 row) | permission FAIL |
| D5 | cross-department invisibility | PASS (0 rows) | PASS (0 rows) |
| D6 | deactivated-user denial | PASS (0 rows) | PASS (0 rows) |
| D7 | **public invoker RPC under authenticated** (the critical probe — RPCs call helpers as the caller) | PASS (rows) | permission FAIL |
| D8 | anon EXECUTE denied | PASS (42501) | PASS (42501) |

**Verdict rule (computed in-script):** D1 fails + D2/D3/D4/D7 pass → **Scenario A**; any of D2/D3/D4/D7 failing 42501 → **Scenario B**.

## Recommended correction per scenario

**Scenario A (only direct calls fail):** test-side correction — replace the 6 1C helper-probe assertions with equivalent *behavioural* coverage through the actual RLS paths (own-department count, own-profile count, own-attendance count, cross-dept zero rows, deactivated zero rows — several already exist in 1C/1E). The helper semantics (department resolution, eligibility) remain covered *indirectly* by every policy-driven assertion: if the helpers were broken, those SELECTs would return wrong counts. No security coverage is lost; no privilege changes.

**Scenario B (policies/RPCs also fail):** forward-only **migration 0017 design (prepared, NOT created)**:
```sql
-- 0017 (DESIGN ONLY - not created, not applied)
grant usage on schema hadir_internal to authenticated;
-- Nothing else. EXECUTE already granted on exactly the 8 helpers (0008/0014);
-- the 3 pure validators and view remain ungranted; anon gets nothing;
-- hadir_internal stays absent from api.schemas (Data-API-invisible).
```
This is **minimum-necessary**: USAGE only lets authenticated *resolve* names it already has EXECUTE on; it exposes no data (helpers return only caller-derived booleans/uuids) and does NOT expose the schema through the Data API (PostgREST exposes only `public`). No broad EXECUTE grants; RLS and sensitive-table restrictions untouched. Note: SECURITY DEFINER RPCs (`personal_attendance`, `department_directory`) run as owner and are unaffected either way — the grant only matters for the 3 invoker RPCs and policy expressions if the engine requires caller-side USAGE.

**Decision is deliberately deferred to the diagnostic outcome** — Scenario A requires no database change at all.

---

# Phase 2A.3B Addendum 2 — Diagnostic Result-Capture Defect Fixed (v3)

**Date:** 6 December 2026 09:37 · **Status:** diagnostic infrastructure defect corrected; D1–D8 probes and security expectations unchanged; no application privileges touched.

## Root cause (diagnostic infrastructure, not application)

`tests.try` (SECURITY INVOKER) executed its result-capture `insert into diag_results` **under the simulated role** — but the temp table is owned by postgres and had no INSERT grant → `42501 permission denied for table diag_results`. The probe never ran; the failure masqueraded as an application permission failure.

## v3 corrections

1. **Recorder/probe separation:** `tests.try` (invoker, unchanged privilege semantics — executes probes *with the simulated caller's privileges*, NOT converted to SECURITY DEFINER) now returns the outcome via an OUT parameter; a tiny **`tests.record` SECURITY DEFINER** function (search_path pinned to `pg_temp, tests`) performs only the INSERT, as owner. Probes are never executed by the definer function.
2. **`pg_temp.diag_results`** qualified everywhere.
3. **Temporary-table privileges only** (`grant select, insert on pg_temp.diag_results to authenticated, anon`) — granted **before** any role switch, expiring with the session (nothing permanent; no application schema touched).
4. **Infrastructure errors can no longer be mistaken for application failures:** the recorder's failure would abort the run (distinct from probe outcomes); unexpected probe outcomes (wrong row counts, non-42501 errors) route the verdict to **INCONCLUSIVE** rather than Scenario A/B.
5. **Verdict precedence fixed:** Scenario B (D2/D3/D4/D7 42501) is checked *first*, Scenario A requires D1-42501 *and zero failures across D2–D7*, D8 misbehaviour → INCONCLUSIVE, unexpected outcomes → INCONCLUSIVE, D1-not-failing → INCONCLUSIVE.
6. All grants audited: tests schema USAGE, try/become/record EXECUTE (authenticated+anon), temp-table INSERT+SELECT — all diagnostic-scoped; final aggregation runs as owner; rollback final.

Script: [supabase/tests/phase2a_f2_diagnostic.sql](../supabase/tests/phase2a_f2_diagnostic.sql) — grammar-validated; all 10 requirements verified by static checks.

---

# Phase 2A.3B Resolution — F-2 Closed as Scenario A (Test-Side Defect)

**Date:** 6 December 2026 09:40 · **Runtime verdict (computed by the corrected v3 diagnostic):** `SCENARIO A: only direct helper calls fail; policies and RPCs work. Test-side correction only.`

## Runtime evidence

- D1 (direct helper call under authenticated): FAIL 42501 — **denied as intended** (schema USAGE revoked by design).
- D2–D4 (own-department / own-profile / own-attendance SELECT **through the actual RLS policies**): PASS — **policies evaluate correctly without any client schema USAGE**, confirming the design-level F-2 claim at runtime.
- D5/D6 (cross-department and deactivated-user denials): PASS.
- D7 (**public invoker RPC under authenticated** — the critical probe): PASS — supported RPCs work without USAGE.
- D8 (anon EXECUTE denial): PASS (denied as designed).

## Decision

- Private-schema lockdown **preserved**; **no USAGE grant** on `hadir_internal`; **migration 0017 is unnecessary** based on this evidence and is **not created**; all 16 deployed migrations preserved.
- F-2 closed as a **test-side compatibility defect**, subject to full regression + SDK verification.

## Phase 1C correction (applied)

The six direct helper probes (previously lines 168–176 and 308) were replaced:

| Removed (unsupported direct invocation) | Replacement (application-level) |
|---|---|
| `hador_current_department_id() = DQSF` | settings row IS DQSF + exactly one department (DQSF) visible — proves department resolution through the actual policy |
| `hador_current_role() = 'employee'` | directory RPC role-count basis (employee not in admin-roster basis); plus owner-level block below |
| `hador_is_active_profile() is true` | covered by section 7 (deactivated user: zero rows) + owner-level block |
| `hador_is_active_department() is true` | covered by sections 1.5/1.6 + owner-level block |
| `hador_is_active_admin() is false` (employee) | owner-level block + section 5/1 asymmetry |
| `hador_is_active_department() is false` (LEGF) | zero rows across every policy-scoped table for LEGF member (behavioural) |

**New explicit security assertions (3):** authenticated and LEGF-member users **cannot directly invoke** private helpers (expect_fail 42501) — the lockdown itself is now asserted, not assumed.

**New owner-level section (12):** the helpers' *return-value semantics* (the original probes' intent) are verified under the **postgres owner role** with simulated JWT claims (dept resolution, employee role, active profile, active department, admin=false, eligible=true/false, LEGF false, deactivated false) — explicitly labelled as **owner-level checks, not client permission proof**.

**No duplicated assertions; count went 61 → 72** (+3 direct-invocation denials, +7 owner-level semantic checks, +1 behavioural dept-eligibility; the 6 removed probes were superseded by equivalents, not padded).

## Remaining verification

- Full 1B/1C/1E regression execution (1B already 45/45; 1C/1E pending).
- SDK integration verification (PostgREST-level) — pending.
- Credential gate unchanged (previous-credential invalidation before further fixture-based execution).

---

# Phase 1C Runtime Failure Investigation — Directory Assertion Defect Corrected

**Date:** 6 December 2026 09:44 · **Failure:** `TEST FAILED: helper semantics (role=employee) via RPC: employee NOT in own-dept admin roster count basis` (P0001 assertion failure — not a permission or function-resolution error).

## A. Exact assertion analysis

- **Assertion:** `count(department_directory() where role='admin') = 0 OR count(department_directory()) = 1`, run as authenticated Aisyah (44444444-…, DQSF employee).
- **Expected by the (faulty) assertion:** either no admins visible or a single row.
- **Actual (fixture + RPC):** directory returns 4 rows — Amir (admin), Nadia (admin), Aisyah (employee), Daniel (employee). Farah excluded (deactivated). So `admin-count=2` and `total=4` → both OR branches false → assertion failed.
- **Introduced during:** the Scenario-A correction (it was one of the replacement assertions).

## B. V4 directory contract (cross-referenced)

`department_directory()` in 0015: visibility filter is `department = own AND eligible AND (member activated OR caller is eligible-admin)` — **role does not restrict visibility**. docs/API_CONTRACT.md and V4_PRIVACY_PROJECTIONS.md agree: employees see **eligible co-members including administrators**; admins additionally see inactive/unactivated members; neither sees other departments; provider_email never returned. Phase 1E's directory assertions (E10: employee=5 eligible incl. admins; E14: admin=7 full roster) confirm this contract. **An employee is NOT excluded from seeing their own department's admins.**

## C. Defect classification

**1 — Incorrect assertion expectation.** The RPC implementation, fixtures, and simulated JWT are all correct; my replacement assertion encoded a wrong mental model (admin-invisibility) contradicting the V4 contract and the RPC I wrote in 0015. Not a database defect.

## D. Audit of every Scenario-A-revision assertion (17 checked)

All other new/modified assertions verified correct against fixtures and contracts: 2 direct-invocation denials (42501), LEGF denial, dept-resolution pair, LEGF behavioural zero-rows, directory count≥1, and the 9 owner-level helper-semantics checks. **One defect found — the failing one.** The 1E suite was cross-checked and matches the contract (no changes).

## E. Correction applied

The faulty single assertion is replaced by **five membership-visibility assertions** based on the actual contract and specific fixture identities (not just aggregates):

1. exactly 4 eligible DQSF members visible (incl. admins);
2. admins ARE visible to eligible employees (count=2);
3. specific identities (Amir, Nadia, Aisyah, Daniel) each visible;
4. deactivated Farah NOT visible;
5. FINF members (Balan, Chong) NOT visible (cross-department isolation).

Employee/admin distinction, cross-department isolation, inactive-member restriction and private-schema lockdown all preserved (the admin/employee distinction remains proven by E14-style full-roster access asymmetry in section 5, and the owner-level role checks).

**Revised count: 72 → 76 assertions** (1 incorrect assertion replaced by 5 contract-accurate ones).

**No database defect discovered — migrations untouched; no 0017; no privilege changes.** Rollback and success markers preserved; grammar validated.

---

# Phase 2A.3B Addendum — Directory Runtime Diagnostic Prepared (evidence-only)

**Date:** 6 December 2026 09:47 · **Trigger:** the corrected 1C failed again on `directory (employee view): exactly the 4 eligible DQSF members incl. admins` — the static prediction (4 rows) was contradicted at runtime. Per instruction: **no further expectation changes until runtime evidence exists; no classification as test-side vs database defect.**

**Diagnostic:** [supabase/tests/phase2a_directory_diagnostic.sql](../supabase/tests/phase2a_directory_diagnostic.sql)

- Fixtures copied **verbatim** from phase1c (departments/auth.users/profiles/settings/attendance, same order).
- **Owner-level evidence (B1):** all DQSF profiles with full lifecycle columns, DQSF activation status, per-member eligibility (owner-level helper calls), and the **deployed `department_directory()` prosrc** from the catalog.
- **Employee context (B2):** current_user, session_user, auth.uid(), jwt claims, every returned row (identity-tagged), total/admin/employee counts, per-identity visibility (Amir, Nadia, Aisyah-self, Daniel, Farah, FINF pair, Gopal).
- **Admin comparison (B3):** same captures as Amir, incl. Farah and FINF visibility.
- **No assertions anywhere** — the script records actuals only; a single consolidated grid prints all evidence; explicit rollback; recorder is the only SECURITY DEFINER object (INSERT-only, search_path pinned); all application probes run with the simulated caller's privileges; temp-table grants issued before role switching.
- Grammar-validated; no permanent objects; no privilege changes; nothing executed remotely; credential gate unchanged.

---

# Phase 2A — Confirmed Directory RPC Defect; Migration 0017 Prepared (NOT deployed)

**Date:** 6 December 2026 09:54 · **Status:** genuine application defect confirmed by runtime evidence; forward-only corrective migration prepared locally for review; NOT deployed.

## A. Confirmed runtime evidence (directory diagnostic)

Employee (Aisyah, authenticated, correct auth.uid()): directory returned **5 rows** (2 admins, 3 employees) including **deactivated Farah**; FINF/LEGF excluded (0). Admin (Amir): 5 rows including Farah. Expected employee count: 4. **Classification: genuine RPC implementation defect** (not a test defect).

## B. Root cause

Deployed `department_directory()` employee branch: `(p.activated_at IS NOT NULL OR hadir_internal.hadir_is_eligible_admin())` — checks **historical activation** but omits **current profile activity**. Previously-activated-then-deactivated members (Farah: `activated_at=now(), is_active=false`) leak into the employee roster.

## C. Migration 0017 (prepared: [20261206015559_0017_fix_department_directory_eligibility.sql](../supabase/migrations/20261206015559_0017_fix_department_directory_eligibility.sql))

`create or replace function public.department_directory()` with the corrected predicate:
```sql
and (
  hadir_internal.hadir_is_eligible_admin()
  or (p.is_active and p.activated_at is not null)
)
```
Verified against the V4 contract (§08 + API_CONTRACT + PRIVACY_PROJECTIONS): employees see **eligible** (active AND activated) co-members incl. admins; admins see the full roster. Preserved: signature, return columns (no provider_email), SECURITY DEFINER, STABLE, `search_path=''`, fully qualified refs, caller eligibility, department isolation, admin full-roster visibility, ownership and EXECUTE grants (`create or replace` preserves grants; no grant/revoke statements in the migration). Migrations 0001–0016 untouched.

## D. Related RPC audit (all five read RPCs)

| RPC | Verdict |
|---|---|
| v_department_attendance (view; feeds department_attendance + summary) | **OK** — `p.is_active AND p.activated_at IS NOT NULL` (both checked) |
| department_attendance(date) / department_attendance_summary() | **OK** — filter via the correct view |
| department_attendance_history(from,to,granularity) | **OK** — counts attendance records by department only; **historical retention of deactivated members' records is intended** (V4: history remains) — not a roster query |
| personal_attendance(from,to) | **OK** — caller-own rows + caller eligibility; a deactivated caller loses access while their records remain in department history |
| **department_directory()** | **DEFECT — fixed by 0017** (only defect found) |

## E. B1.4 investigation (owner-level eligibility reported false for all)

**Diagnostic infrastructure behaviour, not an application defect.** The B1.4 subqueries called `hador_is_eligible()` under the **owner role with no JWT claims configured** (the diagnostic never called `become()` for the per-member checks) — `auth.uid()` resolved to NULL → `exists(...)` = false for every member. Proof it's infrastructural: the authenticated B2 runs returned directory rows (the helpers evaluate TRUE under a genuine eligible JWT). No production helper changes made or needed.

## F. Regression verification plan (1C extended; 1E validated as-is)

1C additions (76 → **82 assertions**): new fixture **Intan Fiction** (DQSF, active but **unactivated**); employee-view assertions now distinguish the three lifecycle states (active+activated visible; active-unactivated excluded; deactivated-previously-activated excluded) plus FINF/LEGF isolation; **admin-view directory assertions added** (full roster = 6 incl. Intan + Farah; cross-dept excluded); admin profile counts updated 5→6 (Intan), second-admin identical-data count updated; all preserved expectations from the prior revision retained (4 eligible, admins visible, caller visible, Farah excluded, FINF excluded).

1E: verified **unchanged and valid under 0017** (E10=5, E14=7, E19=0 — its Farah fixture is unactivated rather than deactivated, and its Gopal deactivated member is already excluded pre-0017 only by the unactivated filter… now also by activity — count unchanged).

## G. Deployment & verification sequence (pending approval)

1. `npx supabase db push --remote=yqljstuvhnzamgflnytr` (17 migrations; dry-run first).
2. Catalog re-verification (0017 changes `department_directory` prosrc only).
3. Re-run 1C (expect `SUITE PASSED: phase1c` with 82 assertions) and 1E.
4. SDK verification of the corrected directory contract.
5. Credential gate unchanged; 0017 deployment requires explicit approval.

---

# Phase 2A — Consolidated Remaining Defects: 1C Assertion + F-2 Reopened (inlining)

**Date:** 6 December 2026 10:10 · **Status:** 0017 deployed and runtime-verified (employee 4 / admin 5; Farah excluded from employee view, retained for admin; cross-dept isolation passes) — **do not modify**. Two NEW separate failures under investigation; no corrections applied yet.

## A. Phase 1C failure — `FINF admin raw attendance = own rows only`

- **Failing assertion:** `count(public.attendance) = 1` with caller = Balan (FINF admin, `55555555-…`, `set local role authenticated` + become(Balan)).
- **Fixture facts:** the only FINF attendance row in 1C belongs to **Chong** (`66666666-…`, WOO, 2000-01-01). **Balan has no attendance row.** The 1E.7 revision relabelled this assertion "own rows only" (per the 0014 policy) but left the stale count `= 1` from the V3 dept-wide-policy era.
- **Static hypothesis (to be confirmed by runtime evidence, not inferred):** actual = 0 rows (own-rows policy + Balan has no row). The diagnostic's A-series captures the actual count, identities, caller context, and the deployed policy expression (A.5 reads `pg_get_expr` from the catalog).

## B. Phase 1E failure — `42501 permission denied for schema hadir_internal` **during inlining** — F-2 reopened

- **Root cause analysis:** `department_attendance()` is a **SQL, STABLE, SECURITY INVOKER** function. PostgreSQL **inlines** SQL function bodies into the caller's query; after inlining, the `hador_internal` references (`hadir_current_department_id()`, `hadir_is_eligible()`, `my_today()`) execute **as the caller** — which holds EXECUTE (granted 0008/0014) but **not USAGE on the schema** (revoked 0001/0014) → 42501.
- **Why the F-2 Scenario-A diagnostic missed it:** D7 tested `department_directory()` — a **SECURITY DEFINER** function (never inlined; runs as owner). D2–D4 were direct table SELECTs (policy expressions evaluate with owner privileges — no caller USAGE needed). **The three invoker RPCs referencing helpers were never probed.** Scenario A was correct for what it tested; its scope was incomplete. The 1E suite is the first execution of those RPCs under an authenticated role.
- Affected RPCs (all three invoker + SQL + helper references): `department_attendance()`, `department_attendance_summary()` (both also query the `security_invoker` view), `department_attendance_history()`. Unaffected: `personal_attendance()`, `department_directory()` (SECURITY DEFINER — run as owner; 0017-verified working).

## D. Candidate correction options (evaluated; NOT implemented)

| Option | Mechanism | Security implications | Feasibility |
|---|---|---|---|
| **A — Prevent inlining** | `set cost = <large>` (e.g. 10000) on the three invoker RPCs; SQL functions above the inlining cost threshold execute as genuine function calls under the caller but with the function's own privilege context for referenced objects — callers still need EXECUTE on the function only, not USAGE on helper schemas referenced inside | Minimal surface change: helpers stay non-USEable, no new grants; behaviour identical; RLS/policies untouched; risk: cost-based planner behaviour is an implementation detail (documented but indirect); inlining also affects performance (negligible here) | **High** — single forward migration, no grants |
| **B — Narrow USAGE + EXECUTE grants** | `grant usage on schema hadir_internal to authenticated;` (+ confirm EXECUTE incl. `my_today()`) | USAGE lets authenticated *resolve* all schema objects (metadata-visible via catalogs, though Data API does not expose the schema); EXECUTE already limited to the 8 helpers + would need `my_today()` added (currently NOT granted to authenticated — an additional grant); does not expose data (helpers return caller-derived values) but widens the attack surface (any future helper becomes callable if EXECUTE granted) | **High** — one migration; the documented 0017-design fallback |
| **C — Convert the three RPCs to SECURITY DEFINER** | Definer runs as owner (like directory/personal); explicit caller-eligibility checks already present in the WHERE clauses | Removes caller-privilege dependency entirely; BUT the shared attendance RPCs then rely solely on their internal checks (belt-and-braces becomes the only brace — the invoker-RLS layer currently double-checks via the view); requires careful review that the `security_invoker` view still scopes correctly under definer (it would NOT — the view would run as owner and bypass RLS, so the RPC's explicit dept/eligibility WHERE becomes the sole enforcement) | **Medium** — needs the view-bypass analysis; larger blast radius |

**Smallest correction preserving V4 privacy guarantees: Option A** (no new privileges, no exposure change; the explicit eligibility/department WHERE clauses continue to scope output, and the underlying view's RLS still applies to the caller). Option B is the fallback if the runtime evidence shows inlining cannot be prevented reliably. **No implementation until the runtime evidence is reviewed** (per instruction).

## E. Consolidated diagnostic (ready)

[supabase/tests/phase2a_remaining_rpc_rls_diagnostic.sql](../supabase/tests/phase2a_remaining_rpc_rls_diagnostic.sql) — grammar-validated, transactional with rollback, fictional fixtures (superset covering 1C + 1E contexts incl. Intan and duplicate-name Aisyah), probes under simulated caller privileges (invoker `try_text`), INSERT-only definer recorder, single final grid, no assertions:

- **A-series:** 1C assertion evidence — Balan's context (current_user/auth.uid), actual raw attendance rows+identities+count, FINF fixture rows (owner view), deployed policy expression.
- **C-series:** all five RPCs × six caller contexts (eligible employee / eligible admin / other-dept admin / deactivated / unactivated / anon) with row dumps (verifying masking: no leave codes or timestamps in shared output; cross-dept isolation) or captured SQLSTATE+message.
- **B-series:** inlining evidence — `department_attendance` proconfig (search_path absent for invoker), `prosecdef` (0 = invoker), `my_today()` EXECUTE grants (expect none for authenticated — confirming the B-option gap).

**Awaiting manual runtime evidence before proposing migration 0018.** Boundaries: 0001–0017 untouched, no 0018, no regression-expectation changes, no privilege changes, no remote execution, no commits.

---

# Phase 2A — Consolidated Diagnostic SQL Correction

**Date:** 6 December 2026 10:17 · **Failure:** `42703 column "user_id" does not exist` at the first A.4 record (line 133).

## Exact root cause

A **duplicate A.4 record block missing its FROM clause** — `(select coalesce(string_agg(user_id || ' @ ' || date || ' = ' || status, ' @@ '), '<none>'))` with **no `from public.attendance`** — a leftover from an interrupted edit (the correct owner-view A.4 with FROM and the FINF filter follows it after `reset role`). Aggregates referencing `user_id`/`date`/`status` with no relation → 42703. The Balan-context version was also redundant (its data appears in A.2 under the RLS probe).

## Full-script audit (beyond line 136)

| Dimension | Method | Result |
|---|---|---|
| Missing FROM clauses | parse-tree scan of all 38 SELECT nodes + per-record-block analysis | **1 defect (the duplicate A.4)** — B.1 flagged then verified false-positive (comma-joined `from pg_proc p, unnest(...)`); fixed by removal |
| Column references vs deployed schema | per-FROM-alias bare-column scan against migration-derived schema | NONE (all resolve) |
| RPC signatures | nesting-aware argument counting for all 21 call sites | all correct (0/0/3/2/0 args; initial "BAD" flags were regex truncation at nested `my_today()` parens — verified OK) |
| Aggregates/casts | `count(*)::text`, `string_agg` argument forms | valid |
| Role-switch/JWT sequencing | event-order scan | A.1–A.3 under Balan → `reset role` → A.4 owner → A.5 catalog; C-contexts each re-`become`; correct after the removal |
| Recorder/temp permissions | grants precede first role switch; recorder is the only definer object | correct |
| Dynamic SQL | only inside `tests.try_text` (invoker) — 44 `$p$` probe payloads | correct |
| Fixture references | all UUIDs/names match the fixture block | correct |

**Corrections applied: exactly one** — removal of the defective duplicate A.4 (preserving A.1–A.5, all 25 C-series and 3 B-series probes: 30 records total). All A/B/C-series coverage, independent error capture, consolidated grid and rollback preserved; grammar-validated.

**Note:** grammar validation could not catch this (unqualified column refs without FROM are grammar-valid until semantic analysis) — consistent with the documented validation limits.
