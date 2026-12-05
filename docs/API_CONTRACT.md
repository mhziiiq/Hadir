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
| `getSettings` / `saveSettings` | RPC `get_settings` / `update_settings` | Admin-only, own dept; validates working days and `reminder < followup < summary` |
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
