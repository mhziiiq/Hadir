# HADIR Phase 2A.1 — Disposable Database Runtime Test Environment Preparation

**Date:** 6 December 2026 · **Branch:** `feature/backend` @ `a0aa97d` (local = remote) · **Status:** Environment preparation only. Read-only inspection performed; **no remote writes, no migrations, no resets, no relinking, no commits.**

---

## 1. Repository checkpoint (verified)

| Item | Status |
|---|---|
| Branch | `feature/backend` |
| HEAD | `a0aa97dfa801fb66b094375e5b3de5bad8f19fc3` — local = `origin/feature/backend` ✅ |
| Working tree | Only pre-existing untracked items (2 PDFs, 4 one-off PoC diagnostics) — untouched |
| Original CLI link | `ynsmpkiylstbbpphwhqm` (Hadir) — unchanged ✅ |
| Original remote migration history | 16 local entries, **0 deployed** ✅ (re-verified this phase) |
| Migrations / suites | 16 SQL migrations + 3 regression suites present ✅ |
| CLI | 3.5.0 (npx), Node 24.12.0 |

Docs reviewed (committed at `a0aa97d`): V4_DATABASE_VERIFICATION, V4_RLS_SECURITY, V4_PRIVACY_PROJECTIONS, API_CONTRACT (read-RPC section).

## 2. Environment inventory

| Project | Ref | Role | Access |
|---|---|---|---|
| **Hadir** (original) | `ynsmpkiylstbbpphwhqm` | production candidate — **NEVER used for testing** | CLI-linked; **no remote writes permitted at any phase** |
| **Hadir-Auth-PoC** (disposable) | `yqljstuvhnzamgflnytr` | exclusive Phase 2A runtime target | service-role key + URL in git-ignored `supabase/poc/auth-v4/.env`; database password NOT available locally |

## 3. Credential rotation status — **BLOCKER (pending user confirmation)**

- The disposable project's service-role key was read by the coding agent during Phase 1D preflight (to verify the target project ref; values were never printed, logged, or committed, and the `.env` is git-ignored).
- **Rotation has NOT been confirmed.** The `.env` file has not changed since 5 Dec 23:12 (before the Phase 1D runtime tests).
- **Action required from the user before Phase 2A.2 reuses the credential:** in the Supabase dashboard for **Hadir-Auth-PoC** → Settings → API → **regenerate the service_role secret**, then update `SUPABASE_SERVICE_ROLE_KEY` in `supabase/poc/auth-v4/.env` (the URL and anon key need no change). Alternatively, confirm explicitly that the current key is accepted as-is for testing.
- Until then: **BLOCKER** — no privileged remote calls beyond the read-only inspection already performed this phase (which used the existing key solely for read-only auth-admin listing and PostgREST probes).

## 4. Original-project protection measures

1. Repository CLI link untouched (verified: `supabase/.temp/project-ref` = `ynsmpkiylstbbpphwhqm`).
2. **No `db push`, `migration repair`, `db reset`, or any remote mutation is ever run with the repository's linked target.** All Phase 2A commands use **`--remote=yqljstuvhnzamgflnytr`** or an isolated working directory (§6) — the linked project is never the implicit target.
3. Migration history on the original project re-verified empty before and after this phase.
4. Both projects are only ever accessed via scripts that load credentials from the git-ignored `.env` and print sanitised results only.

## 5. Disposable-project inspection results (read-only, sanitised)

| Check | Result |
|---|---|
| Target URL matches `yqljstuvhnzamgflnytr` | ✅ (verified without printing values) |
| Auth users | **0 remaining — clean** (Phase 1D cleanup held) |
| `public.poc_notes` / `public.poc_set_active` | ✅ **Absent** (both were API-exposed in Phase 1D; PostgREST now returns "not exposed/absent" for every probed name) |
| HADIR application tables (departments, profiles, attendance, settings, activation_codes, push_subscriptions, notification_log, v_department_attendance) | ✅ **None exist** (no migrations applied to this project) — no unexpected objects |
| Existing RLS policies / functions / views | None (no user objects detected via API probing) |
| Service key functional | ✅ (auth admin API reachable — read-only listUsers) |

**Not inspectable without the database password (dashboard-manual verification steps):**
- PostgreSQL version: dashboard → Hadir-Auth-PoC → Settings → Infrastructure → "Postgres version" (expect 15+; needed to confirm `security_invoker` view support from 0015).
- Installed extensions: SQL editor (read-only) → `select * from pg_extension order by extname;` (expect pgjwt etc.; none of ours require install).
- Data API configuration: Settings → API → "Exposed schemas" (expect `public` + `graphql_public` only — confirms `hadir_internal` is invisible).
- Auth provider config: Authentication → Providers (expect Email enabled, "Allow new users to sign up" **off**, anonymous sign-ins off).

## 6. Recommended isolated deployment method

**Primary (safest, no relinking): the installed CLI 3.5.0 supports per-command remote targeting.** Verified from actual `--help` output (not assumed):

```
npx supabase db push --remote=yqljstuvhnzamgflnytr [--dry-run]
```

- `--remote=<ref|branch|url>` targets an explicit project **without changing the linked project** — the repository's link to `ynsmpkiylstbbpphwhqm` stays intact.
- `--dry-run` prints the migrations that would be applied without applying them — mandatory first step (Phase 2A.2).
- Fallback (if `--remote=<ref>` auth fails, since project-level auth uses the stored access token): **Method 2 — isolated temporary working directory**: copy `supabase/` (config + migrations only) to a temp dir, run `npx supabase link --project-ref yqljstuvhnzamgflnytr` there (uses `SUPABASE_ACCESS_TOKEN`), then `db push --remote --dry-run`. The original repo is never relinked because linking happens in the temp copy only.
- Method 3 (direct PostgreSQL via connection string) is **not recommended** (requires handling the DB password; unnecessary given Methods 1–2).

## 7. Exact commands for Phase 2A.2–2A.4 (placeholders only — no secrets)

```powershell
# ===== 2A.2 — Migration deployment (BLOCKED on credential confirmation) =====
# Safety pre-check (original project — read-only):
npx supabase migration list --remote          # must show 0 deployed for ynsmpkiylstbbpphwhqm

# Dry run against the DISPOSABLE project (no writes):
npx supabase db push --remote=yqljstuvhnzamgflnytr --dry-run
# Expect: 16 migrations listed in order 0001→0016, "Would apply" summary.

# Actual deployment (ONLY after dry-run review + explicit approval):
npx supabase db push --remote=yqljstuvhnzamgflnytr
# Post-checks:
npx supabase migration list --remote=yqljstuvhnzamgflnytr   # 16 applied

# ===== 2A.3 — SQL regression suites (read-execute; each suite rolls back) =====
# Method: SQL editor (paste file contents, run) OR psql with the disposable
# project's connection string (dashboard → Settings → Database; user handles
# the password without agent access):
#   psql "<connection-string>" -f supabase/tests/phase1b_acceptance.sql
#   psql "<connection-string>" -f supabase/tests/phase1c_rls_acceptance.sql
#   psql "<connection-string>" -f supabase/tests/phase1e_v4_acceptance.sql
# Order: 1B -> 1C -> 1E. Fail-fast: any TEST FAILED exception aborts the run.
# Suites are transactional (begin ... rollback) — fixtures leave no residue.

# ===== 2A.4 — SDK integration + concurrency =====
# SDK: extend supabase/poc/auth-v4 patterns (run-rls-assert.mjs) with genuine
# sessions against the disposable project; assert HTTP-level behaviour.
# DB-level concurrency (T-series DB subset): two psql sessions, e.g.
#   session1: INSERT duplicate attendance  |  session2: same
#   -> exactly one succeeds (unique violation 23505 in the other)
# Activation redemption concurrency: DEFERRED to Phase 1F (requires the
# redemption function to exist) — distinguished per plan.

# ===== Recovery =====
# A failed db push aborts transactionally; re-run after fixing the failing
# migration file (in-place edit is still possible ONLY while 0 deployments
# exist on the ORIGINAL project; the disposable project's history can be
# corrected via `npx supabase migration repair --remote=yqljstuvhnzamgflnytr
# --status reverted <timestamp>` if needed, or the project can be reset from
# the dashboard (disposable only). No recovery path ever touches the
# original project.
```

## 8. Test execution order

1. Credential confirmation (§3 blocker).
2. Dashboard-manual verification of the four uninspectable items (§5).
3. `migration list --remote` safety check (original project).
4. `db push --dry-run --remote=yqljstuvhnzamgflnytr` → review output.
5. `db push --remote=yqljstuvhnzamgflnytr` (16 migrations).
6. Suites: 1B → 1C → 1E (fail-fast, transactional).
7. SDK integration tests (E-series semantics over PostgREST with real sessions).
8. DB-level concurrency subset (T-series DB): duplicate-insert race, one-live-code issuance race.
9. (Phase 1F, later) redemption concurrency with the trusted function.

## 9. Recovery strategy

- **Failed migration push:** Supabase migrations run transactionally per file; a failure leaves prior migrations applied and the failing one unapplied. Diagnose from the CLI error, fix the file (in-place edit still permitted while the *original* project has zero deployments), re-run `db push` (it resumes at the failed migration).
- **Bad state on the disposable project:** `migration repair --status reverted` (disposable ref only) or dashboard reset — the disposable project is expendable by design.
- **Suites:** self-rolling-back; a failed suite leaves no fixture residue.
- **Original project:** no recovery path is ever needed because no write path exists to it.

## 10. Remaining blockers

| ID | Blocker | Resolution |
|---|---|---|
| B-1 | **Credential rotation unconfirmed** (service-role key was agent-read in 1D) | User regenerates the key in the dashboard and updates `.env`, or explicitly accepts the current key |
| B-2 | Database password/connection string not held locally | Suites can run via SQL editor paste; psql path optional (user-managed) |
| B-3 | PG version, extensions, Data API config, auth-provider settings unverifiable without dashboard | 4 manual verification steps listed (§5) |

## 11. Go/no-go deployment checklist (Phase 2A.2 gate)

- [x] Branch/commit/remote verified (`a0aa97d`, synced)
- [x] Original link + empty migration history re-verified
- [x] 16 migrations + 3 suites present; all static validation current
- [x] Disposable project confirmed clean (0 users, no leftover objects, poc_* absent)
- [x] Deployment method verified against actual CLI capabilities (`--remote=<ref>`, `--dry-run`)
- [ ] **Credential rotation confirmed (B-1)** ← gate
- [ ] Dashboard verification of PG version ≥ 15, exposed schemas, signup disabled (B-3)
- [ ] Explicit user approval to execute `db push` on `yqljstuvhnzamgflnytr`

---

# Phase 2A.2A Update — Dashboard Confirmation, Credential Validation, Dry Run

**Date:** 6 December 2026 00:30 · **Status:** target verified + dry run executed. **No migrations applied.**

## Confirmed dashboard settings (user-verified, disposable project)

| Setting | Value | Impact |
|---|---|---|
| PostgreSQL version | **17.12** | ≥ 15 → `security_invoker` views (0015) supported; PG17 semantics for all constraints |
| pgcrypto 1.3 / uuid-ossp 1.1 | installed | not required by our migrations (gen_random_uuid is core) — no conflicts |
| pg_cron 1.6.4 / pg_net 0.20.4 | available, not installed | Phase 4 (Web Push cron) will need them; schema migrations unaffected |
| Data API exposed schemas | **public + graphql_public only** | `hadir_internal` invisible to PostgREST as designed (OD-12) ✅ |
| Public signup | disabled | matches migration-0001-era requirement; no public registration ✅ |
| Manual account linking | disabled | ✅ |
| Anonymous sign-ins | disabled | ✅ |
| Confirm email | enabled | compatible: `admin.createUser` with `email_confirm: true` (Phase 1D-proven flow) |
| Email provider | enabled | required for `generateLink` (session issuance path, Phase 1D-proven) |

## Credential validation results (Phase 2A.1 gate B-1)

7/7 PASS: target ref `yqljstuvhnzamgflnytr` ✅; modern `sb_secret_` format (key name `hadirsk`) ✅; SDK compatibility ✅ (read-only `listUsers` succeeded); **0 auth users remain** ✅; original CLI link `ynsmpkiylstbbpphwhqm` unchanged ✅; `.env` git-ignored ✅.
**Previous credential invalidation: awaiting user confirmation** (the new key works; whether the old key was invalidated by regeneration is a dashboard-side fact to confirm — not blocking migration testing, tracked below).

## Dry run (executed, sanitised verbatim output)

Command: `npx supabase db push --remote=yqljstuvhnzamgflnytr --dry-run`

```
Target: project yqljstuvhnzamgflnytr (not the linked project)
DRY RUN: migrations will *not* be pushed to the database.
Would push these migrations:
 • 20261205135941_0001_extensions_and_helpers.sql
 • 20261205135946_0002_create_departments.sql
 • 20261205135951_0003_create_profiles.sql
 • 20261205135956_0004_create_settings.sql
 • 20261205140001_0005_create_attendance.sql
 • 20261205140006_0006_create_notification_log.sql
 • 20261205140011_0007_rls_lockdown.sql
 • 20261205142855_0008_rls_policies.sql
 • 20261205154335_0009_create_activation_codes.sql
 • 20261205154340_0010_create_push_subscriptions.sql
 • 20261205154345_0011_notification_log_subscription_rework.sql
 • 20261205154350_0012_rls_lockdown_extension.sql
 • 20261205155019_0013_constraint_corrections.sql
 • 20261205155024_0014_rls_v4_redesign.sql
 • 20261205155029_0015_privacy_projections.sql
 • 20261205155801_0016_security_hardening.sql
(16 migrations; dryRun: true; seeds: []; roles: [])
```

**Dry-run verification:** target explicitly `yqljstuvhnzamgflnytr` ("not the linked project") ✅; exactly **16 migrations** in order **0001→0016** ✅; no unexpected files, no seeds, no roles, **no destructive operations** (CREATE/ALTER/GRANT/REVOKE/DROP of our own interim objects only) ✅; **zero migrations actually applied** — post-run `migration list --remote=yqljstuvhnzamgflnytr` still shows 16/0 deployed, and the original project's history is likewise unchanged (16/0) ✅.

**CLARIFICATION: dry-run success ≠ PostgreSQL execution success.** The dry run validates file inventory and ordering only. Actual DDL execution (constraint creation, partial indexes, view creation, policy SQLSTATEs) is proven only by the real push in Phase 2A.2B.

## Targeting method (verified, not assumed)

The installed CLI 3.5.0 help states verbatim: `--remote[=<ref|branch|url>] — Target a remote database: the linked project, or --remote=<ref|branch|url>`, and `db push` help adds `--dry-run — Print the migrations that would be applied, but don't actually apply them`. The executed dry run confirmed the target line: `Target: project yqljstuvhnzamgflnytr (not the linked project)` — unambiguous explicit targeting without relinking the repository (link remains `ynsmpkiylstbbpphwhqm`). The isolated-temp-directory fallback was unnecessary.

## Updated go/no-go checklist (Phase 2A.2B gate)

- [x] Branch/commit/remote verified (`a0aa97d`, synced)
- [x] 16 migrations + 3 suites present
- [x] Credential rotation validated (7/7)
- [x] Dashboard settings confirmed (PG 17.12, schemas, auth config)
- [x] Target unambiguously verified via dry run (16 migrations, correct order)
- [ ] **Explicit user approval to execute the real `db push` against `yqljstuvhnzamgflnytr`** ← remaining gate
- [ ] (non-blocking) Previous credential invalidation confirmation

**Proposed actual deployment command (Phase 2A.2B, after approval):**
```
npx supabase db push --remote=yqljstuvhnzamgflnytr
```
followed by verification: `npx supabase migration list --remote=yqljstuvhnzamgflnytr` (expect 16/16 deployed) and the read-only object inspection before suite execution.

---

# Phase 2A.2B Update — Deployment Executed (16/16 PASS)

**Date:** 6 December 2026 00:34 · **Status:** all 16 migrations applied to `yqljstuvhnzamgflnytr` with zero errors/warnings; original project untouched (0 deployed, link intact).

- Command: `npx supabase db push --remote=yqljstuvhnzamgflnytr --yes` (first attempt without `--yes` correctly blocked by the CLI's agent-run consent guard).
- History: disposable 16/16 applied; original 0/16.
- Object inventory verified read-only: 7 tables + masked view + 5 RPCs + all expected indexes (incl. both activation partial uniques and per-subscription dedup). `hadir_internal` present and Data-API-invisible.
- Runtime default-deny confirmed: anon RPC EXECUTE and table SELECT → 42501.
- **Finding F-1 (Phase 1F prep):** PostgREST service_role is denied on our tables/RPCs (grants target `authenticated` only) — a one-line forward-migration grant fixes it; not blocking 2A.3.
- Full report: `docs/V4_MIGRATION_EXECUTION.md` (includes manual SQL-editor catalog queries A–H for RLS/policy/grant/ownership verification).
- Next: Phase 2A.3 suite execution (1B → 1C → 1E), fail-fast, transactional.

---

# Phase 2A.3A Update — Preparation Complete

**Date:** 6 December 2026 00:44 · **Status:** preparation only; nothing executed remotely.

- **Catalog script prepared:** `supabase/tests/phase2a_catalog_verification.sql` — 17 labelled read-only sections (V1–V17) with explicit EXPECT comments; grammar-validated; write-keyword scan clean (all matches are catalog columns/comments).
- **Suites audited:** all three are fictional-only, single-transaction with rollback, no psql meta-commands, no persistent objects, no persistent auth users, meaningful assertion errors. **Gap found and fixed:** no explicit success marker — `SUITE PASSED: phaseXX` sentinel appended to each suite (no assertions removed).
- **SQL Editor compatibility:** 1B fully Editor-safe; 1C/1E require whole-script single-batch execution (SET LOCAL + transaction-local GUCs) — SQL Editor full-script Run or psql -f satisfy this; documented.
- **Credential gate honoured:** previous-credential invalidation still unconfirmed → 1C/1E execution (auth-user fixtures) blocked; 1B recommended to await the same confirmation for uniformity.
- **F-1 service_role limitation:** recorded as Phase 1F dependency (least-privilege, no unrestricted grants; no changes made).
- Full details: `docs/V4_SQL_REGRESSION_EXECUTION.md`.

---

# Phase 2A.3A Update — Catalog Verification 19/20 → 20/20 (V7 false negative resolved)

- Catalog script executed in the SQL Editor: **19/20 PASS**; V7 failed due to a **script-side catalog representation mismatch** (predicate expected `search_path=`; PostgreSQL stored the value-quoted empty form `search_path=""` for functions created via the CLI migration runner).
- Independent read-only diagnostic confirmed all 10 definer functions have `security_definer=true` and empty configured `search_path` — **database correct; no migration needed**.
- V7 predicate corrected to accept both valid empty forms while still rejecting NULL/missing/non-empty values; all 20 checks + summary preserved; re-validated statically.
- **Reconciled result: 20/20 PASS** (automated rerun of the corrected script pending manual execution).
- Credential gate unchanged: previous-credential invalidation still required before 1B/1C/1E suite execution.

---

# Phase 2A.3B Update

- Catalog verification final: **20/20 PASS**; 16 migrations intact.
- 1B first run failed on 15 obsolete `public.hadir_*` validator references (test-side defect; database correct). All three suites audited against the final schema (functions, columns, constraints/indexes, SQLSTATEs, fixture order) and corrected — **no assertions weakened or removed** (45/61/66 assertions preserved).
- Two 1C denial payloads made schema-valid (V4 columns) so 42501 privilege denial fires as intended.
- Suites ready for manual execution in order 1B → 1C → 1E, still gated on previous-credential invalidation.

---

# Phase 2A.3B Update — F-2 Investigation

- Confirmed: 1B 45/45 PASS with clean rollback; 1C failed on `42501 permission denied for schema hadir_internal` (line 168, role=authenticated) — the documented F-2 uncertainty, now runtime-confirmed for DIRECT helper calls.
- Root cause: EXECUTE grants exist but schema USAGE was revoked (0001/0014) and never granted — deliberate Data-API invisibility; direct authenticated calls need both.
- Risk: 1E's 26 RPC assertions (0015 invoker RPCs call helpers as the caller) may also fail → Scenario B.
- Diagnostic prepared: `supabase/tests/phase2a_f2_diagnostic.sql` (D1–D8, computed verdict, transactional rollback).
- Correction paths: Scenario A = test-side behavioural replacement (no privilege changes); Scenario B = migration 0017 design (USAGE-only grant) prepared for review, not created.
- Credential gate unchanged.

---

# Phase 2A.3B Final — F-2 Scenario A Confirmed

- Diagnostic verdict: **Scenario A** — direct helper invocation denied as intended; RLS policies and supported public RPCs work **without** schema USAGE.
- **No migration 0017; no privilege changes; lockdown preserved.**
- 1C corrected: 6 direct probes → behavioural policy/RPC equivalents + 3 explicit direct-invocation denial assertions + 7 owner-level helper-semantics checks (61 → 72 assertions; no padding).
- 1E audited: no private-schema assumptions. 1B untouched (45/45 passed).
- Pending: full regression execution + SDK verification; credential gate unchanged.

---

# Phase 2A Update — Directory RPC Defect Confirmed; 0017 Prepared

- Runtime diagnostic: employee directory = 5 rows (deactivated Farah included) vs expected 4 → **genuine RPC defect**; root cause = employee branch checks activation only, omits `is_active`.
- Migration **0017 prepared locally** (corrected predicate: admin OR (is_active AND activated_at)); all properties preserved (definer/stable/search_path/signature/grants). **Not deployed.**
- Related-RPC audit: only `department_directory` defective; history retention of deactivated members' records is intended behaviour.
- B1.4 false-eligibility explained: diagnostic ran owner-role helper calls without JWT claims (auth.uid() NULL) — infrastructure, not an application defect.
- 1C extended 76→82 assertions (new unactivated fixture Intan; three-state lifecycle coverage; admin directory assertions). 1E validated unchanged. Catalog script needs no change (prosrc content is not asserted).

---

# Phase 2A Update — 0017 Deployed to Disposable Project

- Mandatory preflight confirmed (incl. user confirmation of previous-credential invalidation); dry-run: exactly 1 pending; deployed with --yes: 17/17 applied, zero errors.
- Original project: 0 applied, link unchanged; no privilege/schema changes (create-or-replace only; service-role EXECUTE still denied as designed).
- Manual verification sequence prepared: catalog (20), directory diagnostic (employee 4 / admin 5, own fixtures), 1C (82 assertions; employee 4 / admin 6 with Intan), 1E (66), rollback checks.
- Awaiting manual regression execution.

---

# Phase 2A Update — Remaining Defects Under Investigation

- 0017 deployed & runtime-verified (employee 4 / admin 5; Farah excluded from employee view; isolation passes). Do-not-modify honoured.
- 1C failure: `FINF admin raw attendance = own rows only` — stale count (=1) from the V3 dept-wide era; Balan (FINF admin) owns no attendance row. Runtime evidence pending (A-series).
- 1E failure: 42501 for `hador_internal` **during SQL-function inlining** of `department_attendance()` — F-2 reopened: the Scenario-A diagnostic never probed invoker RPCs (D7 tested only the definer directory RPC). Three invoker RPCs affected.
- Correction options evaluated (A: prevent inlining via function cost — smallest; B: narrow USAGE+EXECUTE incl. my_today; C: convert to definer). No implementation until runtime evidence reviewed.
- Consolidated diagnostic prepared: `supabase/tests/phase2a_remaining_rpc_rls_diagnostic.sql` (A/B/C-series; five RPCs × six contexts; masking + isolation verification).
- Awaiting manual execution.
