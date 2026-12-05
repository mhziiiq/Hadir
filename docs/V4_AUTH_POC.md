# HADIR Phase 1D — V4 Authentication Proof of Concept Report

**Date:** 5 December 2026 · **Prepared by:** Member 3 (Backend) · **Branch:** `feature/backend`
**PoC target:** disposable project `yqljstuvhnzamgflnytr` ("Hadir-Auth-PoC") — **not** the Hadir production project `ynsmpkiylstbbpphwhqm`, which was never touched.
**Status (final, after closure corrections):** Runtime tests executed and passed — **27/27 runtime assertions** (11 auth + 11 RLS + 5 supplemental). Browser reload/localStorage persistence is **DEFERRED TO PHASE 3** (Node-level only). Activation-code generation, HMAC verification, atomic redemption, concurrency and rate limiting are **design-only, not yet runtime tested**. Native Supabase Auth (Option A) is the **selected** V4 architecture. No HADIR migrations deployed, no frontend files modified, no commits/pushes. Cleanup of disposable resources: executed at closure (see §11).

---

## 1. Executive summary

The V4 preferred architecture — **Supabase-managed authentication with synthetic internal identities and private employee activation codes** — is **proven feasible at runtime**. A supported, documented Supabase API sequence provisions an employee identity without any employee-facing email, generates a magic-link token server-side, and redeems it into a **genuine Supabase session** (access + refresh token) that works with `auth.uid()` and Row-Level Security. All **22 runtime assertions passed**: 11/11 authentication checks, 11/11 RLS checks, 5/5 supplemental security checks.

Key evidence: a service-role provisioned identity (`createUser`) creates **no session**; `generateLink({type:'magiclink'})` returns a `hashed_token` **without sending email** (delivery is the caller's responsibility per the API contract); `verifyOtp({token_hash, type:'magiclink'})` mints a real session; the token_hash is **single-use**; global admin sign-out revokes refresh; RLS enforces own-row isolation, anonymous denial, mutation denial, and **immediate deactivation blocking despite a still-valid JWT** (the decisive property for V4's deactivation lifecycle).

Two implementation-level discoveries (not failures) are documented in §7: the `admin.signOut` scope parameter is positional, and fixture manipulation must go through a SECURITY DEFINER function (which mirrors the intended production pattern anyway).

---

## 2. Official documentation references

All retrieved successfully (no documentation failures):

| API | Reference | Key fact used |
|---|---|---|
| `auth.admin.createUser` | https://supabase.com/docs/reference/javascript/auth-admin-createuser | Server-only; `email_confirm: true`; creates no session (verified at runtime: D1b) |
| `auth.admin.generateLink` | https://supabase.com/docs/reference/javascript/auth-admin-generatelink | "Generates email links and OTPs **to be sent via a custom email provider**" — returns `properties.hashed_token`/`action_link`; does not itself deliver email (verified: D2/D9) |
| `auth.verifyOtp` | https://supabase.com/docs/reference/javascript/auth-verifyotp | Token-hash form `verifyOtp({ token_hash, type })`; **runtime-verified that `type: 'magiclink'` is accepted for a magiclink `hashed_token`** (docs example shows `type:'email'`; the PoC empirically confirms `magiclink` works) |
| Sessions guide | https://supabase.com/docs/guides/auth/sessions | JWT access + one-time refresh tokens, rotation, refresh-reuse detection; revocation semantics (see §9) |
| `auth.admin.signOut` | https://supabase.com/docs/reference/javascript/auth-admin-signout | `signOut(jwt, scope)` — **scope is positional and must be one of `global`, `local`, `others`** (runtime-verified; see §7 finding F-1) |
| Passwordless overview | https://supabase.com/docs/guides/auth/auth-email-passwordless | magic-link/OTP fundamentals |

Installed client library: `@supabase/supabase-js@2.120.0` (pinned in the isolated PoC directory; all 13 required methods verified present programmatically before testing). Note: the npm package name `supabase-js` is a 0.0.1-security placeholder — the real package is `@supabase/supabase-js`.

---

## 3. Exact API sequence (as executed)

```
PRIVILEGED CLIENT (service-role key, server only)          EMPLOYEE CLIENT (anon key)
─────────────────────────────────────────────────          ──────────────────────────
1. admin.createUser({
     email: <uuid>@poc.invalid,        // RFC 2606 .invalid — undeliverable
     email_confirm: true,
     user_metadata: { name }
   })                                   →  no session (verified)
2. admin.generateLink({
     type: 'magiclink',
     email: <uuid>@poc.invalid
   })  → properties.hashed_token        (never exposed; kept in memory)
                                            3. verifyOtp({
                                                 token_hash,
                                                 type: 'magiclink'
                                               })  → session {
                                                       access_token,   // 862 chars
                                                       refresh_token   // 12 chars
                                                     }
                                            4. setSession(...) on a FRESH
                                               browser-style client → getUser()
                                            5. getSession() (persistence)
                                            6. refreshSession() (rotation)
7. (second verifyOtp with same hash)  ←   must FAIL (single-use, verified)
8. admin.signOut(access_token, 'global')
                                            9. refreshSession() → DENIED
```

Synthetic internal identity: `<uuid>@poc.invalid` — the reserved `.invalid` TLD (RFC 2606) guarantees no accidental delivery to any real mailbox. Fictional employees only (`Aisyah Fiction`, `Balan Fiction`).

---

## 4. PoC architecture and environment

- **Location:** `supabase/poc/auth-v4/` (throwaway, git-ignored `node_modules` and `.env`).
- **Clients, strictly separated:** privileged (service-role; provisioning + revocation only) vs employee (anon key, session holder). The privileged client is never reused as the employee session client (asserted in D1b and by construction).
- **Environment:** disposable Supabase project `yqljstuvhnzamgflnytr`; credentials loaded programmatically from the git-ignored `.env` (verified ignored via `git check-ignore`: `.gitignore:24`). The original HADIR project link (`ynsmpkiylstbbpphwhqm`) was **never changed** and the project itself never contacted by the PoC.
- **Public signup:** the PoC provisioning path works via service-role `createUser` regardless of the signup toggle (invite-style), matching the V4 no-public-signup requirement; the disposable project's signup toggle itself was not modified by us.

Files: `run-poc.mjs` (auth suite), `run-rls.mjs` (provisioning), `run-rls-assert.mjs` (RLS suite), `run-supplemental.mjs` (security checks), `rls-experiment.sql` + `e5-fixture.sql` (SQL-editor steps), `cleanup.md`, `README.md`, `.env.example`, `check-api.mjs`, `diag-e5.mjs` (diagnostic).

---

## 5. Sanitised runtime results

### 5.1 Authentication suite (`run-poc.mjs`, final run: 11/11 PASS)

| ID | Assertion | Result |
|---|---|---|
| D1 | Identity provisioned without employee-facing email | **PASS** (uuid len 36) |
| D1b | `createUser` creates no session | **PASS** |
| D2 | `generateLink(magiclink)` returns `hashed_token` | **PASS** (hash length 56; value never printed) |
| D3 | `verifyOtp` returns genuine access + refresh tokens | **PASS** (access 862 chars, refresh 12; values never printed) |
| D4 | `getUser()` identity matches provisioned UUID | **PASS** |
| D5 | `setSession` installs session on a fresh browser-style client | **PASS** |
| D6 | Session persists after simulated reload | **PASS** (see §5.4 caveat) |
| D7 | `refreshSession` rotates tokens | **PASS** (new access token ≠ old) |
| D8 | `token_hash` single-use — second redemption rejected | **PASS** |
| D9 | No email delivery required | **PASS** (API contract: link material only, delivery is caller-side; `.invalid` domain undeliverable) |
| D10b | Global admin sign-out revokes refresh | **PASS** |

### 5.2 RLS suite (`run-rls-assert.mjs`, final run: 11/11 PASS)

Isolated `poc_notes` table + own-row policy (created via SQL editor; **no HADIR migrations deployed**):

| ID | Assertion | Result |
|---|---|---|
| E1 | Employee A reads own row (exactly 1, correct row) | **PASS** |
| E2 / E2b | Cross-user isolation (RLS-filtered zero rows both ways) | **PASS** |
| E3 | `auth.uid()` matches provisioned UUID (policy-derived) | **PASS** |
| E4 | Anonymous access denied (permission error) | **PASS** |
| E4b/c/d | Direct client INSERT / UPDATE / DELETE denied | **PASS** |
| E5 | Deactivated profile blocked **despite valid access token** (0 rows) | **PASS** |
| E5b | Access restored after reactivation (1 row) | **PASS** |
| E6 | Global sign-out revokes refresh for re-issued session | **PASS** |

### 5.3 Supplemental security checks (`run-supplemental.mjs`, 5/5 PASS)

| ID | Assertion | Result |
|---|---|---|
| S1a/S1b | Fixture mutation via service role actually flips state; visible through the policy path | **PASS** |
| S2 | Authenticated client **cannot** execute `poc_set_active` | **PASS** (permission denied) |
| S3 | Anonymous client **cannot** execute `poc_set_active` | **PASS** (permission denied) |
| S5 | Direct client mutations remain denied on a fresh session | **PASS** |

### 5.4 Persistence caveat (browser vs Node.js) — DEFERRED TO PHASE 3

D5/D6 ran in Node.js with `persistSession: false`, i.e. in-memory session transfer via `setSession`. **Actual browser reload and localStorage-backed persistence were NOT tested** in this PoC and are **DEFERRED TO PHASE 3** (frontend integration on the real PWA), where the SDK's default browser persistence (`persistSession: true`, localStorage) must be exercised across real page reloads. Distinguish: **Node.js in-memory session handling — TESTED (D5/D6 PASS); actual browser reload/localStorage persistence — DEFERRED TO PHASE 3, not tested.**

**Design-only items (NOT runtime tested in this PoC):** production activation-code generation (crypto RNG, 8-char Crockford-Base32), HMAC-SHA256 digest verification with a server-held secret, atomic claim/`claim_id` redemption, concurrent redemption protection, and rate limiting. These are specified in §8 for Phase 1E/1F implementation and runtime testing. Only the underlying session issuance primitives they depend on (createUser/generateLink/verifyOtp/single-use/revocation) are runtime-proven here.

---

## 6. Acceptance criteria (Part H)

| # | Criterion | Verdict | Evidence |
|---|---|---|---|
| 1 | Employee identity provisioned without employee-facing email | **PASS** | D1 (synthetic `.invalid` identity) |
| 2 | No actual email delivery necessary | **PASS** | D2/D9 (generateLink returns material; no delivery) |
| 3 | Supported Supabase APIs issue a genuine session | **PASS** | D2+D3 (documented Admin API + client API, no token forging) |
| 4 | Session contains valid access + refresh tokens | **PASS** | D3, D7 (rotation works) |
| 5 | `auth.getUser()` verifies identity | **PASS** | D4 |
| 6 | `auth.uid()` works with RLS | **PASS** | E1–E3 (own-row policy with genuine JWT) |
| 7 | Browser session persistence | **DEFERRED TO PHASE 3** (Node-level PASS only) | D5/D6 (Node, in-memory); actual browser-reload + localStorage persistence must be re-verified in Phase 3 (§5.4) |
| 8 | Refresh behaviour | **PASS** | D7 (rotation) + D10b/E6 (revocation) |
| 9 | Authentication tokens cannot be repeatedly redeemed | **PASS** | D8 (token_hash single-use) |
| 10 | Cross-user access denied | **PASS** | E2/E2b |
| 11 | Deactivated users cannot access protected data | **PASS** | E5/E5b (valid-token deactivation denial, immediate, reversible) |

**Overall: 10/11 criteria met at runtime (criterion 7: Node-level PASS, browser persistence DEFERRED TO PHASE 3). No critical failures. No need to fall back to custom authentication.**

**Selected V4 architecture (per conditional approval):** native Supabase Auth — Option A (Supabase-managed authentication with synthetic internal identities and activation-code Edge Function wrapper). Custom `user_sessions` authentication is **not** selected; `user_sessions` is not introduced.

**Mandatory production rule (runtime-proven by E5/E5b):** active-profile and active-department checks MUST remain on every protected data path (all RLS policies). Refresh-token revocation does not immediately invalidate live access tokens (JWTs live until `exp`); the profile/department gate in RLS is what makes deactivation immediate. This rule is non-negotiable for Phase 1E/1F.

---

## 7. Findings and limitations

- **F-1 `admin.signOut` signature:** scope must be passed positionally (`signOut(jwt, 'global')`), values `global|local|others`. Our first call form `{scope:'global'}` threw a client-side validation error (harmless; fixed). Production Edge Functions must use the positional form.
- **F-2 DDL/fixture access:** tables created via the SQL editor are owned by `postgres`, and the service-role PostgREST role lacks direct UPDATE on them — correct behaviour, and it forced us to use the **SECURITY DEFINER function pattern for trusted mutations**, which is exactly the production design (client mutations always denied; trusted functions only). E5's initial failure was fixture manipulation, not a policy defect.
- **F-3 `verifyOtp` type:** docs example shows `type:'email'` for token-hash verification; runtime confirms `type:'magiclink'` is accepted and returns a full session. Production should pin the tested form.
- **F-4 Refresh-token size:** 12 chars (fine — it's an opaque handle, not a JWT).
- **F-5 Not tested:** real browser reload persistence (§5.4); rate-limit thresholds of the hosted Auth API; `type:'email'` variant; iOS/Android client behaviour; production Edge Function packaging. These are Phase 3/4 items.
- **F-6 Scope:** this PoC proves the **authentication session issuance and RLS compatibility**. It does not implement activation codes, profiles, departments, masked projections, or any V4 table — those are Phase 1E/1F.

---

## 8. Activation code lifecycle and concurrent redemption design (Part F — **DESIGN-ONLY; NOT runtime tested**)

Corrected entropy: AR4821's four random decimal digits ≈ **13.3 bits** (not 10). Recommendation (subject to team approval): **8 cryptographically random Crockford-Base32 characters ≈ 40 bits**, displayed `XXXX-XXXX`.

Lifecycle: admin `register_employee(name)` → `generate_activation_code` (Edge Function): verify active admin/same-department/employee-target → revoke previous unused code → generate code (crypto RNG) → store **HMAC-SHA256(code, server-held secret)** digest → return plaintext **once** to the issuing admin (never logged). Employee submits code → normalise (uppercase, strip separators) → HMAC → compare against digest.

**Atomic claim (no cross-request `SELECT FOR UPDATE`):** the redemption RPC *commits* the claim — `used_at = now()`, plus a fresh one-time `claim_id` — **before** any Supabase Auth call. The employee session is released only after a *finalisation* update keyed by `claim_id` succeeds. Failure handling:
- Session issuance fails after claim → code stays consumed (ambiguous failures are never re-armed); the admin can issue a fresh code.
- Session issuance succeeds but finalisation fails → discard the response and attempt `admin.signOut(jwt,'global')` on the issued session; the code remains consumed.
- **Concurrency test plan (for Phase 1F):** fire two parallel `redeem_activation_code` calls with the same code; exactly one must receive a session (the claim row's `used_at`/`claim_id` update affects exactly one row — the loser's claim update matches zero rows and returns 409). This is guaranteed by the committed single-row claim, not by locks held across requests.

Rate limiting: per-code and per-source attempt caps (Edge Function level), generic public errors ("invalid or expired code"), no plaintext in logs/analytics, 24-hour expiry, single-use, revoke-on-regenerate.

---

## 9. Session revocation findings (Part G)

- **Local device sign-out** (`auth.signOut()` on the client): clears that device's session; other devices unaffected.
- **Global sign-out** (`admin.signOut(jwt,'global')`): revokes the user's refresh tokens — **verified at runtime (D10b, E6)**: `refreshSession()` is denied afterwards.
- **Existing access tokens remain valid until their `exp`** (typically ≤ 1 h): revoking refresh tokens does **not** immediately kill a live JWT. We explicitly do not claim otherwise.
- **Therefore the production rule (confirmed by E5):** every protected data path must check **active profile + active department** in the RLS policy — this is what makes deactivation *immediate* (zero rows despite a valid token, proven in E5/E5b) while historical attendance rows are preserved untouched.
- **Cross-device sessions:** independent sessions per redemption; each is separately revocable; deactivation pairs `admin.signOut(global)` + profile gating so all devices lose data access instantly and refreshability simultaneously.

---

## 10. Recommended production architecture — **SELECTED**

**Option A is the SELECTED V4 architecture (conditionally approved on 5 December 2026, based on the 27/27 runtime assertions): native Supabase Auth + activation-code Edge Function wrapper.** Option B (custom `user_sessions` authentication) is rejected; the conditional `user_sessions` table is not introduced.

- `register_employee`, `generate_activation_code`, `redeem_activation_code`, `deactivate_employee` (revocation hook) → **Supabase Edge Functions** (privileged, service-role key in secrets).
- Synthetic internal identity email `<uuid>@internal.hadir.example` (or `.invalid`-style) — never employee-facing, never displayed; unique by construction.
- `submit_attendance`, `update_employee`, `update_settings`, reporting/masked projections → **Postgres RPCs (SECURITY DEFINER, `search_path=''`)** per the Phase 1R contract.
- Read paths → RLS + masked views; every policy re-checks active profile/department (E5-proven immediate deactivation).
- VAPID/HMAC secrets in Edge Function secrets only.

**Impact on Phase 1E schema/RLS:** proceed with the V4_RECONCILIATION plan — modify 0003 (nullable internal identity email, `activated_at`), 0004 (09:30, `updated_by`), 0006 (subscription-based notification_log), 0008 (masked projections), add 0009 activation_codes / 0010 push_subscriptions; keep auth.users FK (now PoC-justified); move internal helpers to a private schema; add the `claim_id`-style column to activation_codes for the atomic claim pattern.

---

## 11. Cleanup inventory (disposable project — **EXECUTED at closure, 5 December 2026**)

| Resource | Location | Status |
|---|---|---|
| 2 fictional `auth.users` identities | Hadir-Auth-PoC auth | ✅ **Deleted via `admin.deleteUser` and verified absent** (`run-cleanup.mjs`, 3/3 checks) |
| `public.poc_notes` table + `poc_notes_select_own` policy + 2 rows | Hadir-Auth-PoC | ✅ **Dropped** (SQL editor, confirmed by maintainer at closure) |
| `public.poc_set_active(uuid, boolean)` function | Hadir-Auth-PoC | ✅ **Dropped** (SQL editor, confirmed by maintainer at closure) |
| Earlier-run auth users (from first script runs) | Hadir-Auth-PoC | ✅ **Verified absent** — a full `listUsers` sweep at cleanup found zero users remaining in the project (all PoC identities, including earlier runs, removed) |
| `.env` (live service-role key) | local | Preserved locally, git-ignored — delete before any future repo sharing |
| `.poc-uuids.json` | local | git-ignored (fictional UUIDs only; identities now deleted) |
| Disposable project itself | dashboard | **Preserved for future isolated testing** (per approval) |

The original Hadir production project (`ynsmpkiylstbbpphwhqm`), its CLI link, all eight migrations, and all frontend files are **untouched**.

---

## 12. Git status

```
On branch feature/backend (no commits made this phase)
Changes not staged:  M .gitignore (PoC ignore rules)
Untracked:
  Document/Hadir_System_Requirements_v3.pdf
  Document/Hadir_Database_Backend_Requirements_V4.pdf
  docs/V4_AUTH_POC.md          (this file — created this phase)
  supabase/poc/auth-v4/        (README, run-poc.mjs, run-rls.mjs, run-rls-assert.mjs,
                                run-supplemental.mjs, check-api.mjs, diag-e5.mjs,
                                rls-experiment.sql, e5-fixture.sql, cleanup.md,
                                .env.example, package.json, package-lock.json)
  (node_modules/ and .env are git-ignored and not listed)
```

*Note: prior phases 0–1R were previously committed and pushed as `9772695`; the untracked files above are this phase's and earlier untracked documents.*
