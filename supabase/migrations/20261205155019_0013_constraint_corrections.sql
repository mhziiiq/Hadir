-- 0013: Constraint and lifecycle corrections (Phase 1E.4).
-- Two architectural corrections + lifecycle CHECK tightening.

-- =====================================================================
-- Correction 1: activation-code lookup for CODE-ONLY redemption
-- =====================================================================
-- V4 section 05: "Employee enters code" - the redemption flow has NO user
-- identifier (the frontend Login page submits only the code; the employee
-- may not even know their synthetic identity). The 0009 design keyed
-- active-code lookup by (user, lifecycle), which assumed a known user.
--
-- Fix: globally unique digest among OUTSTANDING codes - unused AND
-- unrevoked, which INCLUDES claimed-but-not-finalised codes (a claimed code
-- is mid-redemption; a second code with the same digest would be
-- ambiguous). The redemption lookup is then a single unambiguous row:
--   SELECT ... WHERE code_hash = <hmac> AND used_at IS NULL
--     AND revoked_at IS NULL
--   -> at most one row, no user identifier needed.
--
-- Digest collision retry (trusted generation, Phase 1F): the insert of a
-- new code_hash violating this index is retried with a fresh random code
-- (probability negligible: 40-bit space, tens of codes live; still handled).
create unique index activation_codes_outstanding_digest_uq
  on public.activation_codes (code_hash)
  where used_at is null and revoked_at is null;

-- Retain the one-outstanding-code-per-employee constraint (0009) - both
-- partial uniques coexist: per-user (one live code) and per-digest
-- (unambiguous code-only lookup). Both predicates are immutable
-- column-state only (no now()).

-- Expired-code retirement before replacement issuance (requirement 6):
-- the trusted generate function runs, in ONE transaction:
--   UPDATE activation_codes
--      SET revoked_at = now()
--    WHERE user_id = $target AND used_at IS NULL AND revoked_at IS NULL
--      AND expires_at <= now();          -- explicit retirement
--   UPDATE activation_codes
--      SET revoked_at = now()
--    WHERE user_id = $target AND used_at IS NULL AND revoked_at IS NULL
--      AND claimed_at IS NOT NULL;       -- stale claims never re-armed
--   INSERT ... (new code);
-- Stale claimed codes are revoked, never reset to fresh (requirement 7).

-- =====================================================================
-- Correction 2: push-subscription endpoint ownership
-- =====================================================================
-- The global UNIQUE(endpoint) (0010) conflicts with the documented
-- deactivate-and-recreate rebinding strategy: a returning device re-registers
-- the same endpoint for a new account, but the old row still holds the
-- endpoint, so the INSERT would violate the global unique.
--
-- Fix: ACTIVE-ONLY endpoint uniqueness - at most one ACTIVE subscription
-- owns an endpoint at any time. Historical rows keep their endpoint and
-- subscription_id (notification_log references preserved, requirement 2).
-- Multiple active owners of one endpoint are impossible (requirement 3).
--
-- Ownership verification / atomic rebinding (trusted subscribe function,
-- Phase 1F/4 - documented contract):
--   BEGIN;
--     SELECT subscription_id, user_id FROM push_subscriptions
--      WHERE endpoint = $endpoint AND is_active
--        FOR UPDATE;                       -- lock the active row, if any
--     -- if exists and user_id <> auth.uid():
--     UPDATE push_subscriptions SET is_active = false, updated_at = now()
--      WHERE subscription_id = <locked id>;   -- atomic deactivation
--     -- if exists and user_id = auth.uid(): refresh keys, return same id
--     INSERT (subscription_id, user_id = auth.uid(), ...) new row;
--   COMMIT;
-- Arbitrary endpoint takeover is prevented because the function only acts
-- for a GENUINE authenticated caller (auth.uid()) and requires device
-- permission (the client must present valid subscription keying material
-- obtained from the browser Push API for that endpoint); it never accepts a
-- client-supplied owner id.
drop index public.push_subscriptions_endpoint_uq;

create unique index push_subscriptions_active_endpoint_uq
  on public.push_subscriptions (endpoint)
  where is_active;

-- =====================================================================
-- Correction 3: lifecycle CHECK tightening (contradictory-state review)
-- =====================================================================
-- The 0009 lifecycle CHECK allows (claimed_at set, used_at NULL, revoked
-- NULL) forever - intended (claim pending finalisation). Review found one
-- impossible state permitted by formulation: revoked_at set while
-- claimed_at/claim_id are ALSO set is allowed ("revoked: not used") - that
-- is CORRECT and required (stale-claim revocation in correction 1). No
-- contradictory states remain:
--   * used + revoked together: rejected
--   * used without prior claim: rejected
--   * claim_id without claimed_at (or vice versa): rejected below (added)
--   * revoked after claim: allowed by design (stale-claim retirement)
alter table public.activation_codes
  add constraint activation_codes_claim_pair
  check ((claimed_at is null) = (claim_id is null));

-- =====================================================================
-- General constraint review findings (all seven tables)
-- =====================================================================
-- Nullability/defaults, composite FKs, lifecycle timestamps,
-- same-department ownership, attendance statuses/Mix, working days,
-- notification dedup, indexes: reviewed - no further changes required
-- beyond 1E.2/1E.3 work (see docs/V4_CONSTRAINTS_REVIEW.md).
--
-- Business rules that CANNOT be static CHECKs (require trusted mutation
-- functions - Phase 1F):
--   1. Same-day-only attendance mutation (no past/future dates): date is
--      server-derived per-row; cross-statement rules need the RPC.
--   2. Retirement-before-replacement issuance ordering (above).
--   3. Endpoint ownership/rebinding atomicity (above).
--   4. activated_at set-once (profiles): no UPDATE path exists; the
--      redemption RPC sets it exactly once.
--   5. Rate limiting (invalid-code attempts): endpoint-layer concern.
--   6. Employee deactivation -> subscription deactivation + signOut:
--      cross-table workflow, trusted function.
--   7. Department provisioning order (OD-2) and department activation:
--      maintainer/trusted-function workflow.
--   8. Synthetic identity uniqueness is enforced structurally (partial
--      unique) but CREATION of identities is Edge-Function-only.
--
-- Redundant indexes: none found (PK/unique-covered columns are not
-- separately indexed; the (user_id, created_at) index is not covered by
-- the partial uniques).