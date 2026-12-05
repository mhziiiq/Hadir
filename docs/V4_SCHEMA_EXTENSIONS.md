# HADIR Phase 1E.3 — Activation Codes, Push Subscriptions, Notification Log

**Date:** 5 December 2026 · **Branch:** `feature/backend` @ `3fa6126` (base, uncommitted working tree) · **Status:** Local SQL only. Not committed, not deployed; hosted projects untouched; 1E.2 changes preserved.

---

## 1. New and modified migration files

| File | Type |
|---|---|
| [0009_create_activation_codes.sql](../supabase/migrations/20261205154335_0009_create_activation_codes.sql) | NEW |
| [0010_create_push_subscriptions.sql](../supabase/migrations/20261205154340_0010_create_push_subscriptions.sql) | NEW |
| [0011_notification_log_subscription_rework.sql](../supabase/migrations/20261205154345_0011_notification_log_subscription_rework.sql) | NEW (ALTERs 0006's table) |
| [0012_rls_lockdown_extension.sql](../supabase/migrations/20261205154350_0012_rls_lockdown_extension.sql) | NEW (extends 0007) |

Existing migrations 0001–0008: **unchanged this phase**. 0006 documented an interim state that 0011 now finalises (subscription rework was deferred by design; the `ALTER TABLE` approach is explicit, per the migration-ordering requirement).

## 2. Complete activation_codes schema

| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| activation_id | uuid | NN / gen_random_uuid() | PK |
| user_id | uuid | NN | composite FK (user_id, department_id) → profiles — **target** |
| department_id | uuid | NN | (part of composite FK) |
| created_by | uuid | NN | composite FK (created_by, department_id) → profiles — **issuer, same department** |
| code_hash | text | NN | HMAC-SHA256 digest; **no UNIQUE** (see req. 3) |
| created_at | timestamptz | NN / now() | |
| expires_at | timestamptz | NN / now()+24h | CHECK expires_at > created_at |
| claimed_at | timestamptz | NULL | claim commit timestamp |
| claim_id | uuid | NULL | one-time claim token (atomic claim) |
| used_at | timestamptz | NULL | successful redemption |
| revoked_at | timestamptz | NULL | invalidation |
| attempts | integer | NN / 0 | CHECK ≥ 0 (observability only) |

**CHECK `activation_codes_lifecycle`** — exactly one of: fresh (all four timestamps NULL) / claimed (claimed_at+claim_id set, not used/revoked) / used (terminal; must have been claimed; not revoked) / revoked (terminal; not used). Used and revoked are terminal-exclusive; claim precedes use.

**Indexes:** partial unique `activation_codes_one_live_uq ON (user_id) WHERE used_at IS NULL AND revoked_at IS NULL` (one outstanding code per employee — column-state predicate, **no now()**); `(user_id, created_at)` (V4 §07); non-unique `code_hash` (lookup).

**Security requirements 1–7 implemented/documented:**
1. ✅ Partial-index predicate uses only column state.
2. ✅ Retirement-before-replacement: the trusted issuance function revokes prior unused codes first; the partial unique makes duplicate live codes impossible even under concurrency.
3. ✅ `code_hash` has **no UNIQUE constraint** — active-code lookup is keyed by (user, lifecycle state), not digest alone, so digest collisions cannot create ambiguous lookup.
4. ✅ Lifecycle CHECK (above) defines consistent claimed/used/revoked states.
5. ✅ Ambiguous-failure rule documented in-file and in the claim transaction: failed session issuance after claim **never re-arms** the code (no path clears used_at/claim_id; admin reissue is the recovery).
6. ✅ Zero client access: no policies, PUBLIC+anon+authenticated revoked (0012).
7. ✅ `attempts` documented as observability only; invalid-code rate limiting happens at the trusted endpoint (Edge Function, per source and target) — Phase 1F.
8. ✅ No redemption endpoint implemented.

**Future atomic-claim transaction & concurrency tests (documented in 0009):** claim-commit before external Auth calls (`SELECT … FOR UPDATE` → `UPDATE … SET claimed_at, claim_id` → COMMIT), finalisation keyed by `claim_id` (idempotent), session-revocation compensation on finalisation failure; tests T1 (two parallel redemptions → one session), T2 (two parallel issuances → one live code), T3 (redemption vs deactivation race).

## 3. Complete push_subscriptions schema

| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| subscription_id | uuid | NN / gen_random_uuid() | PK |
| user_id | uuid | NN | FK → profiles(user_id) RESTRICT |
| endpoint | text | NN | **UNIQUE** (global) |
| p256dh | text | NN | sensitive |
| auth | text | NN | sensitive |
| is_active | boolean | NN / true | false on logout/removal/invalid endpoint |
| created_at | timestamptz | NN / now() | |
| updated_at | timestamptz | NN / now() | |

**Indexes:** `endpoint` UNIQUE; `(subscription_id, user_id)` UNIQUE (FK target for notification_log owner consistency); `(user_id, is_active)` (active-subscription lookup, V4 §07).

**Ownership rules:** endpoint reassignment is never client-side — the trusted subscribe function deactivates the existing row and creates a new one; historical notification_log rows keep the **old** subscription reference (ownership never silently reassigned). Cross-user access/mutation structurally impossible via the API (zero policies/grants; trusted function verifies `auth.uid() = user_id`). Endpoint validation and SSRF-prevention requirements for Phase 4 documented in-file (HTTPS + allow-listed push-service host pattern; server fetches only the declared endpoint via the Web Push library; no redirects; response not parsed into app state).

## 4. Complete notification_log schema (final, after 0011)

| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| notification_id | uuid | NN / gen_random_uuid() | PK |
| department_id | uuid | NN | FK departments RESTRICT |
| recipient_id | uuid | NN | composite FK (recipient_id, department_id) → profiles |
| **subscription_id** | uuid | **NN** | composite FK **(subscription_id, recipient_id) → push_subscriptions(subscription_id, user_id)** — owner consistency |
| date | date | NN | MYT date |
| notification_type | text | NN | CHECK (reminder, followup, summary) — unchanged |
| delivery_state | text | NN / 'queued' | CHECK (queued, sending, sent, failed, skipped) — unchanged |
| attempts | integer | NN / 0 | CHECK ≥ 0 — unchanged |
| sent_at | timestamptz | NULL | CHECK sent ⟺ sent_at — unchanged |
| created_at / updated_at | timestamptz | NN / now() | |

**Deduplication:** UNIQUE **(subscription_id, date, notification_type)** — per-device; multiple subscriptions of one employee receive independent rows. The interim recipient-based key (0006) is dropped explicitly in 0011. `provider_id` removed since 0006 (OD-3); no email-era dependencies remain.

**Delivery-state transition contract (documented in 0011, enforced by the Phase-4 worker):** queued→sending (atomic claim); sending→sent|failed|skipped; failed→sending (bounded retry, attempts+1); sent, skipped terminal; no path back to queued. Stale `sending` claims recovered via the `(date, delivery_state, updated_at)` index sweep. Retry/concurrent-worker requirements (atomic claim UPDATE, bounded retries, pre-send recheck of recipient/subscription/department active state, 410 → deactivate + skip, best-effort delivery) documented — **worker not implemented**.

## 5. Migration ordering (executable from empty database)

```
0001 hadir_internal + helpers
0002 departments
0003 profiles (V4)
0004 settings (V4)
0005 attendance
0006 notification_log (interim)
0007 RLS lockdown (5 tables)
0008 RLS policies + helper moves (grants SELECT on 4 readable tables)
0009 activation_codes        <- FKs target 0003 profiles ✅
0010 push_subscriptions      <- FK targets 0003 profiles ✅
0011 notification_log rework <- FK targets 0010 (unique subscription_id,user_id) ✅
                              <- drops 0006's interim dedup before adding new ✅
0012 RLS lockdown extension  <- runs LAST, after 0008's grants: revokes ONLY the
                               two new tables (does NOT undo 0008's SELECT grants)
```

No forward references; the subscription FK required a later ALTER TABLE (0011) and this is explicit. No existing control was removed for ordering: 0012 deliberately limits its revokes to the new tables; 0007/0008 remain intact.

## 6. Static validation results

**Static (performed, 12-migration set):**
- Grammar: **12/12 parse** individually; **sequential in-order parse OK** (with stubs for auth/public/hadir_internal/tests and all table shapes).
- Semantic: 17/17 targeted checks pass — target/issuer composite FKs, 24h default, lifecycle CHECK, partial unique without `now()`, no UNIQUE on code_hash, endpoint/sub-owner/active indexes, `subscription_id` NN + owner composite FK, dedup-key replacement, provider_id absence, 0012 RLS×2 + new-tables-only revokes + no policy creation. (One checker false-positive resolved: "plaintext code" appears only in a comment saying plaintext is never stored.)
- Dependency order: verified by sequential parse + manual FK target review (§5).
- Composite FK validity: all composite FKs reference existing unique constraints (`profiles_user_dept_uq`; `push_subscriptions_sub_owner_uq`).
- RLS enablement on all seven tables: 0007 (5) + 0012 (2) — verified by script (2 `enable row level security` statements in 0012).
- Grants/revocations: PUBLIC + anon + authenticated revoked on both new tables; no grants added anywhere this phase.

**NOT performed:** PostgreSQL runtime execution — CHECK constraint behaviour, partial-index semantics under concurrency, composite-FK enforcement and RLS evaluation are runtime-unverified until Phase 2/1E.6.

**Test-suite changes required (later phases, recorded):** 1B §3.2 (notification dedup — new key; fixtures need subscription rows); 1B/1C fixtures need `provider_email` (1E.2 change); 1C helper references (moved to `hadir_internal`); new 1E.6 cases: activation lifecycle CHECK matrix, one-live-code, claim/used state machine, subscription endpoint rebinding, per-device dedup, owner-consistency rejection.

## 7. Security implications

- **Deny-by-default on new sensitive tables:** activation_codes and push_subscriptions have RLS enabled, zero policies, zero grants — digest and subscription secrets cannot be read or written by any client role (requirement B.6, C.2/C.3). Only service-role (Edge Functions/cron) and the owner can touch them.
- **Structural consistency:** same-department issuer/target (composite FK); notification recipient = subscription owner (composite FK); department binding preserved end-to-end.
- **No weakened controls:** 0008's scoped SELECT grants untouched; the interim→final notification_log change strictly tightens (dedup granularity per-device; same columns plus subscription_id).
- **Known interim gaps (tracked for 1E.5/1F):** OD-4 department scoping and masked projections (incl. **OD-9: mask MC as On Leave in shared views** — recorded per this phase's decisions, implemented in the 1E.5 projections; own records keep full detail); OD-6 admin native email/password auth (recorded — flow not implemented); OD-11 Edge-Function generation/verification (1F).

## 8. Remaining blockers

1. 1E.5: full RLS redesign (masked projections, OD-1 activated-gating, OD-4 scoping, OD-9 MC masking) — the raw admin attendance policy remains the standing CRITICAL interim gap.
2. 1E.6: test suites stale vs revised schema (documented) — must be revised before any run.
3. 1F: trusted Edge Functions (register/generate/redeem, subscribe/unsubscribe) + admin sign-in (OD-6 recorded: native email/password, maintainer-provisioned).
4. Phase 4: delivery worker per the documented transition/claim/retry contract.

No new unresolved decisions encountered; OD-6/OD-9/OD-11 recorded as team-confirmable recommendations per instruction.
