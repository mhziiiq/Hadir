# HADIR frontend integration contract

## Client setup and sessions

The Vite app needs three public values: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (a legacy anon key may be used as its value) and `VITE_HADIR_VAPID_PUBLIC_KEY`. The last value must match the notification worker's VAPID public key. Keep service-role keys, the activation HMAC key, worker authorization and the VAPID private key on the server.

Create a single Supabase client with the URL and publishable key. Enable SDK session persistence and auto-refresh in the browser. On startup use `auth.getSession()`, subscribe to `onAuthStateChange`, and load the caller's authorized profile with explicit columns. Use `profiles.name`, `role`, and `department_id` for the UI. Supabase user metadata is unsuitable for authorization. Provisioned administrators use `signInWithPassword` for the MVP. Employees use code-only activation and install its credentials with `auth.setSession({ access_token, refresh_token })`. On logout clear protected in-memory data and any private cache. An Auth session can still exist when HADIR denies access. When an employee becomes ineligible, clear protected UI and offer fresh activation when their administrator reactivates them.

## API wiring checklist

| Screen or operation | Call |
| --- | --- |
| Personal history | `personal_attendance(from_date, to_date)`, with server-derived MYT dates from attendance responses where available |
| Submit or edit today | `submit_attendance({p_status, p_mix_status, p_leave_type})`, returning one row. Refresh personal and shared views afterwards. |
| Shared dashboard | `department_attendance()`, `department_attendance_summary()`, and `department_attendance_history(from_date, to_date, granularity)`. Use these masked RPCs for other employees. |
| Employee list | `department_directory()`. Administrators see their full own-department roster. |
| Employee management | `register-employee`, `update_employee_name`, `deactivate_employee`, and `reactivate_employee`. Retain the same registration UUID across retries. |
| Activation | `generate-activation-code` with the administrator's JWT. `redeem-activation-code` with the code and the project API key. |
| Settings | Read the scoped `settings` table. Write through `update_settings` as a same-department admin. Default MYT times are 08:00, 09:30, and 10:00. |
| Push preferences | Register the browser subscription with `register_push_subscription`; retain its returned UUID for `remove_push_subscription`. |

Edge calls use the project API key and the signed-in bearer JWT where required. Use async loading, empty and error states. Refetch affected RPCs after mutations and when the app regains focus. `Pending` is derived. Keep company-wide exports, email invitations, attendance backdating, role changes and department transfers outside this MVP. For new Mix use exactly two ordered choices, `[AM, PM]`, with at least one work mode. On Leave requires a trimmed 1?30 character subtype.

# V4 read RPC contracts

> Disposable runtime coverage is recorded in `docs/V4_DATABASE_VERIFICATION.md`.

All five RPCs: EXECUTE granted to `authenticated` only (anon/PUBLIC revoked). Caller identity is `auth.uid()`; department is always **derived server-side** from the caller's profile — no client-supplied department arguments. Eligibility = active + activated profile in an active department (`hadir_internal.hadir_is_eligible()`).

## `department_attendance(target_date date default null)`

Returns today's masked department roster. `target_date`, if supplied, must equal today (past/future dates return no rows — history uses the history RPC).

Returns `TABLE(user_id uuid, name text, status text, work_modes text[], masked_leave_components smallint, responded boolean, mix_periods text[])`:
- `status`: `WIO | WOO | WFH | Mix | On Leave | Pending` — **`MC` is masked to `On Leave`** (OD-9, provisional); `Pending` is derived (absence of a record), never stored.
- `work_modes`: for `Mix`, the WIO/WOO/WFH elements only (leave subtypes masked).
- `masked_leave_components`: for `Mix`, the count of AL/EL/HL elements (no codes).
- `mix_periods`: for a marked AM/PM Mix, return the two masked values in AM, PM order. WIO/WOO/WFH pass through, and AL/EL/HL each become `On Leave` in their original position. For example, `['AL','WIO']` projects as `['On Leave','WIO']` and `['WIO','AL']` as `['WIO','On Leave']`. It is `null` for legacy Mix and every other status. Render legacy Mix with the existing `work_modes` and masked count.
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

**Own records only** (`user_id = auth.uid()` enforced). Returns full detail: `TABLE(attendance_id uuid, date date, status text, mix_status text[], leave_type text, submitted_at timestamptz, updated_at timestamptz, mix_is_am_pm boolean)` — includes own `leave_type` code and own MC unmasked (V4 §08). Ordered by date descending. For Mix, use raw `mix_status` as AM/PM only when `mix_is_am_pm=true`. Legacy arrays retain their values and stored order, including legacy arrays of length two.

## `department_directory()`

Returns `TABLE(user_id uuid, name text, role text, is_active boolean, activated boolean)`:
- Employees: eligible co-members only.
- Admins: full own-department roster including inactive and unactivated members (administration).
- **Never returns `provider_email`** (synthetic identities are internal).

## Removed from the V3 contract

`correct_attendance` (historical correction — V4 forbids), CSV export, email invitations, email reminders, `toCSV`/`whatsappSummary` server equivalents. Mutation RPCs (`submit_attendance`, `update_employee`, `deactivate_employee`, `update_settings`) and activation Edge Functions are **Phase 1F** — signatures will be appended here once implemented.

### Frontend integration notes (column-level grants)

- `profiles` uses a **column-level SELECT grant** (0016): `select('*')` may be rejected because it expands to the ungranted `provider_email` column. The frontend must either enumerate permitted columns explicitly or use the `department_directory()` RPC (recommended — it is the masked, supported path).
- The read RPCs were verified on disposable. Use the recorded runtime results for rollout decisions.
- OD-6 (administrator sign-in method) and OD-9 (MC masking) remain **provisional team decisions**; OD-9 is implemented as the privacy-preserving default (MC → On Leave in all shared reads).

---

# Mutation RPC: `submit_attendance` (Phase 1F.1)

> Migration 0019 passed the disposable attendance mutation suite. Migration 0023 is applied and verified on disposable only. The AM/PM fields require 0023.

## Signature

```sql
public.submit_attendance(
  p_status     text,             -- 'WIO' | 'WOO' | 'WFH' | 'Mix' | 'On Leave' | 'MC'
  p_mix_status text[] default '{}',   -- ordered [AM, PM] (WIO/WOO/WFH/AL/EL/HL)
  p_leave_type text  default null     -- leave code, required for 'On Leave'
)
returns table (date date, status text, mix_status text[], leave_type text,
               submitted_at timestamptz, updated_at timestamptz)
```

**Server-derived (never client-supplied):** user identity, department, attendance date (MYT via `hadir_internal.my_today()`), timestamps, actor. Eligibility (active + activated + active department) enforced before any write.

## Behaviour

- **First submission:** inserts; `submitted_at = now()`.
- **Same-day edit (unlimited):** atomic upsert on `UNIQUE(user_id, date)`; **`submitted_at` preserved**; `updated_at`/`updated_by` refreshed.
- **Status transitions clear irrelevant fields:** non-Mix → `mix_status = '{}'` and the AM/PM marker clears; non-On-Leave → `leave_type = NULL`.
- **Non-working days allowed** (working_days gate reminders only).
- **Mix validation (0023):** pass exactly two distinct values in `[AM, PM]` order. Each value is WIO/WOO/WFH/AL/EL/HL and at least one is WIO/WOO/WFH. MC is standalone. Preserve order on input and output. Invalid Mix returns SQLSTATE `23514`. The submit response shape is unchanged. A successful explicit same-day edit to Mix marks the edited row as AM/PM. Historical legacy rows keep their original meaning and arrays.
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
  p_mix_status: ['WIO', 'AL'],   // AM WIO, PM AL. Omit for non-Mix (default []).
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


## Batch A (Phases 1F.3 through 1F.6)

Disposable acceptance passed 59/59 genuine SDK assertions. Production deployment is a separate step.

**Issue activation code.** `POST /functions/v1/generate-activation-code` accepts `{user_id}` and the signed-in administrator's bearer JWT. The employee must be active and in the administrator's department. HTTP 201 returns `{code, expires_at}`. The eight-character Crockford code is returned once and expires in 24 hours. Issuing another code revokes the previous outstanding code, including an in-progress claim. Errors are 401 `AUTHENTICATION_REQUIRED`, 403 `NOT_ALLOWED`, 422 `VALIDATION_FAILED`, or 503 `ACTIVATION_ISSUE_UNAVAILABLE`.

**Redeem activation code.** `POST /functions/v1/redeem-activation-code` accepts `{code}` without a user JWT. Send the project anon or publishable key as `apikey` for both Edge functions. Redemption accepts lower case, spaces, hyphens, and Crockford aliases O to 0 and I/L to 1. HTTP 200 returns exactly `{access_token, refresh_token, expires_in, token_type}`. Use the access and refresh tokens with Supabase `auth.setSession`. The application response omits the Auth user object and email fields. Supabase's native JWT carries a standard email claim, which the UI should never display or log. [Supabase JWT claims](https://supabase.com/docs/guides/auth/jwt-fields)

Missing, invalid, expired, claimed, used and revoked codes have one response, 401 `INVALID_OR_EXPIRED_CODE`. When the durable global budget of 120 code-shaped attempts per minute is exhausted, the service returns 429 `TRY_AGAIN_LATER`. A server or uncertain Auth/database outcome returns 503 `ACTIVATION_UNAVAILABLE`. The administrator can reissue a fresh code after such a failure. The service keeps an uncertain claim closed and returns credentials only after successful finalization. Returning employees retain their original `activated_at` and receive a new native session that must pass the existing HADIR cutoff. The cutoff governs application access independently of native token refresh.

**Settings.** Signed-in eligible administrators call `update_settings(p_working_days, p_reminder_time, p_followup_time, p_summary_time, p_reminders_enabled)`. Send all fields. Days are distinct ISO weekdays from 1 through 7, with at least one day. Times are MYT wall-clock strings with `reminder < followup < summary`; each is before 24:00. The RPC updates only the caller's department and returns its settings row with server-assigned `updated_by` and `updated_at`. Read settings via the existing scoped `settings` table. Validation uses SQLSTATE `22023`, authorization `42501`, and a missing settings row `P0002`.

**Push devices.** An eligible user calls `register_push_subscription(p_endpoint, p_p256dh, p_auth)` with the browser endpoint and unpadded base64url keys, and receives a subscription UUID. Each endpoint and key set identifies one device. Repeating the same registration returns the same UUID, and a different endpoint supports another device. A cross-user endpoint or changed keys for a known endpoint returns `23505 SUBSCRIPTION_CONFLICT`, including for inactive rows. For a conflict caused by local device changes, obtain a fresh browser subscription. Unsupported URLs and malformed keys return `22023 VALIDATION_FAILED`. The allowlist accepts the supported Google FCM, Mozilla Autopush, Apple Web Push and Windows WNS HTTPS endpoint patterns. The delivery worker must enforce the same allowlist at send time, disable redirects, and prevent private, loopback, link-local and reserved destinations through network egress controls.

`remove_push_subscription(p_subscription_id)` disables an active subscription belonging to the caller and returns `true` when it changed state. It returns `false` for a missing, inactive, or foreign ID. Store the UUID locally for removal. Removal preserves the subscription row and its notification history. Both RPCs use the existing profile eligibility and session cutoff checks. No endpoint, subscription keys, plaintext codes, or hashes are returned by application read surfaces.

## submit_attendance contract sync (0019 final implementation)

- **Locking:** department `FOR SHARE` → caller profile `FOR SHARE` → eligibility recheck → upsert (department-first/profile-second order, consistent across mutation APIs).
- **Error contract (final):** `42501 AUTHENTICATION_REQUIRED` / `42501 CALLER_NOT_ELIGIBLE` (incl. after-lock recheck) / `23514 VALIDATION_FAILED` (status/Mix/leave) / `23505 ATTENDANCE_ALREADY_RECORDED` / `P0001 ATTENDANCE_WRITE_FAILED` (row not returned).
- **Runtime status:** acceptance suite `phase1f1_submit_attendance.sql` **passed** on the disposable project; nine rollback verification counts confirmed zero.

**Phase 1F.1 recorded:** migration 0019 deployed (19/19), acceptance suite passed, clean rollback verified.

## PWA and notification contract

Disposable integration passed the 31-assertion frontend-path smoke. Use the configured disposable Supabase URL and project publishable/anon key. Set `VITE_HADIR_VAPID_PUBLIC_KEY` to the stable public key supplied by the maintainer. The authorized worker also returns this public value in `x-hadir-vapid-public-key`. Scheduled pushes are off pending approval of the GitHub Actions fallback. Browser delivery still needs frontend verification.

Serve the app over HTTPS. Link a manifest with a stable `id`, `name`, `short_name`, `start_url`, `scope`, `display: "standalone"`, and app icons including 192x192 and 512x512 variants. Register a same-origin service worker in the app scope. Cache only public static assets. Never cache Auth calls, attendance, employee lists, or any authenticated response. On iOS/iPadOS 16.4 or later the user must add the web app to the Home Screen, open that installed app, and request notification permission from a user gesture. Integrate support detection for `serviceWorker`, `PushManager` and `Notification`; handle unsupported, denied and dismissed states without repeated prompts. [WebKit iOS Web Push requirements](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

Call this from the user's opt-in click. `vapidPublicKey` is the base64url-decoded public key as a `Uint8Array`.

```js
if (await Notification.requestPermission() !== 'granted') return
const worker = await navigator.serviceWorker.ready
const subscription = await worker.pushManager.getSubscription()
  ?? await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidPublicKey })
const { endpoint, keys } = subscription.toJSON()
if (!endpoint || !keys?.p256dh || !keys?.auth) throw new Error('Incomplete browser subscription')
const { data: id, error } = await supabase.rpc('register_push_subscription', {
  p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth,
})
if (error) throw error
// Save id for this account and browser installation.
```

For explicit opt-out, call `remove_push_subscription({p_subscription_id: id})` and call `subscription.unsubscribe()` on the browser device. Clear the stored UUID after successful removal flow. On shared devices, unsubscribe on sign-out while still authorized where possible. When switching accounts, ensure the browser creates a fresh endpoint. The backend rejects reassigning an endpoint across accounts.

The service worker receives JSON `{v: 1, kind, title, body, destination}`. The pair `kind/destination` is `reminder/attendance`, `followup/attendance` or `summary/admin-summary`. Title is `HADIR`. The summary body contains aggregate response counts, and the other bodies are generic. There are no names, statuses, identifiers, or arbitrary URLs. In the `push` event, validate the version and allowed pair, then call `event.waitUntil(self.registration.showNotification(title, {body, data: {destination}}))`. In `notificationclick`, close the notification and map the destination through a fixed same-origin route map owned by the frontend. Focus/navigate an existing app window or use `clients.openWindow` for that approved route. Route guards must recheck the native session and HADIR eligibility before fetching protected data. Discard unknown destinations.
