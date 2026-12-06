-- 0009: activation_codes (V4; spec V4 section 05).
-- Private, expiring, single-use employee activation codes. HMAC digest ONLY
-- - plaintext codes are never stored, logged or returned twice (OD-11:
-- generation and verification run in trusted server-side Edge Functions,
-- Phase 1F).
--
-- SECURITY REQUIREMENTS (documented for the Phase 1F redemption endpoint):
--  1. Partial unique index predicates use only column state (used_at/revoked_at
--     IS NULL) - never now() (immutable predicate requirement).
--  2. Replacement issuance explicitly revokes expired/unused prior codes
--     first (retirement-before-replacement; trusted issuance function).
--  3. code_hash has no UNIQUE constraint: digest lookup returns candidate
--     rows filtered by lifecycle state (user_id + state), so a digest
--     collision cannot make lookup ambiguous - the active-code lookup is
--     keyed by (user, lifecycle), not digest alone.
--  4. Lifecycle states are exclusive: used_at, revoked_at and claimed_at are
--     mutually non-overlapping via CHECK.
--  5. Ambiguous authentication failures (session issuance error after claim)
--     NEVER re-arm the code: claim stays consumed; admin reissues if needed.
--     Enforced by the trusted redemption function (Phase 1F) - never by
--     re-clearing used_at/claim_id.
--  6. Zero client access: no RLS policies, no grants (see 0012 lockdown).
--  7. attempts is an observability counter only; real rate limiting of
--     INVALID-code attempts happens at the trusted endpoint (Edge Function),
--     per source and per target - the counter cannot stop online guessing.

create table public.activation_codes (
  activation_id uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  department_id uuid not null,
  created_by    uuid not null,
  code_hash     text not null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '24 hours',
  claimed_at    timestamptz,
  claim_id      uuid,
  used_at       timestamptz,
  revoked_at    timestamptz,
  attempts      integer not null default 0,
  constraint activation_codes_fk_target
    foreign key (user_id, department_id)
    references public.profiles (user_id, department_id)
    on delete restrict,
  constraint activation_codes_fk_issuer
    foreign key (created_by, department_id)
    references public.profiles (user_id, department_id)
    on delete restrict
);

-- Expiry: strictly after creation (V4 section 07).
alter table public.activation_codes
  add constraint activation_codes_expiry_order
  check (expires_at > created_at);

-- Lifecycle consistency (requirement 4): a code is in exactly one of
-- unclaimed / claimed / used / revoked. Claim precedes use; revocation and
-- use are terminal and mutually exclusive; a used code must have been
-- claimed first (claim is set at the same transaction as finalisation in the
-- trusted flow - claim_id/claimed_at set on claim commit, used_at on
-- finalisation).
alter table public.activation_codes
  add constraint activation_codes_lifecycle
  check (
    -- used: terminal, must have been claimed and not revoked
    (used_at is not null
      and claimed_at is not null
      and claim_id is not null
      and revoked_at is null)
    -- revoked: terminal, must not be used
    or (revoked_at is not null and used_at is null)
    -- claimed: awaiting finalisation, not terminal
    or (claimed_at is not null
      and claim_id is not null
      and used_at is null
      and revoked_at is null)
    -- fresh: nothing set
    or (claimed_at is null
      and claim_id is null
      and used_at is null
      and revoked_at is null)
  );

-- attempts counter is observability only (nonnegative).
alter table public.activation_codes
  add constraint activation_codes_attempts_nonneg
  check (attempts >= 0);

-- At most ONE outstanding (unused, unrevoked) code per target employee
-- (V4 section 05/07). Column-state predicate only - no now() (requirement 1).
-- Concurrency: two simultaneous issuances for the same user cannot both
-- commit (one violates the partial unique).
create unique index activation_codes_one_live_uq
  on public.activation_codes (user_id)
  where used_at is null and revoked_at is null;

-- Lookup and lifecycle indexes (V4 section 07: (user_id, created_at)).
create index activation_codes_user_created_idx
  on public.activation_codes (user_id, created_at);

-- Digest lookup index (non-unique by design - requirement 3).
create index activation_codes_code_hash_idx
  on public.activation_codes (code_hash);

comment on table public.activation_codes is 'Private single-use employee activation codes (HMAC digests only). Server-only access; redemption endpoint in Phase 1F.';
comment on constraint activation_codes_lifecycle on public.activation_codes is 'Exactly one of fresh / claimed / used / revoked; claimed precedes used; used and revoked are terminal-exclusive.';

-- =====================================================================
-- FUTURE ATOMIC-CLAIM TRANSACTION (Phase 1F design, NOT implemented here):
--
--   BEGIN;  -- inside the trusted redemption Edge Function's RPC
--     SELECT activation_id, user_id, department_id, expires_at, used_at,
--            revoked_at, claimed_at, claim_id
--       FROM public.activation_codes
--      WHERE code_hash = <hmac>              -- candidate rows
--      ORDER BY created_at DESC
--      FOR UPDATE;                           -- row lock, held to COMMIT
--     -- verify: not expired (expires_at > now()), not used, not revoked,
--     --         target profile active+activatable
--     UPDATE public.activation_codes
--        SET claimed_at = now(), claim_id = gen_random_uuid()
--      WHERE activation_id = <id> AND used_at IS NULL AND revoked_at IS NULL;
--   COMMIT;                                  -- claim persists BEFORE any
--                                            -- external Supabase Auth call
--   ... admin.generateLink + verifyOtp ...   -- external session issuance
--   BEGIN;  -- finalisation
--     UPDATE public.activation_codes
--        SET used_at = now()
--      WHERE activation_id = <id> AND claim_id = <claim_id>;  -- idempotent
--     UPDATE public.profiles SET activated_at = now()
--      WHERE user_id = <uid> AND activated_at IS NULL;
--   COMMIT;
--
--   Partial failure handling:
--     - Auth failure after claim: claim consumed, code NOT re-armed (rule 5).
--     - Session issued but finalisation fails: response discarded, the issued
--       session is revoked via admin.signOut(jwt, 'global'); code stays
--       claimed (admin reissue path) - never re-armed to fresh.
--
--   Concurrency test requirements (Phase 1F/1E.6 runtime suite):
--     T1: two parallel redemptions of one code -> exactly one session
--         (the loser's claim UPDATE affects 0 rows / violates one-live
--         semantics and returns 409).
--     T2: two parallel issuances for one user -> exactly one live code row
--         (partial unique rejects the second).
--     T3: redemption racing employee deactivation -> deactivation wins,
--         redemption rejected.