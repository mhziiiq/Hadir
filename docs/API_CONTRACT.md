# HADIR Frontend Integration Contract

Proposed backend contract based on:
- The frontend mock data layer (`frontend/src/lib/api.js` on `origin/frontend-ui`)
- `Document/Hadir_System_Requirements_v3.pdf` (sections 03–09)

This is the integration surface the frontend members will target when swapping `api.js` mock bodies for `supabase-js` calls. Function names and shapes intentionally mirror the mock so the frontend only replaces implementations, not call sites.

---

## 1. Auth differences: mock vs Supabase

| Aspect | Frontend mock (`auth.jsx` / `api.js`) | Actual Supabase Auth |
|---|---|---|
| Sign-in | `requestMagicLink(email)` returns the user **synchronously** and writes a fake session to localStorage — no email is sent | `supabase.auth.signInWithOtp({ email })` is async, returns immediately, and the user is signed in only **after clicking the emailed magic link** (or entering the OTP) |
| Session | localStorage object with 7-day expiry, survives reload via `storage` event | JWT access token (1 h default) + refresh token with rotation, handled by `supabase-js`; session persists across reloads via the library |
| Session events | `storage` event listener | `supabase.auth.onAuthStateChange` callback (`SIGNED_IN`, `SIGNED_OUT`, `TOKEN_REFRESHED`, …) |
| Sign out | `localStorage.removeItem` | `await supabase.auth.signOut()` — must also clear PWA-cached private data (Requirements §09) |
| User lookup | Mock checks the seeded user list; unknown email throws | Only provisioned users exist. Because **public signup is disabled**, unregistered emails receive no magic link — the UI "no account found" guidance still applies |
| User attributes | `user.user_id, name, role, department, active` from mock store | Identity comes from `auth.users`; `name, role, department_id, is_active` come from the `profiles` table joined via `user_id`. The frontend must read these from a profile fetch, not from the auth user object |
| Errors | Synchronous throw | Async errors: network failures, rate limits, expired/invalid magic link |

**Frontend change required:** `signInWithEmail` becomes fire-and-forget ("check your inbox"), `getSession` becomes `supabase.auth.getSession()` + profile fetch, and the session listener moves to `onAuthStateChange`. Sign-in no longer completes inside the same call.

---

## 2. Data model differences: mock vs PostgreSQL schema (Requirements v3 §04–07)

| Mock concept | PostgreSQL equivalent | Differences |
|---|---|---|
| `hadir_users` store: `user_id, name, email, role, department (code string), active` | `profiles` table: `user_id (uuid, PK, FK auth.users), department_id (uuid FK), name, email, role, is_active, created_at, deactivated_at` | Department becomes a UUID FK to `departments`, not a string code; `active` → `is_active`; department name resolved via join |
| Single `department` string list in settings | `departments` table (`department_id, name, code, is_active, created_at`) + `settings` (1:1) | Frontend must map `department_id` ↔ display name; department list comes from a query, not settings |
| `hadir_attendance`: `attendance_id, user_id, date, status, modes[], leave_type, submitted_at` | `attendance`: adds `department_id` (composite FK with `user_id`), `mix_status text[]`, `updated_at`, `updated_by` | Mock `modes` → `mix_status`; server sets `department_id`, timestamps and actor; `updated_at/updated_by` are new to the frontend (submitted card shows both per §09) |
| `hadir_settings`: single global object incl. `departments: ['DQS']`, `followup_time: '09:30'` | `settings` per department: `working_days smallint[]`, `reminder_time`, `followup_time`, `summary_time`, `reminders_enabled`, `updated_at` | **Settings are per-department, not global.** `departments` list removed from settings. **Default `followup_time` conflict: mock 09:30 vs spec 09:00 — spec wins, flagged to team** |
| `getDaySummary` derived client-side | Derived server-side or via RPC/view; Pending still never stored | Totals/response rate computed over *active eligible members*; MVP shows recorded responses for history (§07) |
| `notification_log` — none | `notification_log` table for reminder delivery/dedup | Server-only; no frontend surface |

Mock uses fictional users (`aisyah@hadir.app` etc.) — these remain the seed fixtures.

---

## 3. Operations → backend surface

| Mock function (api.js) | Backend surface | Auth/RLS rules (spec §08) |
|---|---|---|
| `requestMagicLink` / `getSession` / `signOut` | `supabase.auth` (OTP/magic link) | Public; unregistered email gets no link (signup disabled) |
| `getTodayRecord(userId)` | select `attendance` where `user_id = auth.uid()` and `date = today(MYT)` | RLS: employee reads own rows only |
| `submitAttendance(userId, payload)` | RPC `submit_attendance(status, mix_status, leave_type)` | Server derives actor, department and MYT date; atomic upsert on `(user_id, date)`; preserves `submitted_at`; unlimited same-day edits |
| `getAttendanceByDate(date, dept)` / `getAttendanceRange` | RLS-scoped select or RPC `dashboard` | Admin: own department only; cross-department rows invisible |
| `getAttendanceForUser` | select own history | Employee: own rows only |
| `getUsers(dept)` | RLS-scoped select on `profiles` | Admin: own department; employee sees own profile only |
| `addMember` | Edge Function `invite-employee` (`invite_employee(name, email)`) | Admin-only, own dept; provisions Auth identity + profile server-side; no self-registration |
| `updateMember` / `deactivateMember` | RPC `update_employee` / `set_active` | Admin-only, own dept, no role/department mutation; last-active-admin protection |
| `getSettings` / `saveSettings` | Scoped `settings` read / RPC `update_settings` | Eligible reads, admin-only own-department writes |
| `getDaySummary` | RPC/view `day_summary(date, department)` | Admin own dept; Pending derived |
| `toCSV` / exports | RPC `export_attendance(from, to)` | Admin own dept; **server must escape spreadsheet formula prefixes** (`=`, `+`, `-`, `@`) — mock only escapes quotes/commas |
| `whatsappSummary` | Built from `day_summary` client-side | No WhatsApp API in scope (§01); copy-to-clipboard stays client-side |

**Validation rules the backend enforces** (spec §03, §07) and the frontend should surface before submission: Mix requires 2–6 distinct options including ≥1 work arrangement (WIO/WOO/WFH); leave-only combinations (e.g. AL+EL) invalid; MC is standalone; `On Leave` requires a trimmed 1–30 char leave code; obsolete fields cleared (non-Mix → empty `mix_status`, non-leave → null `leave_type`).

---

## 4. Conventions

- Timezone: all dates are `Asia/Kuala_Lumpur` wall dates, derived **server-side**; the frontend's naive `+8h` offset is replaced by server derivation.
- Statuses: `WIO, WOO, WFH, Mix, On Leave, MC` (plus derived `Pending`) — identical to the mock's `ALL_STATUSES`.
- Realtime: dashboard refetch after mutation or realtime subscription (§08) — frontend polling interval can be removed once realtime is wired.
- Errors: RPCs raise documented error messages so the frontend can render the required loading/empty/error/success states (§09).

---

# V4 Read RPC Contracts (Phase 1E.6/1E.7 — pending runtime validation)

> **Status:** implemented in migration `0015_privacy_projections.sql`, statically validated only.
> Runtime behaviour (RLS scoping, masking output, SQLSTATE behaviour) is **NOT yet verified against a live database** — see `docs/V4_DATABASE_VERIFICATION.md` for the Phase 2 execution plan. These signatures supersede the V3-era table in section 3 above for read paths.

All five RPCs: EXECUTE granted to `authenticated` only (anon/PUBLIC revoked). Caller identity is `auth.uid()`; department is always **derived server-side** from the caller's profile — no client-supplied department arguments. Eligibility = active + activated profile in an active department (`hadir_internal.hadir_is_eligible()`).

## `department_attendance(target_date date default null)`

Returns today's masked department roster. `target_date`, if supplied, must equal today (past/future dates return no rows — history uses the history RPC).

Returns `TABLE(user_id uuid, name text, status text, work_modes text[], masked_leave_components smallint, responded boolean)`:
- `status`: `WIO | WOO | WFH | Mix | On Leave | Pending` — **`MC` is masked to `On Leave`** (OD-9, provisional); `Pending` is derived (absence of a record), never stored.
- `work_modes`: for `Mix`, the WIO/WOO/WFH elements only (leave subtypes masked).
- `masked_leave_components`: for `Mix`, the count of AL/EL/HL elements (no codes).
- Never returns: `leave_type` codes, `submitted_at`/`updated_at`, `updated_by`, `provider_email`, activation data, push secrets.

Errors: none expected beyond auth (zero rows when ineligible — eligibility enforced by checks, not errors).

## `department_attendance_summary()`

Returns `TABLE(total integer, responded integer, pending integer, response_rate numeric)`:
- `total` = eligible active+activated members **including administrators** (OD-1).
- `responded` = distinct eligible members with a record today; `Mix` counts as **one** response.
- `pending` = total − responded; `response_rate` = `responded/total×100` (1 decimal), **NULL when total = 0** (empty state).

## `department_attendance_history(from_date date, to_date date, granularity text default 'daily')`

`granularity`: `'daily' | 'weekly' | 'monthly'`. Returns `TABLE(bucket date, records integer, wio integer, wfh integer, woo integer, mix integer, on_leave integer, pending_derived integer)`:
- Totals count attendance **records, not unique employees**.
- `wio` counts exact WIO only (Mix never included).
- `on_leave` includes MC (masked; MC is indistinguishable in shared counts).
- `pending_derived` is NULL for all buckets (reserved; historical pending requires snapshots).
- **No response-rate output** for historical ranges (V4 forbids current-eligibility denominators).

## `personal_attendance(from_date date, to_date date)`

**Own records only** (`user_id = auth.uid()` enforced). Returns full detail: `TABLE(attendance_id uuid, date date, status text, mix_status text[], leave_type text, submitted_at timestamptz, updated_at timestamptz)` — includes own `leave_type` code and own MC unmasked (V4 §08). Ordered by date descending.

## `department_directory()`

Returns `TABLE(user_id uuid, name text, role text, is_active boolean, activated boolean)`:
- Employees: eligible co-members only.
- Admins: full own-department roster including inactive and unactivated members (administration).
- **Never returns `provider_email`** (synthetic identities are internal).

## Removed from the V3 contract

`correct_attendance` (historical correction — V4 forbids), CSV export, email invitations, email reminders, `toCSV`/`whatsappSummary` server equivalents. Mutation RPCs (`submit_attendance`, `update_employee`, `deactivate_employee`, `update_settings`) and activation Edge Functions are **Phase 1F** — signatures will be appended here once implemented.

### Frontend integration notes (column-level grants)

- `profiles` uses a **column-level SELECT grant** (0016): `select('*')` may be rejected because it expands to the ungranted `provider_email` column. The frontend must either enumerate permitted columns explicitly or use the `department_directory()` RPC (recommended — it is the masked, supported path).
- All five read RPCs above are **pending runtime validation**: signatures and response shapes are implemented and statically validated only; verify against the live disposable project in Phase 2 before frontend integration (Phase 3).
- OD-6 (administrator sign-in method) and OD-9 (MC masking) remain **provisional team decisions**; OD-9 is implemented as the privacy-preserving default (MC → On Leave in all shared reads).

---

# Mutation RPC: `submit_attendance` (Phase 1F.1 — pending runtime validation)

> **Status:** implemented in migration `0019`, statically validated only. Runtime verification pending disposable deployment. Frontend can code against this contract; verify at Phase 2 integration.

## Signature

```sql
public.submit_attendance(
  p_status     text,             -- 'WIO' | 'WOO' | 'WFH' | 'Mix' | 'On Leave' | 'MC'
  p_mix_status text[] default '{}',   -- Mix choices (WIO/WOO/WFH/AL/EL/HL)
  p_leave_type text  default null     -- leave code, required for 'On Leave'
)
returns table (date date, status text, mix_status text[], leave_type text,
               submitted_at timestamptz, updated_at timestamptz)
```

**Server-derived (never client-supplied):** user identity, department, attendance date (MYT via `hador_internal.my_today()`), timestamps, actor. Eligibility (active + activated + active department) enforced before any write.

## Behaviour

- **First submission:** inserts; `submitted_at = now()`.
- **Same-day edit (unlimited):** atomic upsert on `UNIQUE(user_id, date)`; **`submitted_at` preserved**; `updated_at`/`updated_by` refreshed.
- **Status transitions clear irrelevant fields:** non-Mix → `mix_status = '{}'`; non-On-Leave → `leave_type = NULL`.
- **Non-working days allowed** (working_days gate reminders only).
- **Validation:** existing table CHECK constraints (status allowlist incl. Pending rejection, `hador_internal.mix_valid` rules, leave_type rules) — identical rules to the read model.
- **Historical records:** only `(caller, today)` is ever writable; no path to other users or past dates (admins cannot submit for anyone else).

## Response example

```json
{ "date": "2026-12-06", "status": "Mix", "mix_status": ["WIO","AL"],
  "leave_type": null, "submitted_at": "2026-12-06T01:23:45.678+00:00",
  "updated_at": "2026-12-06T04:56:78.901+00:00" }
```

## Error contract

| SQLSTATE | Errcode raised | Meaning |
|---|---|---|
| 42501 | `AUTHENTICATION_REQUIRED` | no JWT (defence in depth; EXECUTE already revoked for anon) |
| 42501 | `CALLER_NOT_ELIGIBLE` | inactive / unactivated / inactive-department caller |
| 23514 | `VALIDATION_FAILED: <constraint message>` | status/Mix/leave validation (maps CHECK violations; `Pending`/unknown statuses and invalid Mix rejected here) |
| 23505 | `ATTENDANCE_ALREADY_RECORDED` | unique violation (unexpected: upsert handles same-day edits) |

## Frontend usage (Supabase JS)

```js
const { data, error } = await supabase.rpc('submit_attendance', {
  p_status: 'Mix',
  p_mix_status: ['WIO', 'AL'],   // omit for non-Mix (default [])
  // p_leave_type: 'AL',         // required for 'On Leave' only
})
if (error) {
  // error.message contains the errcode; map 42501 → session/eligibility,
  // 23514 → validation (show field errors)
} else {
  // data[0]: the caller's own saved record (own timestamps for the
  // "submitted card": original + latest, per V4 §09)
}
```

---

# Employee management (Phase 1F.2)

## `POST /functions/v1/register-employee`

Send the signed-in administrator's access JWT as `Authorization: Bearer <jwt>`, the project publishable or anon key as `apikey`, and a JSON body:

```json
{"name":"New Employee","request_id":"add853e1-64fc-4d4c-a67b-1ec97d384468"}
```

Use `crypto.randomUUID()` once per intended employee. Reuse that ID and the same name when retrying, including after a timeout or `502`. Names are trimmed, nonblank, up to 120 characters, and free of control characters. Different request IDs may use the same name. The server derives the actor's department and sets the employee role and initial lifecycle. A successful request or replay returns HTTP `201` and exactly `{user_id, name, role: "employee", is_active: true, activated: false}` describing the original creation. Use the department directory for current state.

The endpoint handles CORS preflight with `OPTIONS`. Handler error responses have one `error` field. Codes are `401 AUTHENTICATION_REQUIRED`, `403 ADMIN_NOT_ELIGIBLE`, `405 METHOD_NOT_ALLOWED`, `409 REQUEST_CONFLICT`, `422 VALIDATION_FAILED`, and `502 REGISTRATION_RETRY_REQUIRED`. The Edge gateway may issue its own authentication response.

The `reserve_employee_registration`, `reconcile_employee_registration`, and `finalize_employee_registration` RPCs are service-role-only. Each rechecks the verified actor under database locks. Finalization takes the Auth UUID and email from the identity matched to the private reservation and trusted provider metadata. The client receives the employee UUID and creation fields.

Disposable runtime acceptance passed 95/95 assertions. Recovery checks replayed real committed operations through Edge. A genuine expired-signed-JWT request is deferred. Hosted transport fault injection was outside the test coverage.

## Authenticated management RPCs

| RPC | Response row |
| --- | --- |
| `update_employee_name(p_target_user_id, p_name)` | `{user_id, name}` |
| `deactivate_employee(p_target_user_id)` | `{user_id, is_active, deactivated_at, revoked_codes, disabled_subscriptions}` |
| `reactivate_employee(p_target_user_id)` | `{user_id, is_active, activated}` |

These RPCs require an eligible administrator and a same-department employee target. Deactivation blocks protected HADIR access, revokes outstanding activation codes, and disables push subscriptions atomically. Attendance history is preserved. Reactivation preserves `activated_at`. Revoked codes and disabled subscriptions stay retired. An inactive-to-active transition requires a fresh native Supabase session created after the cutoff. Existing sessions, including sessions created while inactive and old sessions whose JWT has been refreshed, remain ineligible for protected HADIR resources. Repeating reactivation for an active employee preserves the current cutoff. The cutoff controls HADIR application access. Native session refresh remains governed by Supabase Auth.


## Batch A (Phase 1F.3?1F.6)

Disposable acceptance passed 59/59 genuine SDK assertions. Production deployment is a separate step.

**Issue activation code.** `POST /functions/v1/generate-activation-code` accepts `{user_id}` and the signed-in administrator's bearer JWT. The employee must be active and in the administrator's department. HTTP 201 returns `{code, expires_at}`. The eight-character Crockford code is returned once and expires in 24 hours. Issuing another code revokes the previous outstanding code, including an in-progress claim. Errors are 401 `AUTHENTICATION_REQUIRED`, 403 `NOT_ALLOWED`, 422 `VALIDATION_FAILED`, or 503 `ACTIVATION_ISSUE_UNAVAILABLE`.

**Redeem activation code.** `POST /functions/v1/redeem-activation-code` accepts `{code}` without a user JWT. Send the project anon or publishable key as `apikey` for both Edge functions. Redemption accepts lower case, spaces, hyphens, and Crockford aliases O?0 and I/L?1. HTTP 200 returns exactly `{access_token, refresh_token, expires_in, token_type}`. Use the access and refresh tokens with Supabase `auth.setSession`. The application response omits the Auth user object and email fields. Supabase's native JWT carries a standard email claim, which the UI should never display or log. [Supabase JWT claims](https://supabase.com/docs/guides/auth/jwt-fields)

Missing, invalid, expired, claimed, used and revoked codes have one response, 401 `INVALID_OR_EXPIRED_CODE`. When the durable global budget of 120 code-shaped attempts per minute is exhausted, the service returns 429 `TRY_AGAIN_LATER`. A server or uncertain Auth/database outcome returns 503 `ACTIVATION_UNAVAILABLE`. The administrator can reissue a fresh code after such a failure. The service keeps an uncertain claim closed and returns credentials only after successful finalization. Returning employees retain their original `activated_at` and receive a new native session that must pass the existing HADIR cutoff. The cutoff governs application access independently of native token refresh.

**Settings.** Signed-in eligible administrators call `update_settings(p_working_days, p_reminder_time, p_followup_time, p_summary_time, p_reminders_enabled)`. Send all fields. Days are distinct ISO weekdays from 1 through 7, with at least one day. Times are MYT wall-clock strings with `reminder < followup < summary`; each is before 24:00. The RPC updates only the caller's department and returns its settings row with server-assigned `updated_by` and `updated_at`. Read settings via the existing scoped `settings` table. Validation uses SQLSTATE `22023`, authorization `42501`, and a missing settings row `P0002`.

**Push devices.** An eligible user calls `register_push_subscription(p_endpoint, p_p256dh, p_auth)` with the browser endpoint and unpadded base64url keys, and receives a subscription UUID. Each endpoint and key set identifies one device. Repeating the same registration returns the same UUID, and a different endpoint supports another device. A cross-user endpoint or changed keys for a known endpoint returns `23505 SUBSCRIPTION_CONFLICT`, including for inactive rows. For a conflict caused by local device changes, obtain a fresh browser subscription. Unsupported URLs and malformed keys return `22023 VALIDATION_FAILED`. The allowlist accepts the supported Google FCM, Mozilla Autopush, Apple Web Push and Windows WNS HTTPS endpoint patterns. The delivery worker must enforce the same allowlist at send time, disable redirects, and prevent private, loopback, link-local and reserved destinations through network egress controls.

`remove_push_subscription(p_subscription_id)` disables an active subscription belonging to the caller and returns `true` when it changed state. It returns `false` for a missing, inactive, or foreign ID. Store the UUID locally for removal. Removal preserves the subscription row and its notification history. Both RPCs use the existing profile eligibility and session cutoff checks. No endpoint, subscription keys, plaintext codes, or hashes are returned by application read surfaces.

## submit_attendance contract sync (0019 final implementation)

- **Locking:** department `FOR SHARE` → caller profile `FOR SHARE` → eligibility recheck → upsert (department-first/profile-second order, consistent across mutation APIs).
- **Error contract (final):** `42501 AUTHENTICATION_REQUIRED` / `42501 CALLER_NOT_ELIGIBLE` (incl. after-lock recheck) / `23514 VALIDATION_FAILED` (status/Mix/leave) / `23505 ATTENDANCE_ALREADY_RECORDED` / `P0001 ATTENDANCE_WRITE_FAILED` (row not returned).
- **Runtime status:** acceptance suite `phase1f1_submit_attendance.sql` **passed** on the disposable project; nine rollback verification counts confirmed zero.

**Phase 1F.1 recorded:** migration 0019 deployed (19/19), acceptance suite passed, clean rollback verified.
