# HADIR Phase 1E.6 — Privacy-Masked Projections

**Migration:** [0015_privacy_projections.sql](../supabase/migrations/20261205155029_0015_privacy_projections.sql) · **Status:** local only, static-validated, not deployed.

## 1. Read contracts (function signatures)

| Function | Returns | Security model |
|---|---|---|
| `public.department_attendance(target_date date default null)` | TABLE(user_id, name, status, work_modes text[], masked_leave_components smallint, responded boolean) | **SECURITY INVOKER** — underlying RLS applies to the caller; PLUS explicit `hadir_is_eligible()` + own-department checks inside |
| `public.department_attendance_summary()` | TABLE(total, responded, pending integer, response_rate numeric) | Same (invoker + explicit checks) |
| `public.department_attendance_history(from_date date, to_date date, granularity text default 'daily')` | TABLE(bucket date, records, wio, wfh, woo, mix, on_leave, pending_derived integer) | Same (invoker + explicit checks) |
| `public.personal_attendance(from_date date, to_date date)` | TABLE(attendance_id, date, status, mix_status text[], leave_type, submitted_at, updated_at) | **SECURITY DEFINER, `set search_path = ''`** + explicit `auth.uid()` + eligibility checks as the enforcement |
| `public.department_directory()` | TABLE(user_id, name, role, is_active, activated boolean) | Same (definer + explicit checks) |

View `public.v_department_attendance` — `security_invoker = true` (PG15+), **no client grants** (RPC-only consumption, so no alternative raw read path exists).

EXECUTE on all five RPCs: authenticated only (PUBLIC/anon revoked).

## 2. Returned columns and masked fields

**Shared (department) records — masked:**
- `status`: derived **Pending** for members without a record; **MC → 'On Leave' (OD-9)**; AL/EL/HL appear only as `On Leave` (the raw `leave_type` column is never selected); Mix unchanged as `Mix`.
- `work_modes`: for Mix, the array of WIO/WOO/WFH elements only — **leave components masked** to `masked_leave_components` (count, no codes).
- **Never exposed:** `leave_type` codes, submission/update timestamps, `updated_by`, `provider_email`, activation-code data, push secrets.
- `department_attendance_history`: counts **records not unique employees** (V4 §09); `wio` counts exact WIO only (Mix never); `on_leave` includes MC (masked, indistinguishable); Mix counts once; **no historical response rate** (no `distinct` denominators — V4 forbids current-eligibility retro-rates without snapshots); `pending_derived` reserved for today only (null for past buckets).
- `department_attendance_summary`: total = eligible active+activated **including admins**; responded = distinct eligible members with a record; pending = total − responded; rate with null empty-state.
- `department_directory`: name, role, lifecycle booleans only — **no provider_email**; admins see inactive/unactivated members (management), employees see eligible co-members.

**Own records — full detail:** `personal_attendance` returns own `mix_status`, `leave_type`, `submitted_at`, `updated_at` (MC unmasked, per V4 §08 "personal attendance may include own leave code"). Own raw-row SELECT policy (0014) also remains.

## 3. OD-9 status (documented as provisional)

Implemented as the privacy-preserving default: MC → On Leave in **all shared records including admin-facing projections**; AL/EL/HL → On Leave; Mix retains work modes while masking leave subtypes; own records retain full detail. **Subject to final team confirmation** (workplace approval also gates named-MC visibility per V4 §09).

## 4. Enforcement demonstration (identity, department, activation)

How caller identity/department/activation are enforced per path:

- **Invoker RPCs + view (`security_invoker = true`)**: the view and `department_attendance*` functions execute as the **caller** — Postgres applies `profiles`/`attendance` RLS with the caller's JWT (`auth.uid()`), so cross-department rows are filtered by policy; additionally the WHERE clauses re-check `hadir_current_department_id()` and `hadir_is_eligible()` (belt-and-braces: even a misconfigured policy leaves the explicit checks scoping output). Anonymous callers fail (no grants to anon; EXECUTE is authenticated-only).
- **Definer RPCs (`personal_attendance`, `department_directory`)**: the owner bypasses RLS, therefore the **explicit WHERE predicates are the security boundary** — `user_id = auth.uid()` (personal) / `department_id = hadir_current_department_id() AND hadir_is_eligible()` (directory); fixed `search_path = ''`, fully qualified names, no dynamic SQL. Activation status enforced via `hadir_is_eligible()` (requires `activated_at IS NOT NULL`).
- **No alternate raw path:** the view has no grants; the only client-facing read functions are the five RPCs; raw table SELECT policies expose own rows only; sensitive tables have zero client access.

## 5. Static validation

All 15 migrations grammar+sequential OK. Projection-specific checks: `security_invoker = true`; MC-mask present; view exposes **no** `leave_type`/timestamps; history counts records (no `distinct`), no `response_rate`; definer RPCs have `search_path = ''`; no grant on the view; directory has no `provider_email`; own-detail includes full columns; EXECUTE authenticated-only ×5. **Runtime output shapes and RLS filtering unverified until Phase 2/1E.7.**

## 6. Runtime regression test requirements (Phase 1E.7 matrix)

| # | Test | Expected |
|---|---|---|
| P1 | eligible employee: `department_attendance()` | own-dept roster, masked columns only |
| P2 | shared view/RPC leak scan | no `leave_type`, no timestamps, no MC distinct, no `provider_email` in any result set |
| P3 | OD-9 masking | MC row renders as On Leave; Mix shows work modes + leave count only |
| P4 | `personal_attendance` own | full detail incl. own MC + leave codes |
| P5 | cross-department RPC call | zero rows (department derived, not accepted) |
| P6 | summary math | total incl. admins; Mix=1; pending=total−responded; rate null when total=0 |
| P7 | history granularity | daily/weekly/monthly buckets; records-not-people; wio exact-only; on_leave includes MC; no rate column |
| P8 | unactivated user RPC | zero rows / error (eligibility check) |
| P9 | anonymous RPC | permission denied (no EXECUTE) |
| P10 | view direct select | permission denied (no grants) |
| P11 | directory | employees: eligible co-members only; admins: full roster; no provider_email |
| P12 | activation_codes/push_subscriptions/notification_log via client | 42501 across all roles |

Plus reworked 1B/1C suites (fixtures → `provider_email`; helper paths; new policy expectations) and 0009/0013 constraint tests (one-live-code, outstanding-digest, claim state machine, active-endpoint uniqueness).

## 7. Remaining unresolved decisions

OD-9 final confirmation; OD-6 admin auth (1F); directory member-state visibility for admins (flagged); `pending_derived` semantics for the today bucket (frontend contract detail, Phase 3).

### Column-level grant caveat (0016, Phase 1E.7)

The `profiles` table grant is **column-level** (0016): clients selecting `*` from `profiles` may be **rejected** by PostgreSQL, because `SELECT *` expands to all columns including the ungranted `provider_email`. **Frontend integration rule:** never query `profiles` with `select('*')`; always enumerate the permitted columns (`user_id, department_id, name, role, is_active, activated_at, created_at, deactivated_at`) — or, preferably, use the **`department_directory()` RPC**, which is the supported masked path and is unaffected by the column-level grant. This behaviour is design-intended and must be runtime-verified in Phase 2.
