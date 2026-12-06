# HADIR V4 Reconciliation Report (Phase 1R)

**Date:** 5 December 2026 · **Prepared by:** Member 3 (Backend) · **Branch:** `feature/backend`
**Authoritative spec:** `Document/Hadir_Database_Backend_Requirements_V4.pdf` (V4, 10 pages)
**Status:** Planning only. No SQL modified, no migrations executed, no remote changes, no commits.

---

## 1. Executive summary

V4 changes the backend architecture in three fundamental ways:

1. **Authentication:** employee email magic links are replaced by admin-issued, private, single-use **activation codes** redeemed for persistent, revocable sessions. Employee email is no longer a required field; name-only registration.
2. **Notifications:** email (Resend) is replaced entirely by **Web Push** (no email fallback), with schedules 08:00 / **09:30** / 10:00 MYT.
3. **History & privacy:** both roles see department attendance history, but **shared views must mask leave subtypes, Mix subtypes and submission timestamps**. Historical corrections and CSV export are removed from the MVP.

The existing V3-era schema work survives substantially intact: `departments`, `settings` (minus default/actor changes), `attendance` (fully V4-compliant), the RLS lockdown and helper-function architecture are all **RETAIN**. `profiles` and `notification_log` need **MODIFY**; `activation_codes` and `push_subscriptions` are **NEW**; the RLS read policies need **MODIFY** for the new visibility/privacy model.

The highest-risk item is the authentication architecture. A **supported Supabase Auth server-side session-issuance path exists** (`auth.admin.generateLink` + `verifyOtp`, both documented APIs), which can wrap activation-code redemption while preserving `auth.uid()` and all existing RLS. It requires a synthetic internal identity email per user (Supabase Auth is email/phone-keyed). This is **untested** — Phase 1D is a mandatory proof of concept with explicit pass/fail criteria before any schema work is re-based on it.

---

## 2. Current repository and remote migration status

| Item | Status |
|---|---|
| Branch | `feature/backend`, clean of staged/committed changes; all Phase 1A–1C files uncommitted (as instructed, preserved) |
| Local migrations | 8 files: `20261205135941_0001` … `20261205142855_0008_rls_policies` |
| Hosted project | `ynsmpkiylstbbpphwhqm` (Hadir, production ref), linked |
| Remote migrations | **0 applied** — all 8 migrations local-only (`migration list --remote` verified) |
| Supabase CLI | 3.5.0 (devDependency), Node v24.12.0, npm 11.7.0, Docker unavailable (hosted-only workflow) |
| Tests | `supabase/tests/phase1b_acceptance.sql`, `supabase/tests/phase1c_rls_acceptance.sql` (static-validated only, never executed) |
| Frontend branches (re-audited, **changed** since V3 audit) | `origin/frontend-ui` @ c2ee689; `origin/feature/admin` @ 451a818 (V4's "checkpoint 451a818": activation UI, `getActivationStatus`/`generateActivationCode`, 15/15 mock tests reported); `origin/feature/employee` @ e5a711e (adds `redeemActivationCode(code)` mock, AR4821-format validation, 24h expiry, single-use, session survival on `active !== false`). **No handover docs exist in-repo** (only README.md); the V4 PDF itself is the handover reference. |
| Divergence note | `feature/admin` and `feature/employee` have **diverged**: employee branch implements code redemption; admin branch does not. Backend contract must be the single reconciliation point. |

---

## 3. V3-to-V4 traceability matrix

Legend — Classification: RETAIN / MODIFY / REPLACE / REMOVE / NEW. Priority: P0 (MVP blocker) → P3 (deferrable).

| ID | V3 requirement | V4 requirement | Current implementation | Affected object | Required change | Class | Security impact | Complexity | Priority | Acceptance criteria |
|---|---|---|---|---|---|---|---|---|---|---|
| AUTH-1 | Employee magic-link sign-in; email required & unique | Activation codes + persistent revocable sessions; no employee email | `config.jsonc` enable_signup=false; `profiles.email NOT NULL UNIQUE`; no invite Edge Function built | `profiles`, auth config, new `activation_codes`, Edge Function | Entire flow re-architecture (Part D) | REPLACE | Critical — code becomes sole employee factor; entropy, rate-limit, single-use mandatory | High | P0 | PoC passes Part D criteria; expired/used/revoked codes rejected; concurrent redemption single winner |
| AUTH-2 | Admin identity via magic link | Admin identity/sign-in "open decision"; stronger admin auth before real deployment | None | Auth config | Decide admin sign-in (see §15) | NEW | High (admins can mint codes) | Medium | P0 | Admin sign-in method chosen & documented |
| PROF-1 | `email text NN UNIQUE`, trimmed lowercase | Name-only registration; email optional/internal provider identity only; duplicate names allowed | 0003 profiles | `profiles` columns | `email` → nullable internal field (synthetic identity email if Supabase Auth); drop UNIQUE; add `activated_at timestamptz` | MODIFY | Medium — email no longer a reliable identifier; membership now the identity anchor | Low | P0 | Name-only insert succeeds; duplicate names succeed; activated_at null until first redemption |
| PROF-2 | Active/inactive binary | Registered / activated / deactivated states | `is_active` + `deactivated_at` | `profiles` | Add `activated_at`; keep `is_active`/`deactivated_at`; define eligibility = active AND activated (open decision OD-1) | MODIFY | Low | Low | P0 | Unactivated profile excluded from totals/reminders (pending OD-1) |
| PROF-3 | Deactivation-only lifecycle; transfers excluded | Same; prevent transfers; admin mgmt maintainer-only | 0003 RESTRICT FKs; no UPDATE policies; 0005 transfer note | policies + future RPCs | Keep; RPCs reject department_id changes explicitly | RETAIN | — | — | P0 | Transfer UPDATE rejected by RPC |
| ATT-1 | Six statuses, Mix/leave validation, MYT date, unique user/date, immutable submitted_at | Identical | 0005 + 0001 helpers | — | None | RETAIN | — | — | P0 | Existing 1B tests pass |
| ATT-2 | Same-day edits "allowed outside reminder hours" | Unlimited same-day edits incl. non-working days; **no deadline** | No submit RPC yet | Phase 1F RPC | Do not implement time/working-day gates on submit | NEW | Low | Low | P1 | Saturday submission accepted |
| ATT-3 | Admin `correct_attendance` (own dept, date ≤ today) | **No historical edits by anyone**; no correction endpoint | Never implemented (1D not started) | API contract | Remove `correct_attendance` from contract; ensure no UPDATE policy ever created | REMOVE | Positive (smaller attack surface) | — | P0 | Past-date update rejected for both roles |
| ATT-4 | Employee sees own attendance only | **Both roles see own and department attendance/history**, masked | `attendance_select_self` (employee own-only) | 0008 policies | New department-scoped read path via safe projections (Part F) | MODIFY | Critical — masking of leave subtype/timestamps required | Medium | P0 | Employee sees dept history with leave codes masked, own records detailed |
| SET-1 | followup 09:00 | followup **09:30** | 0004 default '09:00' | `settings` | Default change (note: now matches frontend mock — V3 conflict resolves to V4) | MODIFY | None | Trivial | P1 | Default is 09:30 |
| SET-2 | No updated_by | `updated_by uuid NN` + same-department actor integrity | 0004 lacks column | `settings` | Add column + composite FK `(updated_by, department_id)`; bootstrap problem = OD-2 | MODIFY | Medium (actor integrity) | Low | P1 | Cross-department settings actor rejected |
| SET-3 | ISO weekdays 1–7 | Same + convert JS Sunday=0 → ISO 7 at API boundary | 0004 + helper | API boundary (frontend/RPC layer) | Document conversion rule in contract; backend stays ISO | RETAIN | None | Low | P1 | Sunday=7 mapping tested at API layer |
| SET-4 | reminder < followup < summary | Same + "at least one working day" | 0004 schedule_order; working_days ≥1 already enforced | — | None (already satisfied) | RETAIN | — | — | P1 | Existing test passes |
| ACT-1 | — | `activation_codes` table: HMAC digest, 24h expiry, single-use, revocation, one live code per target, same-dept issuer+target, concurrency-safe | Nothing | NEW migration 0009 | Full table + constraints + indexes (Part C) | NEW | Critical (see Part E) | Medium | P0 | Matrix in Part J passes |
| PUSH-1 | — | `push_subscriptions`: multi-device, unique endpoint, p256dh/auth secrets, lifecycle, rebinding | Nothing | NEW migration 0010 | Full table + constraints + indexes | NEW | Critical — secrets stored, endpoint validation, ownership binding | Medium | P1 | Ownership/rebinding tests pass |
| NL-1 | Email delivery log: `provider_id`, dedup (dept, recipient, date, type) | Web Push log: `subscription_id` NN, recipient/subscription consistency, dedup **(subscription, date, type)**, invalid-endpoint handling | 0006 | `notification_log` | Add subscription_id + composite FK (recipient, subscription owner), change dedup key, review provider_id (OD-3) | MODIFY | Medium | Medium | P1 | Dedup per device; recipient≠subscription-owner rejected |
| NL-2 | Resend + email cron | Web Push + cron (no email fallback) | Nothing built; Resend in docs | Edge Functions, cron, docs | Architecture per Part I; update BACKEND_SETUP/API_CONTRACT later | NEW | VAPID private key server-side | High | P2 | Delivery logged; invalid endpoint disables subscription |
| VIS-1 | Employees see own profile; admins see dept | Department visibility policy: "Do not assume all active departments visible to all" | `departments_select_active_members` (all active depts to all active members) | 0008 | Decide scoping (OD-4): likely restrict to own department | MODIFY | Medium | Low | P1 | Cross-dept department rows hidden (pending OD-4) |
| PRIV-1 | — | Shared views mask leave subtypes, Mix subtypes, submission timestamps, activation digests, push credentials, notification logs | Raw SELECT policies | 0008 + new projections | Safe views/RPCs with masking; raw attendance SELECT stays personal-only | NEW | Critical | Medium | P0 | Masked projections leak nothing (test in Part J) |
| REP-1 | Day summary; CSV export; WhatsApp copy | Daily/weekly/monthly history; Total WIO exact; records-not-people totals; **no CSV**; no shared timestamps | Nothing backend; frontend `toCSV`, `whatsappSummary` | API contract, frontend | Reporting RPCs (Part H); remove CSV from contract | NEW/REMOVE | Low | Medium | P1 | Totals correct; weekly counts records |
| REP-2 | Historical response rates (recorded-only caveat) | No historical response-rate denominator without snapshots | Nothing | Reporting | Today-only rate; history = counts only | NEW | None | Low | P1 | No rate column in history results |
| ADM-1 | Maintainer creates depts/admins; last-admin protection | Same, on hold | Nothing built (maintainer SQL) | — | Keep out of MVP API | RETAIN | — | — | P2 | — |
| IDX-1 | profiles(department_id,is_active) listed in V3 §07 | Same index listed in V4 §07 | **Missing** (only `profiles_user_dept_uq` exists) | 0003 (new migration) | Add index in Phase 1E | NEW | None | Trivial | P2 | Index exists |
| CONF-1 | `enable_signup=false` in local config | No public signup | `config.jsonc` | Hosted dashboard | Verify on dashboard post-deploy (unchanged action) | RETAIN | High if unverified | Trivial | P0 | Dashboard signup disabled |

---

## 4. Existing migration impact inventory

| Migration | Verdict | Notes |
|---|---|---|
| 0001 extensions/helpers | RETAIN (optional MODIFY) | `hador_my_today` (note: actual spelling is `hadir_*`), `hador_mix_valid`... — content verified `hadir_*`. Helpers unchanged. Optional Phase 1E: move internal helpers to a private non-API schema. |
| 0002 departments | RETAIN | V4 table spec identical. |
| 0003 profiles | MODIFY | email→nullable internal identity, drop UNIQUE, add `activated_at`, add `(department_id, is_active)` index. Keep composite unique + RESTRICT FKs. auth.users FK retained pending PoC (per Part C instruction). |
| 0004 settings | MODIFY | followup default 09:30; add `updated_by` + composite FK; bootstrap OD-2. |
| 0005 attendance | RETAIN | Column-for-column V4-identical (incl. `updated_by` composite FK). Only comment-level transfer note already present. |
| 0006 notification_log | MODIFY | + `subscription_id` (NN, FK, owner-consistent), dedup key change, `provider_id` review (OD-3), keep state/attempts/claim index. |
| 0007 RLS lockdown | RETAIN | PUBLIC/anon/authenticated revokes remain correct. |
| 0008 RLS policies | MODIFY | Attendance employee policy stays personal; add department read via masked projections; departments policy scoping (OD-4); profiles policy unchanged; notification_log stays policy-less. Helpers: consider private schema + explicit service_role grants. |
| (new) 0009 activation_codes | NEW | Phase 1E. |
| (new) 0010 push_subscriptions | NEW | Phase 1E. |
| Tests 1B/1C | MODIFY/RETAIN | See Part J. |

Per the Phase 1R constraints, **no existing SQL was modified during this phase**.

---

## 5. Proposed V4 Mermaid ERD

```mermaid
erDiagram
    auth_users ||--|| profiles : "1:1 (conditional on Auth PoC)"
    departments ||--o{ profiles : "membership"
    departments ||--|| settings : "1:1"
    departments ||--o{ attendance : "scoped"
    departments ||--o{ notification_log : "scoped"
    profiles ||--o{ attendance : "submits / updated_by"
    profiles ||--o{ activation_codes : "target"
    profiles ||--o{ activation_codes : "issued_by (admin)"
    profiles ||--o{ push_subscriptions : "devices"
    profiles ||--o{ notification_log : "recipient"
    push_subscriptions ||--o{ notification_log : "delivery channel"

    departments {
        uuid department_id PK
        text name "NN nonblank"
        text code "NN UNIQUE uppercase"
        boolean is_active "default false"
        timestamptz created_at
    }
    profiles {
        uuid user_id PK "FK auth.users conditional"
        uuid department_id FK
        text name "NN, duplicates allowed"
        text provider_email "NULL, internal identity"
        text role "employee|admin"
        boolean is_active "default true"
        timestamptz activated_at "null until first redemption"
        timestamptz created_at
        timestamptz deactivated_at
    }
    settings {
        uuid department_id PK_FK
        smallint_array working_days "ISO 1-7 default 1-5"
        time reminder_time "08:00"
        time followup_time "09:30"
        time summary_time "10:00"
        boolean reminders_enabled "true"
        uuid updated_by "NN composite FK profiles"
        timestamptz updated_at
    }
    attendance {
        uuid attendance_id PK
        uuid user_id "composite FK profiles"
        uuid department_id "composite FK"
        date date "server MYT"
        text status "6 statuses, no Pending"
        text_array mix_status "Mix rules"
        text leave_type "On Leave only"
        timestamptz submitted_at "immutable"
        timestamptz updated_at
        uuid updated_by "composite FK same dept"
    }
    activation_codes {
        uuid activation_id PK
        uuid user_id "FK profiles target"
        uuid created_by "FK profiles issuer"
        text code_hash "HMAC-SHA256, never plaintext"
        timestamptz created_at
        timestamptz expires_at "created+24h, > created"
        timestamptz used_at "single-use"
        timestamptz revoked_at
    }
    push_subscriptions {
        uuid subscription_id PK
        uuid user_id "FK profiles"
        text endpoint "NN UNIQUE"
        text p256dh "NN"
        text auth "NN"
        boolean is_active "false on logout/removal/invalid"
        timestamptz created_at
        timestamptz updated_at
    }
    notification_log {
        uuid notification_id PK
        uuid department_id FK
        uuid recipient_id "composite dept FK"
        uuid subscription_id "FK, owner=recipient"
        date date
        text notification_type "reminder|followup|summary"
        text delivery_state "queued|sending|sent|failed|skipped"
        integer attempts ">=0"
        timestamptz sent_at "iff sent"
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 6. Proposed data dictionary (deltas from current schema)

**profiles** — `email text NN UNIQUE` → **`provider_email text NULL`** (synthetic internal identity, e.g. `<uuid>@internal.hadir.example`, only if Supabase Auth selected; no UNIQUE; not employee-facing). **+ `activated_at timestamptz NULL`** (set once on first successful code redemption; never reset). **+ index `(department_id, is_active)`**. Name remains NN trimmed; duplicates allowed. Roles, lifecycle timestamps, composite unique `(user_id, department_id)` unchanged.

**settings** — **+ `updated_by uuid NN`**, composite FK `(updated_by, department_id)` → profiles (same-department actor). `followup_time` default `'09:30'`. All other columns/constraints unchanged.

**attendance** — unchanged (fully V4-compliant today).

**activation_codes** — `activation_id uuid PK · user_id uuid NN FK profiles (target, RESTRICT) · created_by uuid NN FK profiles (issuer, RESTRICT) · code_hash text NN (HMAC-SHA256 hex) · created_at timestamptz NN default now() · expires_at timestamptz NN CHECK (expires_at > created_at) · used_at timestamptz NULL · revoked_at timestamptz NULL`. Constraints: at most one unused+unrevoked row per target (partial unique index on `(user_id)` WHERE `used_at IS NULL AND revoked_at IS NULL`, plus revoke-on-issue in the RPC); issuer active admin, same department as target, target role=employee (trusted-function enforced); `activated_at`-style lifecycle never deletes rows (audit trail). Indexes: `(user_id, created_at)` per V4; digest lookup index on `code_hash`.

**push_subscriptions** — `subscription_id uuid PK · user_id uuid NN FK profiles RESTRICT · endpoint text NN UNIQUE · p256dh text NN · auth text NN · is_active boolean NN default true · created_at/updated_at timestamptz NN`. Lifecycle: logout → deactivate own subscription; deactivation of employee → deactivate all (trusted function). Rebinding: endpoint re-used by a different account → deactivate previous subscription + rebind under new owner via trusted API only; historical notification_log rows keep their original `subscription_id` (ownership never silently reassigned — log rows point at the deactivated subscription). Index: `(user_id, is_active)`.

**notification_log** — **+ `subscription_id uuid NN`** FK push_subscriptions; recipient consistency: composite FK or trusted function asserting `push_subscriptions.user_id = recipient_id`; dedup unique **`(subscription_id, date, notification_type)`** (replaces the recipient-based key); `provider_id` → recommended removal (OD-3) or repurpose as push-service message id; all other columns unchanged.

---

## 7. Authentication architecture comparison (Part D)

### Option A — Supabase-managed auth + server-issued session (recommended, subject to PoC)

**Verified against official docs** ([sessions](https://supabase.com/docs/guides/auth/sessions), [passwordless](https://supabase.com/docs/guides/auth/auth-email-passwordless), [generateLink](https://supabase.com/docs/reference/javascript/auth-admin-generatelink)):

| V4 requirement | Mechanism | Documented? |
|---|---|---|
| Provision identity without employee email | `auth.admin.createUser({ email: <synthetic-internal>, email_confirm: true, user_metadata: { name } })` — **does NOT create a session** (as V4 warns) | Yes — Admin API |
| Generate private activation code | Our own Edge Function generates a high-entropy code, stores HMAC digest (never plaintext) | Custom (V4 requirement) |
| Validate + atomically consume code | Postgres RPC: lock row, verify expiry/unused/unrevoked, set `used_at` (single row affected = single winner) | Standard SQL |
| Issue genuine Supabase session | `auth.admin.generateLink({ type: 'magiclink', email: <internal> })` returns `properties.hashed_token` **without sending email**; then `supabase.auth.verifyOtp({ token_hash, type: 'magiclink' })` mints a real session | Yes — documented Admin API + documented client flow; community-verified pattern |
| Access + refresh tokens to client | `verifyOtp` returns the session; Edge Function returns it to the caller (or the hashed_token once, post-code-validation) and the client calls `setSession` | Yes |
| auth.uid() / RLS preserved | Genuine Supabase JWT → `auth.uid()` works; all existing RLS untouched | Yes |
| Persistent sessions | Supabase-managed (refresh-token rotation, `onAuthStateChange`) — no custom table | Yes |
| Cross-device activation | New `generateLink` per redemption; code works on any device | Yes (per-issuance) |
| Revoke on deactivation | `auth.admin.signOut(userId, 'all')` + existing `is_active` RLS gate | Yes |

**Trade-offs:** requires a synthetic internal identity email per user (V4 permits an internal provider identity field — this is it); the activation code becomes the *only* employee factor → entropy + rate limiting + expiry + single-use are mandatory, not optional; `generateLink`/`verifyOtp` are subject to Auth rate limits; **the full flow is untested by us** (documented ≠ proven).

### Option B — Custom authentication (`user_sessions` table)

Custom tokens (hash-stored), rotation, revocation, cookie/CSRF handling, and — critically — **replacement of `auth.uid()`-based RLS**: since forging Supabase JWTs is prohibited (and correctly so), all data access would have to route through trusted Edge Functions/RPCs with explicit session checks, discarding PostgREST RLS for reads entirely, or every read becomes a SECURITY DEFINER RPC. That rewrites Phase 1C's whole model and roughly doubles the trusted-code surface. Additional ops burden: token hashing, expiry sweeps, rotation, XSS/CSRF hardening for cookie flows.

**Verdict:** Option B is strictly more complex and less aligned with the existing (accepted) RLS architecture. **Recommendation: Option A**, gated on the Phase 1D PoC. Option B remains the documented fallback if the PoC fails (e.g. rate limits or `verifyOtp` server-side usage proves impractical).

### Recommended PoC plan (Phase 1D) — no production data

Scope: one throwaway test on the hosted dev project with fictional identities.

1. Provision fictional user via `admin.createUser` (synthetic email) → assert: no session created, `auth.users` row exists.
2. Call `admin.generateLink({type:'magiclink'})` → assert: `hashed_token` + `action_link` returned, **no email delivered** (check Inbucket/local or hosted auth logs).
3. Call `verifyOtp({token_hash, type:'magiclink'})` from a server/client context → assert: session (access+refresh) returned; decode JWT → `sub` = user id; `auth.uid()` resolves in a test RPC.
4. RLS probe: with the issued session, `select * from public.profiles` returns only the fictional own row (existing policies).
5. Cross-device: repeat 2–3 on a second "device" (fresh client) → second independent session; both valid.
6. Revocation: `admin.signOut(userId, 'all')` → both sessions fail to refresh; `is_active=false` → RLS returns zero rows.
7. Code-consume concurrency: run two parallel `redeem` RPC calls on one code → exactly one succeeds.

**Pass criteria:** all 7 assertions hold. **Fail criteria:** any step requires an undocumented API, email delivery to the employee, or JWT forgery → fall back to Option B and re-plan.

---

## 8. Activation code lifecycle

```mermaid
sequenceDiagram
    participant A as Admin
    participant EF as Edge Function (trusted)
    participant DB as PostgreSQL
    participant E as Employee
    participant SA as Supabase Auth

    A->>EF: generate_activation_code(user_id)
    EF->>DB: RPC: verify active admin, same dept, target employee, revoke prior unused code
    EF->>EF: generate 40-bit random code (Crockford base32, 8 chars)
    EF->>DB: insert code_hash = HMAC-SHA256(code, server key)
    EF-->>A: { code (plaintext, ONCE), expires_at }  (never logged)
    A->>E: shares code privately (out of band)
    E->>EF: redeem_activation_code(code)  [rate-limited]
    EF->>EF: normalise (uppercase, strip hyphens/spaces), HMAC
    EF->>DB: RPC: SELECT ... FOR UPDATE; verify target active, expiry, unused, unrevoked; set used_at; set profiles.activated_at
    alt code invalid/expired/used/revoked
        EF-->>E: 401/410/409 with generic reason (no oracle detail)
    end
    EF->>SA: admin.generateLink(magiclink, internal email)
    EF->>SA: verifyOtp(token_hash)
    SA-->>EF: session (access + refresh)
    EF-->>E: session tokens → client setSession()
```

**Security design (Part E):**
- **Entropy:** V4's `AR4821` format ≈ 10 bits of secret (initials are derived from the name!). **Rejected as the sole credential.** Recommended: 8-character Crockford Base32 (excludes I/L/O/U ambiguity) ≈ 40 bits, displayed as `XXXX-XXXX`. Usable on mobile; 10⁹× harder to brute-force.
- **Digest:** HMAC-SHA256 with server-held key (Edge Function secret), constant-time comparison; plaintext never stored, logged, or returned twice.
- **Rate limiting:** per-code and per-IP/actor attempt caps enforced in the Edge Function (e.g. 5 attempts / 15 min / code, 429 responses), plus DB-level `failed_attempts` counter if needed. Abuse monitoring: log redemption failure counts (metadata only, no code material).
- **Concurrency:** `SELECT ... FOR UPDATE` inside the redemption RPC; the unique partial index (one live code per target) guards issuance races; second concurrent redemption gets 0 rows updated → 409.
- **Regeneration:** issuing a new code revokes prior unused codes (single live code invariant) but **never revokes existing sessions** (V4 explicit).
- **Partial failure (code consumed, session issuance fails):** mark code `used_at` only after session issuance succeeds — i.e. consume in the same transaction *after* `verifyOtp` returns, or consume-with-compensation: if `generateLink`/`verifyOtp` fails post-consume, admin regenerates a fresh code (safe because single-use is preserved and the code was never leaked). Recommended ordering: validate → issue session → consume code + set `activated_at`. Worst case: a session issued for an unconsumed code (acceptable: the employee did prove the code) — never the reverse.
- **Recovery:** lost/expired/used code → admin regenerates (old code revoked/expired); new device → same (codes are device-agnostic); lost session → admin-issued new code; deactivated employee → redemption denied (`target inactive`), sessions signed out, subscriptions deactivated; concurrent activation → single winner (409 to loser).

**Confirmed V4 requirements vs proposed improvements:** 24h expiry, single-use, revocation-on-regenerate, same-department issuer/target, one-live-code, never-log-plaintext, return-once — **all V4**. Code length/format, HMAC key separation, attempt counters, 429 semantics, partial-failure ordering, generic error messages — **our proposed hardening** (V4 only says "prefer a longer random secret… throttling and abuse monitoring").

---

## 9. Revised RLS permission matrix (Part F)

| Object | anon | employee (active+activated, active dept) | admin (active, active dept) | service_role / Edge Functions |
|---|---|---|---|---|
| `departments` | deny | SELECT own department only (OD-4) | SELECT own department | full (bypasses RLS) |
| `profiles` raw | deny | SELECT own row only | SELECT own-dept rows (incl. inactive; incl. `activated_at` for management) | full |
| `attendance` raw | deny | SELECT **own rows only** (full detail incl. own leave code) | SELECT own-dept rows — **but read path routes through masked projection** | full |
| `v_department_attendance` (masked view) | deny | SELECT own-dept (status + masked detail only) | SELECT own-dept | n/a (view) |
| `settings` | deny | SELECT own dept | SELECT own dept | full |
| `activation_codes` | deny | **deny (no policy, no grant)** | **deny** — all access via Edge Function/service role | full (only path) |
| `push_subscriptions` | deny | SELECT/INSERT/UPDATE **own** rows via trusted API (Edge Function validates endpoint ownership) | deny (admin sees subscription *status* via projection if needed) | full |
| `notification_log` | deny | deny | deny | full |
| Helper functions | — | EXECUTE only on public-safe helpers; internal helpers → private schema | same | service_role EXECUTE on all |

**Masked shared projection** (`v_department_attendance` or RPC `get_team_attendance`): exposes `user_id, name, date, status` + coarsened detail — `leave_type` → NULL/`'leave'`, `mix_status` → work/leave split counts or booleans (no AL/EL/HL codes), **no `submitted_at`/`updated_at`**, no `updated_by`. Personal history (`get_personal_history`, own rows only) retains full detail. Raw attendance SELECT policies are **not** broadened to the department; only the projection is.

**Retained Phase 1C guarantees:** RLS enabled everywhere; deny-anonymous; inactive profile/department denial (policies re-check `hador_is_active_*`); department visibility scoping; restricted function EXECUTE; SECURITY DEFINER with `search_path=''`; recursive-RLS prevention (owner-bypass helpers); cross-department prevention; notification_log client-invisible; service_role explicit and credentials server-side. **Change:** internal helpers (`hador_is_*` digest/validation) move to a non-API schema (e.g. `hadir_internal`) in Phase 1E so PostgREST cannot execute them at all.

---

## 10. Proposed V4 API contract (Part G)

| Operation | Auth | Layer | Arguments | Returns | Key errors |
|---|---|---|---|---|---|
| `register_employee` | admin (JWT) | **Edge Function** (needs createUser) | `name` | `{ user_id, activated: false }` | 401/403/409 (duplicate identity) |
| `generate_activation_code` | admin (JWT) | **Edge Function** (HMAC + plaintext return) | `user_id` | `{ code, expires_at }` (once) | 403 (not own-dept employee), 404, 429 |
| `redeem_activation_code` | none (code is the factor) | **Edge Function** (rate limit + session issuance) | `code` | `{ session: {access_token, refresh_token} }` | 401 (invalid), 410 (expired), 409 (used/concurrent), 429 |
| `submit_attendance` | employee/admin | **Postgres RPC** (SECURITY DEFINER, search_path '') | `status, mix_status, leave_type` | `{ attendance row }` | 401/403/422 (validation) |
| `update_employee` | admin | **Postgres RPC** | `user_id, name` (dept/role changes rejected) | `{ profile }` | 403/422 |
| `deactivate_employee` | admin | **Postgres RPC** + Edge hook (signOut + subscriptions) | `user_id` | `{ ok }` | 403; last-admin 409 |
| `update_settings` | admin | **Postgres RPC** | `working_days, reminder_time, followup_time, summary_time, reminders_enabled` | `{ settings }` | 403/422 |
| `get_dashboard` | any active member | **RPC/view** | — (dept derived) | totals, responded, pending, rate (today only) | 401/403 |
| `get_team_attendance` | any active member | **RPC (masked projection)** | `date` | masked rows per §9 | 401/403 |
| `get_personal_history` | self | **RPC** | `from, to` | full-detail own rows | 401 |
| `get_department_history` | any active member | **RPC (masked)** | `from, to, granularity` | daily/weekly/monthly aggregates (records-based) | 401/403 |
| `subscribe` | authenticated (device) | **Edge Function** (endpoint validation) | `{ endpoint, p256dh, auth }` | `{ subscription_id }` | 401/422 (bad endpoint) |
| `unsubscribe` | authenticated | **Edge Function/RPC** | `subscription_id` (own only) | `{ ok }` | 403 |
| `sign_out` | authenticated | Client SDK (`auth.signOut()`) + Edge hook to deactivate that device's subscription | — | `{ ok }` | 401 |

**Removed from MVP contract:** historical correction, CSV export, email invitations, email reminders, frontend department creation, admin appointment/removal, department transfers.

**Frontend breaking changes (api.js / auth.jsx):** `requestMagicLink(email)` → `redeemActivationCode(code)` (login form becomes code entry — employee branch already mocks this); `addMember({name, email…})` → `addMember({name})` (email field must become optional/internal); `getSession()` semantics change to SDK session + profile fetch; `working_days` Sunday=0→7 conversion at the boundary; `getDaySummary` totals now include admins and unactivated-exclusion (OD-1); `toCSV`/`whatsappSummary` (admin branch) → remove/replace with dashboard copy; sync mock calls → async + loading/error states.

---

## 11. Web Push architecture (Part I)

- **Stack:** Supabase Cron (3 schedules MYT) → notification worker Edge Function → Web Push (VAPID) → browser Push API → PWA service worker `push`/`notificationclick` handlers.
- **Schedules:** 08:00 reminder (active eligible members), 09:30 follow-up (members without today's record only), 10:00 summary (all active admins of the department). Cron queries `settings` (enabled + times + ISO working day in MYT) and `departments.is_active`.
- **Delivery pipeline:** create `notification_log` rows (one per subscription/date/type — dedup unique) → atomically claim (`delivery_state='sending'`, `updated_at` CAS) → re-check member still pending/active → send via Web Push with a stable idempotency key where supported → record `sent`/`failed`; bounded retries (e.g. 3 attempts, exponential backoff); invalid-endpoint (410) → deactivate subscription, mark log `skipped`.
- **Key handling:** VAPID public key client-side; **private key only in Edge Function secrets**; push subscription `p256dh`/`auth` stored server-side, never exposed via API.
- **Client:** HTTPS required; iOS 16.4+ requires Home-Screen-installed PWA; Android Chrome/Edge supported; permission denied/unsupported → in-app status only; account switching → old subscription deactivated, new registered (rebinding rules §6); device logout → `unsubscribe`; offline → delivery best-effort (not guaranteed, per V4); cache app shell only.
- **Content:** no leave subtypes, no MC specifics in lock-screen content (generic "Please submit your attendance").
- **Endpoint validation:** Edge Function checks endpoint is a well-formed HTTPS push URL; never trust client-supplied recipient/user ids.
- **No email fallback** (V4).

---

## 12. Acceptance-test inventory (Part J)

**Existing 1B (schema):** RETAIN all attendance/Mix/leave/uniqueness/FK/lifecycle tests (schema unchanged). MODIFY: settings tests for 09:30 default + `updated_by`; add `settings` actor-FK negative test; REMOVE: nothing. Note: notification_log dedup test changes key (subscription-based) — MODIFY once 0006 is revised.

**Existing 1C (RLS):** RETAIN structure & helpers. MODIFY: departments-visibility expectations (OD-4), employee attendance expectations (masked department view), add masked-projection leak tests. REMOVE: none.

**New tests (Phase 1E/1F suites):** name-only registration; duplicate names; activation code expiry (410); single-use (409 on reuse); concurrent redemption (one winner); regeneration revokes prior unused code; regenerated code does not kill existing sessions; persistent sessions survive reload; cross-device activation; unactivated account denied data access; deactivated account denied + subscriptions revoked; shared attendance masking (leave code, mix subtypes, timestamps absent from projection); cross-department denial (all objects); historical edit rejection (past-date upsert/update → 422/403); employee management ops forbidden for employees; admin privilege escalation blocked; multiple push subscriptions per user; subscription ownership (foreign subscription_id rejected); per-device notification dedup (same subscription+date+type); session/subscription revocation on sign-out and deactivation; existing attendance concurrency (parallel submits → one row, `submitted_at` preserved).

**Validation levels:** (1) static parse — done continuously; (2) hosted execution of SQL suites — Phase 2; (3) end-to-end auth/push flows — Phases 1D/4. Static validation does not prove runtime behaviour.

---

## 13. Frontend integration dependencies

- `feature/admin` + `feature/employee` must merge into `frontend-ui` (V4 phase 2) — **backend contract is the reconciliation point** for their divergence (admin lacks `redeemActivationCode`).
- api.js mock → async Supabase calls against §10 contract; auth.jsx → SDK session + `onAuthStateChange`; Login page → code entry (employee branch pattern).
- PWA: `sw.js` app-shell-only caching; push subscription registration on permission grant.
- Backend deliverables the frontend blocks on: §10 contract freeze (after Phase 1D PoC), masked projection shape, error-code table.

---

## 14. Open decisions and specification contradictions

| ID | Question | Options | Needed by |
|---|---|---|---|
| OD-1 | Are unactivated profiles eligible for attendance totals/reminders? V4 says "active eligible members" without defining eligible | (a) activated-only (recommended — unactivated cannot submit), (b) all active | Phase 1E (RLS/reporting) |
| OD-2 | `settings.updated_by NN` vs bootstrap: initial settings row created before any admin profile exists | (a) updated_by nullable until first admin, (b) provision admin first then settings (order mandated), (c) maintainer sentinel | Phase 1E |
| OD-3 | Remove `notification_log.provider_id` (email-era)? | (a) remove, (b) repurpose as push message id | Phase 1E |
| OD-4 | Department visibility: all active departments to all members (current) vs own-department-only | V4 hints scoped; recommend own-dept + is_active | Phase 1E |
| OD-5 | Auth architecture approval (Option A pending PoC) | A / B | Phase 1D |
| OD-6 | Admin sign-in method (stronger than employee codes) — V4 open | (a) real email magic link for admins only, (b) password, (c) both | Phase 1D/1F |
| OD-7 | Internal identity email format & uniqueness policy (synthetic) | uuid-based vs name-based | Phase 1E |
| OD-8 | Followup 09:30 (V4) vs 09:00 (V3): V4 wins; note the frontend mock already used 09:30 — resolved, recorded for traceability | — | closed |
| OD-9 | Named MC visibility requires workplace approval (V4 §09) — mask by default? | mask vs show | Phase 2 |
| OD-10 | Final department names, admin identities, hosting ownership, retention | organiser input | Phase 5 |
| Contradiction C-1 | V3 allowed admin historical corrections; V4 forbids → V4 wins; 1D RPC plan (correct_attendance) cancelled | — | closed |
| Contradiction C-2 | V3 profiles email NN UNIQUE vs V4 name-only → V4 wins; migration 0003 will be MODIFied in Phase 1E (never deployed, so in-place edit remains possible) | — | closed |
| Contradiction C-3 | V3 "test two admins in one department" pilot vs V4 fictional seeding — compatible; keep | — | closed |

---

## 15. Revised implementation roadmap (Part K)

| Phase | Scope | Depends on | Parallelisable? |
|---|---|---|---|
| **1R** (this) | Reconciliation, decision pack | — | — |
| **1D — Auth PoC** | §7 PoC on hosted dev (fictional), decision OD-5/OD-6, `generateLink`+`verifyOtp` verification, code-entropy/format freeze | 1R approval | Frontend merge prep (no backend dep) |
| **1E — Schema v2** | In-place migration edits (0003/0004/0006/0008) + new 0009/0010 + private helper schema + updated 1B/1C tests + new schema tests; static validation | 1D pass | 1F design doc in parallel |
| **1F — APIs** | `submit_attendance` RPC, employee/admin RPCs, masked projections, reporting RPCs, activation Edge Functions, subscribe/unsubscribe | 1E | Frontend contract stubs in parallel |
| **2 — Deploy & runtime tests** | Approved `db push`, hosted Auth dashboard config, execute 1B/1C/1E/1F suites, RLS probes, fix-forward migrations | 1F | — |
| **3 — Frontend integration** | api.js/auth.jsx swap, async states, login page | 2 (contract frozen at 1F) | Push service-worker scaffolding |
| **4 — Push automation** | Cron, worker, VAPID, delivery logs, device tests | 3 (real subscriptions) | QA plan writing |
| **5 — QA & release** | Cross-device acceptance, security review, production build, hosting, handover | 4 | Pitch/docs (other members) |

**MVP blockers (critical path):** 1D → 1E → 1F → 2 → 3. Push (4) can compress; reporting granularity can degrade to daily.
**Safe deferrals (without misrepresenting V4):** weekly/monthly granularity beyond daily; abuse-monitoring dashboards (keep counters); subscription rebinding UX polish; admin stronger-auth beyond chosen OD-6 minimum (documented as pre-deployment requirement, not MVP); audit history; historical membership snapshots. **Not deferrable / must not be claimed complete:** auth PoC, RLS masking, single-use codes, concurrency guarantees, hosted runtime tests.

---

## 16. Security and operational risks

1. **Activation code is the sole employee factor** — entropy, rate limiting, single-use and generic errors are load-bearing; a weak format (AR4821) is a real compromise vector. Mitigated by 40-bit code + throttling + 24h expiry.
2. **`generateLink`+`verifyOtp` pattern is documented but unproven in our project** — rate limits and behavioural edge cases (expired hash, email-confirm interplay) could force Option B late. PoC is deliberately early (1D).
3. **`verifyOtp` on behalf of a user mints a session for whoever holds the token_hash** — the Edge Function must only release it after code validation; treat token_hash like a bearer secret.
4. **Synthetic internal emails** — must never be surfaced in UI or treated as contact data; uniqueness policy needed (OD-7).
5. **Push subscription secrets at rest** — `p256dh`/`auth` columns are sensitive; RLS must never expose them (projection-only access via trusted API).
6. **Masked projections must be the only shared read path** — a raw broadened attendance policy would leak leave subtypes/timestamps; tested explicitly.
7. **Owner-bypass (no FORCE RLS) retained** — SQL-editor/maintainer trust model; acceptable for MVP, documented.
8. **Sessions vs codes:** regenerating codes doesn't revoke sessions (V4) — deactivation must therefore always pair `signOut(all)` with `is_active` gating.
9. **Operational:** Docker-less workflow means no local integration DB; runtime risk concentrated at Phase 2; fictional data only until workplace approval; MC naming visibility gated (OD-9).
10. **Repo process:** Phase 0–1C work is entirely uncommitted on one branch — risk of loss; recommend committing (with approval) before Phase 1D begins.

---

## 17. Git status

```
On branch feature/backend
Untracked (preserved, not committed per instructions):
  Document/Hadir_Database_Backend_Requirements_V4.pdf   (new this phase)
  Document/Hadir_System_Requirements_v3.pdf
  supabase/migrations/ (8 files, 0001–0008 — unmodified this phase)
  supabase/tests/phase1b_acceptance.sql                 (unmodified)
  supabase/tests/phase1c_rls_acceptance.sql             (unmodified)
  docs/BACKEND_SETUP.md, docs/API_CONTRACT.md           (unmodified per restrictions)
  docs/V4_RECONCILIATION.md                             (created this phase — only change)
```

No migrations modified, no tests modified, no frontend files touched, no remote SQL, no pushes, no commits.
