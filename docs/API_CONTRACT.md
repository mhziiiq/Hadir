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
