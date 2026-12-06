-- 0016: Security hardening from the Phase 1E.7 additional review (Part F).
-- Confirmed database-level defects fixed here; every correction documented
-- in docs/V4_DATABASE_VERIFICATION.md.

-- =====================================================================
-- F-1: profiles SELECT grants expose provider_email via raw table reads
-- =====================================================================
-- CONFIRMED DEFECT: 0008/0014 grant SELECT on the full profiles table to
-- authenticated users; the own-row and admin-dept policies permit those
-- roles to read provider_email (the synthetic internal identity) through
-- the raw table path, despite department_directory masking. Fix: restrict
-- the table grant to the non-sensitive columns only (column-level
-- privileges). provider_email remains readable ONLY by the owner/service
-- role (identity administration), never through any client table path.
revoke select on public.profiles from authenticated;
grant select (user_id, department_id, name, role, is_active, activated_at,
              created_at, deactivated_at)
  on public.profiles to authenticated;

-- Note: column-level grants apply to the raw table path. The eligible
-- policies still scope ROWS; the column list scopes COLUMNS. Client reads
-- of provider_email through the table are now impossible (42501-attempt or
-- NULL-less error for the column). Views/RPCs that need it run as owner.

-- =====================================================================
-- F-6: history RPC cross-check and deactivation visibility
-- =====================================================================
-- CONFIRMED GAP (design-level): department_attendance_history (0015) is
-- SECURITY INVOKER and relies on the attendance RLS policy, which requires
-- hadir_is_eligible() (activated + active + active dept). That is correct
-- for the CALLER. Historical records of DEACTIVATED employees remain
-- visible through it (rows carry department_id; the policy checks the
-- caller, not the record's member) - which is the required behaviour
-- (V4: historical attendance remains). No schema change needed; the
-- behaviour is now pinned as a regression test (H-series) and documented.

-- =====================================================================
-- F-5: push endpoint conflicts denied by default
-- =====================================================================
-- CONFIRMED as design posture, encoded here as an explicit table-level
-- assertion for future implementation: clients have NO access to
-- push_subscriptions (0009-0012, 0014); ownership verification/rebinding is
-- trusted-function work (Phase 1F/4). Authenticated identity + supplied
-- endpoint keys are NOT sufficient proof of existing ownership - the
-- trusted subscribe function must verify the browser-issued subscription
-- keying material against the endpoint before any rebinding, and treat
-- conflicts as DENY by default. No SQL change required (deny already
-- total); recorded for the Phase 1F contract.

-- =====================================================================
-- F-2/F-3/F-4/F-7: verified, no defects (see verification doc)
-- =====================================================================
-- F-2 hadir_internal USAGE + EXECUTE: client roles need EXECUTE on the
-- helpers only when CALLING them directly; policy expressions execute with
-- table-owner privileges, so no USAGE is required for policy evaluation.
-- The RPCs in 0015 call hadir_internal functions as their defining role:
-- the INVOKER functions (department_attendance*) run as the CALLER and
-- call hadir_internal.hadir_is_eligible() - which requires the caller to
-- have EXECUTE on it (granted, 0014). The DEFINER functions run as owner
-- (bypass). Verified compatible.
-- F-3: all SECURITY DEFINER functions are owner-owned, search_path='' and
-- carry explicit caller checks (re-audited: 8 helpers + 2 definer RPCs).
-- F-4: obsolete V3 paths: 0008 helpers superseded by eligible* forms in
-- policies; the old helper FUNCTIONS remain but are used by no policy -
-- they still enforce active-profile checks, so no alternative access path
-- is opened. (The old policies they served are dropped in 0014.)
-- F-7 activation lookup/finalisation: outstanding-digest unique + claim
-- state machine + retirement-before-replacement (0013) cover stale claims;
-- expiry and deactivation races are covered by the redemption function
-- design (1F) and the concurrency test matrix (T-series).

-- =====================================================================
-- F-6 supplementary: attendance history for inactive members today
-- =====================================================================
-- The v_department_attendance roster filters p.is_active AND
-- activated_at IS NOT NULL (today eligibility, OD-1), so deactivated
-- employees disappear from TODAY's roster/summary - correct. History RPC
-- covers their past records - correct. Behaviour pinned by tests H1/H2.

-- Final assertion sweep: no client grants on sensitive tables.
revoke select on public.activation_codes   from anon, authenticated;
revoke select on public.push_subscriptions from anon, authenticated;
revoke select on public.notification_log   from anon, authenticated;