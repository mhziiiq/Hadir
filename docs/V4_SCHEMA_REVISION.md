# HADIR Phase 1E.2 — Existing V4 Database Schema Revision

**Date:** 5 December 2026 · **Branch:** `feature/backend` @ `3fa6126` (base) · **Status:** Local SQL revisions only. Not committed, not pushed, nothing deployed. Both hosted projects untouched.

---

## 1. Migration files modified

| File | Change class |
|---|---|
| [0001_extensions_and_helpers.sql](../supabase/migrations/20261205135941_0001_extensions_and_helpers.sql) | REVISED — `hadir_internal` schema (OD-12); helpers moved & renamed (`my_today`, `mix_valid`, `working_days_valid`); schema USAGE revoked from client roles |
| [0002_create_departments.sql](../supabase/migrations/20261205135946_0002_create_departments.sql) | UNCHANGED (already V4-compliant) |
| [0003_create_profiles.sql](../supabase/migrations/20261205135951_0003_create_profiles.sql) | REVISED — provider_email replaces email; activated_at; index; lifecycle |
| [0004_create_settings.sql](../supabase/migrations/20261205135956_0004_create_settings.sql) | REVISED — 09:30 default; updated_by + composite FK; OD-2 bootstrap order |
| [0005_create_attendance.sql](../supabase/migrations/20261205140001_0005_create_attendance.sql) | MINIMAL — helper reference path only (`public.hadir_mix_valid` → `hadir_internal.mix_valid`) |
| [0006_create_notification_log.sql](../supabase/migrations/20261205140006_0006_create_notification_log.sql) | REVISED — provider_id removed (OD-3); subscription changes deferred to 1E.3 (documented interim state) |
| [0007_rls_lockdown.sql](../supabase/migrations/20261205140011_0007_rls_lockdown.sql) | UNCHANGED (5-table lockdown still valid; 7-table extension lands with new tables in 1E.3/1E.5) |
| [0008_rls_policies.sql](../supabase/migrations/20261205142855_0008_rls_policies.sql) | COMPATIBILITY — the six authorisation helpers moved to `hadir_internal` (OD-12), all references updated; header notes V4 source and the deferred full redesign |

## 2. Before-and-after schema comparison

### profiles (0003)
| Aspect | Before (V3) | After (V4 / this phase) |
|---|---|---|
| Employee email | `email text NN UNIQUE`, lowercase-trimmed CHECK | **`provider_email text NULL`** — synthetic internal identity only (OD-7); partial UNIQUE (`WHERE provider_email IS NOT NULL`); format CHECK (`@internal.hadir.example` suffix, lower-trimmed); never employee-facing, never in shared projections |
| Registration | email mandatory | **name-only** (name NN trimmed; duplicates allowed — no unique on name) |
| Activation | — | **`activated_at timestamptz NULL`** — set once on first code redemption; immutability via trusted redemption path (no client UPDATE policies; RPC-only writes) |
| Indexes | `profiles_user_dept_uq` only | + **`profiles_dept_active_idx (department_id, is_active)`** (V4 §07) |
| Unchanged | user_id PK FK auth.users RESTRICT; department FK RESTRICT; role CHECK; is_active; deactivation-consistency CHECK; composite unique (user_id, department_id) | same |

### settings (0004)
| Aspect | Before | After |
|---|---|---|
| followup_time default | `'09:00'` | **`'09:30'`** (V4 §06) |
| updated_by | — | **`updated_by uuid NN`** + composite FK `(updated_by, department_id) → profiles` (same-department actor) |
| Bootstrap | unspecified | **OD-2 order documented**: departments → first admin profile → settings → activate department; departments stay inactive until settings exist; trusted provisioning function enforces order |
| Unchanged | PK/FK 1:1; working-days helper CHECK; schedule-order CHECK; reminders_enabled; MYT times | same |

### notification_log (0006)
| Aspect | Before | After (interim) |
|---|---|---|
| provider_id | `text NULL` (email-era) | **removed (OD-3)** |
| subscription_id | — | **deferred to 1E.3** (cannot reference push_subscriptions before it exists — dependency documented in-file) |
| dedup key | (dept, recipient, date, type) | unchanged interim; **1E.3 replaces with (subscription_id, date, type)** |
| Unchanged | recipient composite FK; type/state CHECKs; attempts≥0; sent⟺sent_at; delivery index; server-only posture | same |

### 0001 / 0008 (helpers)
| Aspect | Before | After |
|---|---|---|
| Helper location | `public` schema, `hadir_*` names, PostgREST-discoverable (grants revoked but visible) | **`hadir_internal` schema (OD-12)** — invisible to the Data API (only `public`/`graphql_public` are exposed schemas); renamed `my_today`, `mix_valid`, `working_days_valid`; USAGE revoked from client roles |
| 0008 helpers | `public.hadir_auth_uid`, `…department_id`, `…role`, `…profile`, `…department`, `…admin` (6 SECURITY DEFINER, search_path='') | same functions in `hadir_internal`, all 27 references updated; V4 source header; full policy redesign (masked projections, OD-1/OD-4) explicitly deferred to 1E.5 |

### 0005 attendance — dependency-only change
`public.hadir_mix_valid` → `hadir_internal.mix_valid` (line 53). Everything else already V4-compliant (one record per user/MYT date, six statuses, no Pending, Mix/leave validation, submitted/updated/updated_by integrity, same-department actor composite FK, transfer-prohibition note). Same-day-only mutation and no-historical-edit enforcement remain application-layer (no UPDATE policies exist; RPC design in 1F).

## 3. Exact column, constraint and index changes

**Added:** `profiles.provider_email text NULL` (+ `profiles_provider_email_format` CHECK, + partial `profiles_provider_email_uq` index); `profiles.activated_at timestamptz NULL`; `profiles_dept_active_idx (department_id, is_active)`; `settings.updated_by uuid NN` (+ `settings_fk_updated_by` composite FK).
**Removed:** `profiles.email` (and its UNIQUE + format CHECK); `notification_log.provider_id`.
**Changed:** `settings.followup_time` default 09:00 → 09:30; helper schema/name moves as above.
**Unchanged:** departments (0002) entirely; attendance (0005) except helper path; 0007 lockdown; all CHECK/UNIQUE/FK structures not listed above.

## 4. Approved OD decisions implemented

- **OD-1:** (denominator eligibility) — implemented at policy/reporting layer in **1E.5** (schema stores `activated_at`; policies will require `activated_at IS NOT NULL`). Noted, not yet in SQL.
- **OD-2:** settings `updated_by` NN + admin-profile-first bootstrap order — **implemented** (0004 FK + documented order).
- **OD-3:** `provider_id` removed — **implemented** (0006).
- **OD-4:** own-department visibility — **1E.5** (policy change; current 0008 departments policy still shows all active departments — flagged as the known interim gap).
- **OD-7:** synthetic `UUID@internal.hadir.example` — **implemented** (0003 format CHECK; uniqueness by construction + partial unique index; never projected — projection rules land with 1E.5 views).
- **OD-11:** 8-char Crockford Base32 codes — **1E.3** (storage: `code_hash` is length-agnostic; generation is Edge-Function layer).
- **OD-12:** `hadir_internal` schema — **implemented** (0001, 0008).

## 5. Dependencies deferred to Phase 1E.3–1E.7

| Deferred item | Phase | Reason |
|---|---|---|
| `activation_codes` table (incl. `claim_id`, partial unique one-live-code, attempts) | 1E.3 | new table after profiles |
| `push_subscriptions` table (+ endpoint unique, `(subscription_id, user_id)` FK target index) | 1E.3 | new table |
| notification_log `subscription_id` + per-subscription dedup + consistency FK; retire interim recipient dedup | 1E.3 | depends on push_subscriptions existing |
| 0007 lockdown extension to 7 tables | 1E.3 | new tables must exist |
| Full RLS redesign: masked projection, OD-4 department scoping, OD-1 activated-gating in policies | 1E.5 | policy layer after schema complete |
| Test-suite updates (1B/1C revisions + phase1e suite) | 1E.6 | after schema+policies |
| Static re-validation, deployment checkpoint, commit | 1E.7 | final |

**Migration-ordering guarantee:** the sequence remains executable from an empty database — no migration references a table before it exists (0004's composite FK targets 0003's profiles; 0005/0006 target 0002/0003; 0008's helpers target 0003's profiles; the deferred 1E.3 tables come after their dependencies). No security control was removed to resolve dependencies — the only "downgrades" are the documented interim notification_log constraints, which are *weaker than final* but identical in security posture (server-only table either way).

## 6. Security implications

- **Positive:** provider_email is internal-only (format-enforced, never projected — the shared-projection masking lands in 1E.5, and the audit already forbids raw exposure); settings actor integrity is now structural (composite FK); helpers are Data-API-invisible (OD-12), removing the PostgREST-discovery surface; unchanged: RLS enabled + deny-by-default, zero client mutation policies, notification_log client-invisible.
- **Interim gaps (known, tracked):** 0008's `attendance_select_dept_admin` still grants raw department attendance reads (the CRITICAL privacy leak from the audit) — **removed in 1E.5**, not silently kept; departments policy still shows all active departments (OD-4 fix in 1E.5); `activated_at`-based gating not yet in policies (1E.5).
- **Recursion/ownership unchanged:** helpers remain owner-owned SECURITY DEFINER with `search_path=''`; moving schema does not affect the owner-bypass recursion prevention (re-tested in 1E.6).

## 7. Static validation results

**Static (performed):**
- Grammar: all 8 revised migrations parse individually OK (pglast / libpg_query); sequential in-order parse with auth/public/hadir_internal/tests stubs **OK**.
- Semantic lint: 14/14 targeted checks pass (schema creation, helper renames/moves, provider_email nullability/uniqueness, activated_at, 09:30, updated_by composite FK, 0005 helper path, provider_id removal*, 0008 moves, no `hador_` stragglers, no BOM). *One checker false-positive resolved: "provider" appears only in a comment.
- FK compatibility & ordering: verified by sequential parse + manual dependency review (§5).
- No duplicate constraints/indexes introduced (unique names throughout; PK/unique indexes not duplicated).

**NOT performed:** actual PostgreSQL execution. CHECK function calls in search_path-less contexts, SECURITY DEFINER behaviour after schema moves, and RLS evaluation remain runtime-unverified until Phase 2 hosted deployment (approved) or 1E.6 test execution. Static checks do not prove runtime compatibility.

**Existing test compatibility (static review):** `phase1b_acceptance.sql` requires updates (fixtures insert `email` — now `provider_email`; notification dedup interim key unchanged so §3.2 still passes; settings tests unaffected except default). `phase1c_rls_acceptance.sql` helper references (`public.hadir_*`) will fail against the moved helpers — **both suites are revised in Phase 1E.6**, per plan; they are currently *incompatible by design* with the revised schema and must not be run against it until then.

## 8. Remaining blockers

1. **1E.5 dependency:** the raw admin attendance policy (privacy leak) remains until the masked-projection redesign — highest-priority follow-up.
2. **1E.6 dependency:** existing test suites are stale against the revised schema (documented above) — not runnable until revised.
3. **OD-6 (admin sign-in method)** still open for Phase 1F; OD-9 (named MC visibility) open for Phase 2/3; OD-11 code-length *generation* is Edge-Function layer (1F), schema-side length-agnostic.
4. No new unresolved decisions were silently assumed; any new findings will be reported (none this phase).

## 9. Updated migration execution order

```
0001 hadir_internal schema + helpers          (revised)
0002 departments                               (unchanged)
0003 profiles (V4: provider_email, activated_at, index)  (revised)
0004 settings (V4: 09:30, updated_by composite FK)      (revised)
0005 attendance (helper path only)             (minimal change)
0006 notification_log (interim; provider_id removed)    (revised)
0007 RLS lockdown (5 tables; unchanged)        (unchanged)
0008 RLS policies (helpers in hadir_internal)  (compatibility change)
--- Phase 1E.3 (next) ---
0009 activation_codes
0010 push_subscriptions
0011 notification_log subscription rework (column, dedup key, consistency FK)
0012 RLS lockdown extension (7 tables)
--- Phase 1E.5 ---
0013 RLS policy redesign (masked projection, OD-1/OD-4)
--- fixture (never in production chain) ---
seed_fictional.sql (separate file)
```

Each step depends only on predecessors; empty-database executability maintained (§5).

## 10. Recommended next steps

1. **Phase 1E.3:** new migrations for `activation_codes` (claim_id, partial unique, attempts ≥ 0, issuer/target same-department composite FKs) and `push_subscriptions` (+ notification_log subscription rework + 0007-style lockdown for the new tables).
2. **Phase 1E.5:** full RLS redesign — masked department projection, OD-4 scoping, OD-1 activated-gating, removal of the raw admin attendance policy (the CRITICAL leak).
3. **Phase 1E.6:** revise 1B/1C suites + author `phase1e_v4_acceptance.sql`.
4. **Phase 1E.7:** re-validate statically, re-verify `migration list --remote` is still empty, then commit (approval required) — preserving V3 history (normal commits, no force-push).
