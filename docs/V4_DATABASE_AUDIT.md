# HADIR Phase 1E.1 — V4 Database Foundation Audit

**Date:** 5 December 2026 · **Prepared by:** Member 3 (Backend) · **Branch:** `feature/backend` @ `3fa6126`
**Status:** Audit and planning only. No migrations modified, no SQL created, nothing deployed, nothing committed.

---

## 1. Executive summary

The existing eight-migration V3 foundation is structurally sound and largely V4-compatible, but requires **material revision** to implement the V4 data model. Verified facts driving the strategy:

- **All 8 migrations are undeployed** (remote migration list shows empty `remote` for every entry; hosted project `ynsmpkiylstbbpphwhqm` has no HADIR schema objects).
- Local = remote branch (`3fa6126`); CLI link intact; disposable PoC project remains separate and clean.
- Native Supabase Auth is the selected architecture (Phase 1D, 27/27 runtime assertions), so the `profiles → auth.users` FK is now **unconditional**, not conditional.

**Audit verdict by table:** `departments` and `attendance` are V4-compliant as-is (RETAIN). `profiles`, `settings`, `notification_log` need MODIFY. `activation_codes` and `push_subscriptions` are NEW. The 0008 RLS policies need revision for the V4 visibility model (both roles see department history **through masked projections**, not raw table reads) and 0007's lockdown remains correct.

**Migration strategy recommendation (§9): Option A — revise the undeployed migrations in place, rebased as a clean V4 sequence**, justified by *verified* (not assumed) zero remote deployment, single-team usage of the branch, and the fact that in-place revision keeps the final migration history a clean, reviewable V4 story rather than a V3→V4 patch chain. Conditions and risks are documented (§9).

**Critical/high findings:** 4 CRITICAL (email-based identity field must become synthetic-internal; shared attendance reads must be masked; activation-code storage must never be plaintext; push secrets must be RLS-invisible), 3 HIGH (settings actor bootstrap; notification_log dedup key change; unactivated-profile eligibility), remainder MEDIUM/LOW.

---

## 2. Requirements traceability matrix (V4 ⇄ current implementation)

| V4 requirement (section) | Current implementation | Verdict | Gap / action |
|---|---|---|---|
| §04 departments: uuid/code/uppercase/is_active lifecycle | 0002 — identical | **RETAIN** | none |
| §04 ON DELETE RESTRICT; profiles UNIQUE(user_id, department_id) | 0003 — present | **RETAIN** | none |
| §04 auth.users 1:1 profiles (now unconditional — Option A selected) | 0003 FK RESTRICT | **RETAIN** | FK stays; comment updated to "unconditional" |
| §04 profiles: name NN, duplicates allowed | 0003 name NN trimmed | **RETAIN** | none (no unique on name — correct) |
| §04 profiles: email not employee-facing; internal provider identity only | 0003 `email NN UNIQUE` | **MODIFY — CRITICAL** | → nullable `provider_email` (synthetic `<uuid>@internal.hadir.example`), no UNIQUE constraint (synthetic uniqueness by construction), not surfaced in any projection |
| §04 profiles: activated_at (null until first redemption) | absent | **NEW** | add column + lifecycle rule (set once) |
| §02/§05 activation codes: private, 24h expiry, single-use, revocation, one-live-code per target, same-dept issuer/target, HMAC digest | absent | **NEW — CRITICAL** | 0009: table + partial unique index + claim_id column (PoC design) |
| §06 settings: followup 09:30 | 0004 default 09:00 | **MODIFY** | default change (resolves the V3/mock conflict in V4's favour) |
| §06 settings: updated_by NN + same-department actor | absent | **MODIFY — HIGH** | + column + composite FK; bootstrap = OD-2 |
| §06 settings: ≥1 working day; ISO 1–7; reminder<followup<summary | 0004 helpers + CHECKs | **RETAIN** | none (JS Sunday=0 → ISO 7 conversion is API-boundary, documented in contract) |
| §04 attendance: full column contract incl. updated_by | 0005 — column-for-column compliant | **RETAIN** | none |
| §07 attendance: unique(user_id,date), status allowlist (no Pending), Mix array rules, leave rules, updated_at ≥ submitted_at | 0005 + 0001 helpers | **RETAIN** | none |
| §02/§08 no historical edits (both roles) | never implemented (correct — `correct_attendance` was cancelled in 1R) | **CONFIRMED ABSENT** | never create UPDATE path for past dates |
| §06 push_subscriptions: multi-device, unique endpoint, secrets, lifecycle | absent | **NEW — CRITICAL** | 0010: table + ownership rules |
| §07 notification_log: subscription_id, dedup (subscription,date,type), recipient/subscription consistency, invalid-endpoint handling | 0006: email-era, dedup on (dept,recipient,date,type), provider_id | **MODIFY — HIGH** | + subscription_id FK w/ owner consistency, dedup key change, provider_id removal (OD-3) |
| §08 RLS: both roles read own department via **safe projections**; personal attendance may include own leave code; no raw shared reads exposing private fields | 0008: raw SELECT policies (employee own-only; admin own-dept raw) | **MODIFY — CRITICAL** | admin raw dept attendance policy must be replaced by masked projection access; employee own-row raw access stays |
| §08 RLS: activation codes and notification logs server-only | 0008: notification_log policy-less (good) | **RETAIN + EXTEND** | activation_codes must equally get zero client policies/grants |
| §08 RLS: derive permissions from trusted profile, not client claims | 0008 helpers do this | **RETAIN** | keep; move internal helpers to private schema (MEDIUM) |
| §08/§09 reporting: totals incl. admins, Mix=1, records-based history, no historical response-rate denominator | absent (frontend mock only) | **NEW (1F)** | reporting RPC design noted in §F; not Phase 1E.2 scope |
| §09 Web Push only; 08:00/09:30/10:00 MYT schedules | absent | **NEW (Phase 4)** | documented in §G; DB foundations only in 1E |
| §05 admin sign-in stronger than employee codes | open decision (OD-6) | **OPEN** | team decision required |
| §09 fictional data until approval | all fixtures fictional | **RETAIN** | seed plan uses fictional depts |

---

## 3. Migration-by-migration audit

### 0001 `extensions_and_helpers`
- **Purpose:** `hador_my_today`→`hadir_my_today` (STABLE MYT date), `hadir_mix_valid(text[])`, `hadir_working_days_valid(smallint[])` immutable validators; EXECUTE revoked from PUBLIC/anon/authenticated. No extension install (gen_random_uuid is core).
- **V4-compatible:** yes — Mix rules identical in V4 §02; MYT derivation unchanged; volatility correct.
- **Must change:** none functionally. **MEDIUM:** V4 §08 says "Restrict direct writes and function EXECUTE" — move internal helpers to a private schema (`hadir_internal`) so PostgREST cannot even see them (currently in `public`, unreachable due to revoked grants but still API-discoverable).
- **Dependencies:** none. **Security:** safe (no dynamic SQL, immutable, search-safe as invoker functions).
- **Regression tests:** 1B §1 (Mix matrix) and §5 (working days) — retain as-is.

### 0002 `create_departments`
- **Purpose:** departments registry; PK, unique uppercase code, nonblank name, is_active default false.
- **V4-compatible:** fully (V4 §03 identical). **Must change:** none. **Weaknesses:** none found.
- **Dependencies:** none. **Regression:** 1B department constraints (implicit via FK tests).

### 0003 `create_profiles`
- **Purpose:** profiles with `email NN UNIQUE`, role CHECK, deactivation consistency CHECK, composite unique (user_id, department_id), FK auth.users RESTRICT, FK departments RESTRICT.
- **V4 gaps:** **CRITICAL** — V4 removes employee-facing email; column must become nullable synthetic `provider_email` without UNIQUE. **Missing** `activated_at`. **Missing** index `(department_id, is_active)` (both V3 §07 and V4 §07 list it; never created — LOW severity, trivially added).
- **Lifecycle:** deactivation consistency CHECK is V4-compliant (soft removal). Duplicate names already permitted.
- **Dependencies:** 0002, auth.users. **Regression:** 1B §6 lifecycle tests + 1C profile policy tests (need updated expectations for provider_email).

### 0004 `create_settings`
- **Purpose:** per-department settings; working-days helper CHECK; schedule-order CHECK; defaults 08:00/09:00/10:00.
- **V4 gaps:** followup default 09:30 (MODIFY); `updated_by` NN with same-department composite FK (MODIFY — HIGH: bootstrap ordering issue OD-2).
- **Dependencies:** 0002, 0001 (helper). **Regression:** 1B §5 tests — settings CHECKs unchanged, add updated_by actor-FK tests.

### 0005 `create_attendance`
- **Purpose:** attendance table; status allowlist (no Pending), Mix helper CHECK, leave_type rules, UNIQUE(user_id,date), updated_at≥submitted_at, composite FKs (user+dept; updated_by+dept), dept/date/status index.
- **V4-compatible:** **fully** — column-for-column and constraint-for-constraint identical to V4 §04/§07, including the actor-integrity composite FK (stronger than V4's minimum).
- **Must change:** none. **Weaknesses:** none. Historical immutability is an application-layer guarantee (no UPDATE path will exist; V4 forbids past-date edits for both roles — enforced by absence of policies + RPC design).
- **Dependencies:** 0003 (profiles), 0001 (helper). **Regression:** 1B §2–4, §8 (retain fully).

### 0006 `create_notification_log`
- **Purpose:** email-era delivery log; type/state CHECKs, attempts≥0, sent⟺sent_at, dedup (dept,recipient,date,type), delivery index.
- **V4 gaps:** **HIGH** — no `subscription_id` (V4 §06: NN, FK, recipient must match); dedup key must become (subscription_id, date, type); `provider_id` is email-era (OD-3: recommend remove). Composite recipient FK stays valid.
- **Dependencies:** 0002, 0003. **Regression:** 1B §3.2 (dedup) — must be rewritten for the new key.

### 0007 `rls_lockdown`
- **Purpose:** RLS enablement on 5 tables; PUBLIC + anon/authenticated revokes; no FORCE RLS (owner bootstrap preserved).
- **V4-compatible:** yes — V4 §08 "Enable RLS on all exposed tables; deny anonymous". Extend to 7 tables when new tables land.
- **Weaknesses:** none (the Phase 1R concern about departments visibility is a policy matter, not lockdown).
- **Dependencies:** 0002–0006. **Regression:** 1C anon-denial tests (retain).

### 0008 `rls_policies`
- **Purpose:** 6 STABLE SECURITY DEFINER authorisation helpers (`search_path=''`, fully qualified, PUBLIC-revoked, authenticated-only EXECUTE); 7 SELECT policies; 4 select-only grants; mutation revokes.
- **V4 gaps:** **CRITICAL** — `attendance_select_dept_admin` grants **raw** department attendance reads (leave subtypes, mix subtypes, timestamps visible) — V4 §08 forbids exactly this. `departments_select_active_members` shows all active departments to all members — V4 scoping uncertain (OD-4). notification_log correctly policy-less.
- **Weaknesses (Phase 1C revisited):** helpers in `public` schema (API-discoverable — MEDIUM); recursion prevention relies on owner-bypass, sound but must be preserved when helpers move schema; `hador_current_role`-style helpers unused by policies (dead weight — LOW, or keep for RPC use).
- **Dependencies:** all previous. **Regression:** 1C suite — E-expectations change for the masked model (admin raw attendance read must become denied; masked projection read added).

---

## 4. Proposed seven-table V4 schema

### 4.1 departments (RETAIN — unchanged from 0002)
| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| department_id | uuid | NN / gen_random_uuid() | PK |
| name | text | NN | nonblank trimmed |
| code | text | NN | UNIQUE, uppercase nonblank |
| is_active | boolean | NN / false | activate after admin+settings exist |
| created_at | timestamptz | NN / now() | |

Indexes: PK. Lifecycle: maintainer-created; activation is maintainer action. RLS: SELECT — active members of active departments, **own-department scope recommended (OD-4)**; no client mutations. Privacy: PUBLIC (code/name only). Roles: all authenticated (read, scoped); maintainer (write via SQL).

### 4.2 profiles (MODIFY)
| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| user_id | uuid | NN | PK; FK auth.users(id) ON DELETE RESTRICT (unconditional — Option A) |
| department_id | uuid | NN | FK departments RESTRICT |
| name | text | NN | nonblank trimmed; **duplicates allowed** |
| provider_email | text | **NULL** | synthetic `<uuid>@internal.hadir.example`; **no UNIQUE**; never employee-facing |
| role | text | NN / 'employee' | CHECK (admin, employee) |
| is_active | boolean | NN / true | |
| **activated_at** | timestamptz | **NULL** | set once on first code redemption |
| created_at | timestamptz | NN / now() | |
| deactivated_at | timestamptz | NULL | CHECK consistency with is_active (retained) |

Constraints: `profiles_user_dept_uq UNIQUE(user_id, department_id)` (composite FK anchor — retained); name/email-format CHECKs (provider_email format CHECK: ends with `@internal.hadir.example`); deactivation consistency CHECK (retained). **New index:** `(department_id, is_active)`. Lifecycle: registered (row created, activated_at NULL) → activated (first redemption) → deactivated (soft, timestamped); no transfers; no deletes. RLS: SELECT own row (active members); SELECT own-department rows for active admins (incl. inactive + unactivated for administration); no client mutations. Privacy: INTERNAL (name+dept visible within department; provider_email never projected). Roles: employee (own), admin (own dept), service (all).

### 4.3 attendance (RETAIN — unchanged from 0005)
Full V4 compliance (see §3). RLS: SELECT own rows (full detail incl. own leave_type — V4 §08 permits); **department reads ONLY via masked projection/RPC (no raw policy)**; no client mutations (submit via RPC only). Privacy: `attendance` = SENSITIVE (leave subtypes, timestamps); projection = department-visible masked (§8).

### 4.4 settings (MODIFY)
| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| department_id | uuid | NN | PK + FK departments RESTRICT |
| working_days | smallint[] | NN / {1,2,3,4,5} | helper CHECK (1-D, distinct, 1–7, nonempty) |
| reminder_time | time | NN / 08:00 | |
| **followup_time** | time | NN / **09:30** | ordering CHECK |
| summary_time | time | NN / 10:00 | |
| reminders_enabled | boolean | NN / true | |
| **updated_by** | uuid | **NN** | composite FK (updated_by, department_id) → profiles |

Lifecycle: provisioned by maintainer before/with first admin (OD-2); updated by admin RPC only. RLS: SELECT own department (active members); no client mutations. Privacy: department-internal. Roles: employee/admin (read own dept), admin (write via RPC), maintainer (bootstrap).

### 4.5 activation_codes (NEW)
| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| activation_id | uuid | NN / gen_random_uuid() | PK |
| user_id | uuid | NN | FK profiles (target) RESTRICT |
| **created_by** | uuid | NN | FK profiles (issuer) RESTRICT; composite (created_by, department_id) → same-dept issuer |
| department_id | uuid | NN | composite FK (user_id, department_id) → profiles (target same dept) |
| code_hash | text | NN | HMAC-SHA256 hex; **never plaintext** |
| created_at | timestamptz | NN / now() | |
| expires_at | timestamptz | NN | CHECK (expires_at > created_at); default now()+24h |
| used_at | timestamptz | NULL | single-use |
| revoked_at | timestamptz | NULL | |
| **claim_id** | uuid | NULL | one-time claim token (PoC design); set at claim commit, consumed at finalisation |
| **attempts** | integer | NN / 0 | CHECK ≥ 0 (server-side rate-limit support) |

Constraints/indexes: **partial unique index** `(user_id) WHERE used_at IS NULL AND revoked_at IS NULL` (one live code per target — concurrency-safe issuance); index `(user_id, created_at)` (V4 §07); index on `code_hash` (lookup). Lifecycle: issued → (claimed → finalised | expired | revoked); regeneration revokes prior unused codes; rows never deleted (audit). RLS: **zero policies, zero client grants — server-only** (service_role via Edge Functions only). Privacy: SECRET. Roles: service only.

### 4.6 push_subscriptions (NEW)
| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| subscription_id | uuid | NN / gen_random_uuid() | PK |
| user_id | uuid | NN | FK profiles RESTRICT |
| endpoint | text | NN | UNIQUE (global — endpoint rebinding rule below) |
| p256dh | text | NN | client public key |
| auth | text | NN | client auth secret |
| is_active | boolean | NN / true | false on logout/deactivation/invalid endpoint |
| created_at | timestamptz | NN / now() | |
| updated_at | timestamptz | NN / now() | |

Constraints: endpoint UNIQUE — rebinding handled by trusted API: when a new account registers an existing endpoint, the old subscription is deactivated first (historical notification_log rows keep pointing at the *old* subscription_id — ownership never silently reassigned). Index: `(user_id, is_active)` (V4 §07). Lifecycle: subscribe → active → deactivated (logout/removal/410); reactivation only via re-subscribe. RLS: **no direct client table access** — subscribe/unsubscribe via trusted Edge Function/RPC (V4 §08 "subscription access limited to own account via trusted API"); secrets never projected. Privacy: SECRET (p256dh/auth). Roles: service + own-account via trusted API.

### 4.7 notification_log (MODIFY)
| Column | Type | Null/Default | Constraints |
|---|---|---|---|
| notification_id | uuid | NN / gen_random_uuid() | PK |
| department_id | uuid | NN | FK departments RESTRICT |
| recipient_id | uuid | NN | composite FK (recipient_id, department_id) → profiles |
| **subscription_id** | uuid | **NN** | FK push_subscriptions; **recipient/subscription consistency** |
| date | date | NN | MYT attendance date |
| notification_type | text | NN | CHECK (reminder, followup, summary) |
| delivery_state | text | NN / 'queued' | CHECK (queued, sending, sent, failed, skipped) |
| attempts | integer | NN / 0 | CHECK ≥ 0 |
| sent_at | timestamptz | NULL | CHECK (sent ⟺ sent_at) |
| created_at / updated_at | timestamptz | NN / now() | |

**Change:** dedup UNIQUE **(subscription_id, date, notification_type)** (per-device dedup); `provider_id` **removed** (OD-3 recommendation — email-era; push message id has no V4 column and no consumer). Recipient/subscription consistency: composite FK `(subscription_id, recipient_id)` → `push_subscriptions(subscription_id, user_id)` **unique index on push_subscriptions** (subscription_id, user_id) required as FK target — or trusted-function enforcement; recommend the composite FK (structural). Index retained: `(date, delivery_state, updated_at)`. RLS: **zero policies, zero grants — server-only**. Privacy: INTERNAL (server). Roles: service only.

---

## 5. Proposed ERD (actual FKs and cardinalities)

```mermaid
erDiagram
    auth_users ||--|| profiles : "1:1 (unconditional, RESTRICT)"
    departments ||--o{ profiles : "1:N membership RESTRICT"
    departments ||--|| settings : "1:1 (PK=FK) RESTRICT"
    departments ||--o{ attendance : "1:N (composite) RESTRICT"
    departments ||--o{ notification_log : "1:N RESTRICT"
    profiles ||--o{ attendance : "1:N target (user,dept composite)"
    profiles ||--o{ attendance : "1:N actor (updated_by,dept composite)"
    profiles ||--o{ activation_codes : "1:N target (user,dept composite)"
    profiles ||--o{ activation_codes : "1:N issuer (created_by,dept composite)"
    profiles ||--o{ push_subscriptions : "1:N devices RESTRICT"
    profiles ||--o{ notification_log : "1:N recipient (recipient,dept composite)"
    push_subscriptions ||--o{ notification_log : "1:N delivery (subscription,recipient composite)"

    auth_users { uuid id PK }
    departments { uuid department_id PK "gen_random_uuid" text code "UNIQUE uppercase" boolean is_active "default false" }
    profiles { uuid user_id PK "FK auth.users" uuid department_id FK "text name" text provider_email "NULL synthetic" text role text is_active timestamptz activated_at timestamptz deactivated_at }
    settings { uuid department_id PK_FK smallint_array working_days time reminder_time time followup_time "09:30" time summary_time boolean reminders_enabled uuid updated_by "composite FK" }
    attendance { uuid attendance_id PK uuid user_id uuid department_id date date text status text_array mix_status text leave_type timestamptz submitted_at timestamptz updated_at uuid updated_by }
    activation_codes { uuid activation_id PK uuid user_id uuid department_id uuid created_by text code_hash timestamptz created_at timestamptz expires_at timestamptz used_at timestamptz revoked_at uuid claim_id integer attempts }
    push_subscriptions { uuid subscription_id PK uuid user_id text endpoint "UNIQUE" text p256dh text auth boolean is_active }
    notification_log { uuid notification_id PK uuid department_id uuid recipient_id uuid subscription_id date date text notification_type text delivery_state integer attempts timestamptz sent_at }
```

---

## 6. Constraint and index plan (delta)

| Object | Action | Detail |
|---|---|---|
| profiles | MODIFY | drop email UNIQUE + NN → provider_email NULL (+format CHECK); add activated_at; add index (department_id, is_active) |
| settings | MODIFY | followup default 09:30; + updated_by NN + composite FK |
| activation_codes | NEW | PK; 2 composite FKs (target/issuer same-dept); expires>created CHECK; partial unique (one live code per user); indexes (user_id, created_at), code_hash |
| push_subscriptions | NEW | PK; endpoint UNIQUE; unique (subscription_id, user_id) as notification_log FK target; index (user_id, is_active) |
| notification_log | MODIFY | + subscription_id NN; composite FK (subscription_id, recipient_id) → push_subscriptions; dedup UNIQUE → (subscription_id, date, notification_type); drop provider_id (OD-3) |
| attendance / departments | none | fully compliant |

---

## 7. RLS and permissions matrix (V4 target)

| Object | anon | employee (active+activated, active dept) | admin (active, active dept) | inactive user / inactive dept / unactivated | service_role | maintainer |
|---|---|---|---|---|---|---|
| departments | deny | SELECT own dept (OD-4) | SELECT own dept | deny (all policies re-check) | full | SQL owner |
| profiles raw | deny | SELECT own | SELECT own dept (incl. inactive/unactivated) | deny | full | SQL owner |
| attendance raw | deny | SELECT own rows only | **no raw dept policy** — projection only | deny | full | SQL owner |
| v_department_attendance (masked) | deny | SELECT own dept | SELECT own dept | deny | n/a | n/a |
| settings | deny | SELECT own dept | SELECT own dept | deny | full | SQL owner (bootstrap) |
| activation_codes | deny | deny | deny | deny | **full (only path)** | SQL owner |
| push_subscriptions | deny | via trusted API only (own) | via trusted API only (own) | deny | full | SQL owner |
| notification_log | deny | deny | deny | deny | **full (only path)** | SQL owner |

Enforcement invariants (all runtime-proven patterns from PoC/1C): every policy re-checks active profile AND active department (E5 immediate-deactivation guarantee); SECURITY DEFINER helpers keep `search_path=''` + fully qualified refs + restricted EXECUTE; recursion prevention via owner-bypass helpers preserved; helpers relocate to `hadir_internal` schema (private).

### Security audit checks (Phase 1H)
- **Cross-department exposure:** composite FKs (structural) + policies scoped by `hadir_current_department_id()` — no gaps found; matrix above closes 0008's raw-admin-attendance gap (CRITICAL).
- **Direct client mutation bypass:** none — zero INSERT/UPDATE/DELETE policies; all mutations via SECURITY DEFINER RPCs / Edge Functions; `poc_set_active` pattern validated in PoC (S2/S3).
- **Raw attendance privacy leaks:** 0008 `attendance_select_dept_admin` is the one leak (leave subtype, mix subtype, timestamps) — **CRITICAL, replaced by masked projection**.
- **Unsafe SECURITY DEFINER:** none currently; future RPCs must follow the fixed-search_path rule (design gate for 1F).
- **Missing grants/revocations:** 0007 covers 5 tables; new tables must repeat the pattern (grant-free for activation_codes/notification_log; nothing for push_subscriptions beyond trusted API).
- **search_path:** all 6 helpers pinned; maintained in future work.
- **Recursive RLS:** prevented (owner-bypass helpers); must be re-tested when helpers move to `hadir_internal`.
- **Privilege escalation:** no client path to role/department mutation (no policies + RPC-only writes with explicit rejection of department_id/role changes).
- **Active-profile/active-department enforcement:** mandatory on every policy (PoC E5) — carried into all new policies.

---

## 8. Privacy-masking strategy

**Classification:** attendance detail (leave_type, mix subtypes, submitted_at/updated_at, updated_by) = SENSITIVE; activation code hashes, push secrets = SECRET; department roster names = INTERNAL; settings = INTERNAL.

**Masked projection** `v_department_attendance` (or RPC `get_team_attendance`): exposes `user_id, name, date, status` plus **coarsened detail**: `leave_type` → NULL (status 'On Leave' alone); `mix_status` → derived counts/booleans (e.g. `has_work boolean, leave_count smallint`) with no AL/EL/HL codes; **no timestamps, no updated_by**. Personal history (own rows only) retains full detail (V4 §08: "personal attendance may include own leave code"). Named MC visibility is workplace-approval-gated (OD-9) — masked until approved.

**Other secrets:** provider_email never projected; code_hash/subscription secrets have zero client access paths (no policies, no grants); notification_log server-only.

**Existing exposure found:** only 0008's raw admin attendance policy (§7) — the single privacy leak; fixed by the projection replacement.

---

## 9. Migration strategy recommendation

**Option A (in-place revision of the undeployed sequence) — RECOMMENDED**, with these verified justifications and safeguards:

1. **Deployment history verified, not assumed:** `migration list --remote` shows every migration's remote field empty — the hosted project has **zero** HADIR objects. No rebase hazard exists remotely.
2. **Branch sharing audited:** `feature/backend` is backend-only (no frontend files tracked); the 8 migrations exist in exactly one pushed commit chain (`2de2d90`/`9772695`) consumed by no other branch (frontend branches contain only `frontend/`). No teammate has applied them anywhere (no remote application, no local Docker stack in use by the team — Docker unavailable on this machine and the hosted project is the only target).
3. **Reproducibility:** in-place revision produces a clean V4 history (0001–0012) that reads as one coherent schema story — better for hackathon review than a V3→V4 patch chain whose first 8 files describe a superseded data model.
4. **Dependencies:** edits touch 0003/0004/0006/0008 (columns/constraints/policies) whose consumers (0005 composite FKs, 0007 lockdown, tests) are being revised in the same pass — a forward-only strategy would need compensating migrations for objects never deployed, which is pure noise.

**Safeguards (Option A risks addressed):**
- Re-verify `migration list --remote` immediately before the rebased push and again before any `db push` (guard against someone applying migrations between now and then).
- The revised sequence gets renumbered timestamps/descriptive suffixes (`0001…` new generation) and the whole set is statically re-validated (pglast) + suite-updated before any deployment.
- If any remote application is detected at any checkpoint: fall back to Option B (forward-only V4 delta migrations) — decision documented in the migration files' header comments.
- Phase 1D commit `3fa6126` preserves the old V3 sequence in history for full traceability regardless.

**Proposed execution order (Phase 1E.2+):**
0001 helpers (+ private schema `hadir_internal`) → 0002 departments → 0003 profiles (V4) → 0004 settings (V4) → 0005 attendance → 0006 activation_codes → 0007 push_subscriptions → 0008 notification_log (V4) → 0009 RLS lockdown (7 tables) → 0010 RLS policies (incl. masked projection) → [0011 fictional seed — separate, never in the production chain].

Dependencies: linear (each table depends only on predecessors); activation_codes/push_subscriptions after profiles; notification_log after push_subscriptions; policies after all tables.

---

## 10. Database regression test plan

**Retain (unchanged):** 1B §1 Mix matrix, §2 attendance CHECKs, §3.1 attendance uniqueness, §4 FK isolation, §5 settings CHECKs (minus default-value assertions), §6 lifecycle, §7 auth-user RESTRICT, §8 submitted_at exactness.

**Modify:** 1B §3.2 notification dedup (new key); settings tests (+ updated_by actor FK, 09:30 default); 1C admin expectations (raw attendance dept read → denied; projection read → allowed); 1C departments visibility (OD-4 outcome).

**New (Phase 1E suite `phase1e_v4_acceptance.sql`):**
- profiles: name-only insert; duplicate names; provider_email nullable + format; activated_at lifecycle (null → set-once).
- settings: cross-department actor FK rejection; bootstrap ordering per OD-2 decision.
- activation_codes: expiry CHECK; one-live-code partial unique (concurrent issuance); revocation on regenerate; used/revoked/expired rejection; claim_id single-finalisation.
- push_subscriptions: multi-device per user; endpoint UNIQUE rebinding (old deactivated, log rows unchanged); ownership composite FK.
- notification_log: per-device dedup; recipient/subscription consistency rejection; sent⟺sent_at.
- RLS: activation_codes/notification_log fully client-invisible (42501 both roles); masked projection leaks nothing (leave_type NULL, no timestamps, no mix codes); own-record full detail; unactivated/inactive/inactive-dept denials; anon denials.
- Existing concurrency guarantees: parallel same-day submits → one row (RPC-level, deferred to 1F tests but schema-level uniqueness re-asserted).

**Validation levels:** static parse (pglast) after authoring; hosted execution only in Phase 2 with approval; end-to-end auth in Phase 3.

---

## 11. Unresolved decisions requiring approval

| ID | Decision | Options | Blocks |
|---|---|---|---|
| OD-1 | Unactivated profiles in totals/reminders? | (a) activated-only (recommended) (b) all active | 1E.4 policies + reporting |
| OD-2 | settings.updated_by bootstrap | (a) provision admin profile first, then settings (recommended — RPC/create order mandated) (b) NULL until first admin (c) maintainer sentinel | 1E.2 |
| OD-3 | notification_log.provider_id | (a) remove (recommended) (b) repurpose | 1E.6 |
| OD-4 | Department visibility scope | (a) own-department only (recommended) (b) all active | 1E.7 |
| OD-6 | Admin sign-in method | magic-link w/ real email vs password vs both | 1F |
| OD-7 | Synthetic identity format | `<uuid>@internal.hadir.example` (recommended) | 1E.2 |
| OD-11 | Activation code length/format | 8-char Crockford Base32 (~40 bits) recommended vs V4 prototype AR4821 (~13.3 bits) | 1F (design frozen for 1E storage: hash column is length-agnostic) |
| OD-9 | Named MC visibility (workplace approval) | mask until approved | Phase 2/3 |
| OD-12 | Private helper schema name | `hadir_internal` (recommended) | 1E.2 |

**Confirmed vs proposed (Part E of instructions):** confirmed V4 — 24h expiry, single-use, revoke-on-reissue, same-dept issuer/target, no plaintext, HMAC, atomic claim requirement, immediate deactivation denial. Proposed (team approval needed) — code length (8-char Base32), claim_id mechanism detail, attempts counter, rate-limit thresholds (Edge-Function level), provider_email domain.

---

## 12. Implementation sequence for Phase 1E.2–1E.7

| Sub-phase | Scope | Depends on |
|---|---|---|
| **1E.2** | Revised 0001 (helpers + `hadir_internal` schema) + 0003 profiles V4 (provider_email, activated_at, index) + 0004 settings V4 (09:30, updated_by) — with OD-2/OD-7/OD-12 decisions | approvals |
| **1E.3** | 0006 activation_codes (constraints, partial unique, claim_id) + 0007 push_subscriptions | 1E.2 |
| **1E.4** | 0008 notification_log V4 (subscription_id, new dedup, OD-3) | 1E.3 |
| **1E.5** | 0009 RLS lockdown (7 tables) + 0010 policies incl. masked projection (OD-1/OD-4 outcomes) | 1E.2–1E.4 |
| **1E.6** | Updated + new regression suites (1B/1C revised, `phase1e_v4_acceptance.sql`) | 1E.5 |
| **1E.7** | Static validation pass, audit report update, migration-strategy checkpoint re-verification (`migration list --remote`), commit (with approval) | 1E.6 |

Fictional seed (0011) deliberately kept out of the production chain (separate fixture file), pending 1E.7 approval.

---

## Findings severity summary

| Severity | Count | Key items |
|---|---|---|
| CRITICAL | 4 | provider_email identity change; raw admin attendance policy (privacy leak); activation-code plaintext/HMAC storage design; push secrets RLS-invisibility |
| HIGH | 3 | settings updated_by bootstrap (OD-2); notification_log dedup/subscription rework; unactivated eligibility (OD-1) |
| MEDIUM | 3 | helpers in public schema; departments visibility scoping (OD-4); missing profiles(department_id,is_active) index |
| LOW | 2 | unused helper (hador_current_role) dead weight; provider_id removal housekeeping |

All MVP-critical; nothing deferrable among CRITICAL/HIGH. Enterprise extras deliberately excluded (audit tables, membership snapshots — documented as out-of-MVP in 1R).
