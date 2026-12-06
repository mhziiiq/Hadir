# HADIR Phase 1E.5 — Full RLS and Permissions Redesign

**Migration:** [0014_rls_v4_redesign.sql](../supabase/migrations/20261205155024_0014_rls_v4_redesign.sql) · **Status:** local only, static-validated, not deployed.

## 1. The standing CRITICAL leak — removed

`attendance_select_dept_admin` (0008) granted administrators **raw** department-wide attendance reads — exposing every member's `leave_type`, `mix_status` subtypes and submission timestamps. **Dropped** in 0014. Administrators now read shared attendance **only** through the masked projection (0015, Phase 1E.6). This was the last open CRITICAL finding from the 1E.1 audit.

## 2. Final RLS policy inventory (after 0014)

| Table | Policy | Operation | TO | USING |
|---|---|---|---|---|
| departments | `departments_select_own` | SELECT | authenticated | `department_id = hadir_current_department_id() AND hadir_is_eligible()` |
| profiles | `profiles_select_self` | SELECT | authenticated | `user_id = auth.uid() AND hadir_is_eligible()` |
| profiles | `profiles_select_dept_admin` | SELECT | authenticated | `hadir_is_eligible_admin() AND department_id = hadir_current_department_id()` |
| attendance | `attendance_select_self` | SELECT | authenticated | `user_id = auth.uid() AND hadir_is_eligible()` |
| settings | `settings_select_own_department` | SELECT | authenticated | `department_id = hadir_current_department_id() AND hadir_is_eligible()` |
| activation_codes | — | — | — | **no policies (server-only)** |
| push_subscriptions | — | — | — | **no policies (server-only)** |
| notification_log | — | — | — | **no policies (server-only)** |

Dropped by 0014: `departments_select_active_members`, old `profiles_select_self`/`profiles_select_dept_admin`, `attendance_select_dept_admin`, old `attendance_select_self`, old `settings_select_own_department` (all recreated tightened).

**No client INSERT/UPDATE/DELETE policies exist anywhere. Direct client mutations are denied** (revoked table-level + no policies). Role changes and department provisioning have no client path — maintainer/owner SQL only.

## 3. New authorisation helpers (eligibility = V4 OD-1)

- `hadir_internal.hadir_is_eligible()` — active **and activated** profile in an **active department** (joins profiles + departments; checks `p.is_active AND p.activated_at IS NOT NULL AND d.is_active`).
- `hadir_internal.hadir_is_eligible_admin()` — same + `role = 'admin'`.

Both: `STABLE, SECURITY DEFINER, set search_path = ''`, fully qualified references, no dynamic SQL, owned by the migration owner (postgres). EXECUTE granted to **authenticated only** (PUBLIC + anon revoked). The 0008 helpers (`hador_current_department_id` etc. — actual names `hadir_*`) remain for RPC/department-resolution use.

**Why private schema alone is NOT treated as security** (per instruction): the safety of these helpers comes from fixed `search_path`, no dynamic SQL, explicit `auth.uid()`-based predicates, and EXECUTE restricted to authenticated. Schema placement only removes them from the Data API surface. Both layers are applied.

## 4. Final role-permission matrix

| Object / role | anon | employee (eligible) | admin (eligible) | inactive / unactivated / inactive-dept | service_role | maintainer |
|---|---|---|---|---|---|---|
| departments | deny | SELECT own dept | SELECT own dept | **deny** | full | owner SQL |
| profiles raw | deny | SELECT own | SELECT own dept (all states, for administration) | **deny** | full | owner SQL |
| attendance raw | deny | SELECT own (full detail) | **SELECT own only** (no raw dept access) | **deny** | full | owner SQL |
| settings | deny | SELECT own dept | SELECT own dept | **deny** | full | owner SQL (bootstrap, OD-2) |
| activation_codes | deny | deny | deny | deny | **full (only path)** | owner SQL |
| push_subscriptions | deny | deny (trusted API only, Phase 1F) | deny | deny | **full (only path)** | owner SQL |
| notification_log | deny | deny | deny | deny | **full (only path)** | owner SQL |
| v_department_attendance | deny | via RPC only | via RPC only | deny (RPC checks) | n/a | n/a |
| RPCs (0015) | deny | EXECUTE (scoped by checks) | EXECUTE (scoped by checks) | deny (checks) | full | owner SQL |

V4 model items 1–13 from the phase instructions: 1 anon-deny ✓ (no anon grants/policies); 2 inactive-deny ✓ (`is_active` in every helper); 3 inactive-department-deny ✓ (`d.is_active` join); 4 **unactivated-deny ✓** (`activated_at IS NOT NULL` — new in 0014); 5 department-scoped ✓; 6 own raw attendance both roles ✓; 7 **no admin raw dept attendance ✓** (policy dropped); 8 shared via masked projections ✓ (0015); 9 departments own-dept only ✓ (OD-4); 10 digests/secrets inaccessible ✓ (no policies + no grants + revokes); 11 mutations denied ✓; 12 role/provisioning trusted-only ✓; 13 settings visibility per matrix ✓.

## 5. Security checklist results

- **SECURITY DEFINER ownership & search_path:** all 8 helpers (6 from 0008 + 2 new) + 2 definer RPCs in 0015: owner postgres, `set search_path = ''`, fully qualified refs ✓
- **Function EXECUTE privileges:** authenticated only; PUBLIC and anon revoked ✓
- **hadir_internal schema permissions:** USAGE revoked from client roles; policy expressions are evaluated by the query executor with the privileges of the table owner in the standard (non-FORCE-RLS) configuration, so clients do not need USAGE for policy evaluation **by design intent**. However, the exact interaction of schema USAGE, helper EXECUTE, invoker and SECURITY DEFINER behaviour under authenticated role execution is **NOT runtime-verified** — this is a Phase 2 verification item (see docs/V4_DATABASE_VERIFICATION.md). ✓ (design-level)
- **Recursive RLS dependencies:** helpers are owner-owned definer functions reading `profiles` — owner bypasses RLS → no recursion into the profiles policies ✓ (unchanged pattern from 1C, re-verified by design)
- **Cross-department exposure:** every policy scoped by `hadir_current_department_id()`; composite FKs provide structural backstop ✓
- **Privilege escalation:** no mutation path, no role/department change path for clients ✓
- **Active/activated/active-department enforcement:** `hadir_is_eligible()` in every policy ✓
- **PostgREST accessibility:** only `public` schema exposed; new RPCs in `public` are the intended API; `hadir_internal` invisible ✓
- **Default-deny:** RLS enabled on all 7 tables (0007+0012), deny-by-default, no permissive temporary policies introduced ✓

## 6. Static validation

Grammar + sequential parse OK (15-migration set); semantic checks: raw policy dropped; eligible helpers created; departments own-dept; exactly 1 attendance policy (self-only); 7-table mutation revokes; 3 sensitive SELECT revokes; EXECUTE-to-authenticated-only. **Runtime RLS behaviour unverified** until Phase 2/1E.7 — the 1C test suite will be reworked (1E.7) to prove all matrix cells at runtime.

## 7. Remaining unresolved decisions

- OD-9 masking is provisional (team confirmation) — implemented as privacy-preserving default in 0015.
- OD-6 admin sign-in flow (native email/password) — Phase 1F.
- Directory projection exposes inactive/unactivated members to admins (management need) — flagged for team confirmation if considered excessive.
