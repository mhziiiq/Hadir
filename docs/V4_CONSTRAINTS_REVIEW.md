# HADIR Phase 1E.4 — Constraints and Lifecycle Corrections

**Migration:** [0013_constraint_corrections.sql](../supabase/migrations/20261205155019_0013_constraint_corrections.sql) · **Status:** local only, static-validated, not deployed.

## 1. Architectural correction 1 — activation-code lookup for code-only redemption

**Requirement verification:** the V4 §05 flow is code-only ("Employee enters code; normalise case and whitespace; rate-limit attempts; verify active target, expiry and unused/unrevoked state") — no user identifier. The `feature/employee` Login page confirms it: a single code field (`redeemActivationCode(code)`), no email/user input. The 0009 (user, lifecycle) lookup key was therefore wrong for the redemption path.

**Fix (implemented):** new partial unique index `activation_codes_outstanding_digest_uq ON (code_hash) WHERE used_at IS NULL AND revoked_at IS NULL` — globally unique digest among **outstanding** codes, where "outstanding" **includes claimed-but-not-finalised codes** (a claimed code is mid-redemption; a second live code with the same digest would be ambiguous). Redemption lookup becomes a single unambiguous row without any user identifier:
```sql
SELECT ... WHERE code_hash = <hmac> AND used_at IS NULL AND revoked_at IS NULL  -- ≤ 1 row
```

- One-outstanding-code-per-employee constraint **retained** (both partial uniques coexist).
- **Predicates are immutable column-state only — no `now()`** (verified by static check).
- **Collision retry documented:** a digest collision on insert (probability negligible: 40-bit space vs tens of live codes) is retried with fresh randomness in the trusted generation function (Phase 1F).
- **Expired-code retirement before replacement issuance:** documented transaction — revoke `expires_at <= now()` rows, revoke stale claimed rows, then insert. Stale claims are **never re-armed** to fresh.
- Claimed codes can never be automatically re-armed: no code path clears `used_at`/`claimed_at`/`claim_id`; reissue creates a new row.

## 2. Architectural correction 2 — push-subscription endpoint ownership

**Conflict:** global `UNIQUE(endpoint)` (0010) vs the documented deactivate-and-recreate rebinding strategy (returning device, same endpoint, new account → INSERT violates the global unique).

**Fix (implemented):** drop the global unique; create **active-only** uniqueness `push_subscriptions_active_endpoint_uq ON (endpoint) WHERE is_active`:
- At most **one active owner** per endpoint at any time (impossible to have two).
- **Historical subscription IDs and notification_log references preserved** (deactivated rows keep endpoint + subscription_id).
- **Ownership verification and atomic rebinding documented** (trusted subscribe function, Phase 1F/4): `SELECT … FOR UPDATE` the active row → deactivate if owned by another account (or refresh keys if same user) → insert new row → COMMIT. Takeover prevention: the function acts only for a genuine authenticated caller (`auth.uid()`), never accepts client-supplied owner ids, and requires browser-issued subscription keying material for that endpoint.

## 3. Lifecycle CHECK review (contradictory/impossible states)

The 0009 `activation_codes_lifecycle` CHECK was reviewed state-by-state:
- used+revoked together → rejected ✓ (kept)
- used without prior claim → rejected ✓ (kept)
- revoked-after-claim → **allowed by design** (required by stale-claim retirement) ✓
- `claim_id` without `claimed_at` (or vice versa) → was **not** rejected → **fixed**: new CHECK `activation_codes_claim_pair ((claimed_at IS NULL) = (claim_id IS NULL))`.
- expired-but-unused codes are not a "state" violation (expiry is time-based, evaluated at redemption/issuance — correctly not a CHECK).

## 4. General constraint review (all seven tables)

| Area | Verdict |
|---|---|
| Nullability/defaults | OK (0002–0012 work verified: `activated_at` NULL-until-redemption, `subscription_id` NN, settings `updated_by` NN, etc.) |
| Composite FK consistency | OK — attendance target/actor, activation issuer/target, notification recipient all point to `profiles_user_dept_uq`; notification subscription-owner to `push_subscriptions_sub_owner_uq` |
| Lifecycle timestamps | OK — profiles deactivation consistency; activation_codes state machine + claim-pair; push is_active |
| Same-department ownership | OK — structural (composite FKs) everywhere required |
| Attendance statuses / Mix | OK — status allowlist w/o Pending; `hador_internal`→`hadir_internal.mix_valid` rules unchanged |
| Working-day configuration | OK — `working_days_valid` helper CHECK |
| Notification deduplication | OK — per-(subscription, date, type) unique |
| Redundant indexes | **none found** (PK/unique-covered columns not separately indexed; `(user_id, created_at)` not covered by partial uniques) |
| Synthetic identity integrity | OK — partial unique on `provider_email`, format CHECK |
| Same-day attendance mutation | **requires trusted mutation function** (below) |

**Business rules that CANNOT be static CHECK constraints (require trusted mutation functions, Phase 1F):**
1. Same-day-only attendance mutation (past/future rejection — cross-statement date rule).
2. Retirement-before-replacement issuance ordering.
3. Endpoint ownership/rebinding atomicity.
4. `activated_at` set-once (no UPDATE path exists; redemption RPC sets it exactly once).
5. Rate limiting of invalid-code attempts (endpoint layer; the `attempts` column is observability only).
6. Employee deactivation → subscription deactivation + global signOut (cross-table workflow).
7. Department provisioning order (OD-2) and department activation (maintainer workflow).
8. Identity provisioning itself (Edge-Function-only; DB enforces format/uniqueness only).

## 5. Static validation

Grammar OK (individual + sequential, 15-migration set); semantic checks: outstanding-digest unique without `now()`, active-only endpoint unique + global dropped, claim-pair CHECK present. **Runtime not executed** — partial-index semantics under concurrency and CHECK interactions are runtime-verified in Phase 2/1E.7.

## 6. Unresolved decisions

None new. OD-11 code-generation specifics (Edge Function) and rate-limit thresholds remain Phase 1F items.
