# HADIR V4 — backend handover

## Project and baseline
Repository: https://github.com/mhziiiq/Hadir. Windows VS Code, Node 24, Supabase CLI 3.5.0, hosted-only workflow. React/Vite frontend with existing employee/admin branches and mock APIs; integration pending. Member 3 owns backend. Deadline previously stated as 8 Dec 2026 11:59 AM MYT; confirm organizer rules before using another coding assistant.

Local Git checkpoint: `c39dbed` on `feature/backend` and its local upstream reference. It contains 0019 and its acceptance suite. Phase 1F.2 files, catalog/API updates and diagnostics are working-tree changes. Preserve unrelated changes.

Disposable project `yqljstuvhnzamgflnytr`: migrations 0001?0020 applied. The original hosted project is outside this checkpoint. Public signup and anonymous auth were disabled on the disposable project during the Auth PoC. The hosted Data API rejected the private schema with `PGRST106`. Remote writes require approval.

## Architecture and requirements
Seven tables: departments, profiles, settings, attendance, activation_codes, push_subscriptions, notification_log, plus native auth.users. Private helpers in hadir_internal. Eligible = active, activated profile in active department. Admins included in eligible attendance roster. No department transfers, admin appointment UI, historical edits, permanent employee deletion or CSV MVP. Maintainer provisions admins; email/password admin auth is provisional.

Employees register by name only, duplicate names allowed; synthetic internal Auth email, actual Auth UUID, provider_email internal only. Native Auth PoC validated createUser -> generateLink hashed_token -> verifyOtp session without sending email. Activation codes private single-use 8 random Crockford Base32 chars, HMAC-SHA256 server key, 24h expiry, rate limiting, one outstanding per employee, atomic claim before external Auth call, finalise before session return; ambiguous failure fail closed. Batch A issuance and redemption passed hosted acceptance on the disposable project.

Attendance: MYT server date, unique user/date, WIO/WOO/WFH/Mix/On Leave/MC; Pending derived. Mix 2–6 distinct choices WIO/WOO/WFH/AL/EL/HL, at least one work mode, no MC/null/duplicates. On Leave requires trimmed subtype 1–30. Clear irrelevant fields. Same-day unlimited edits including non-working days; preserve first submitted_at. Own raw records only even for admin. Shared RPCs mask MC as On Leave (provisional), hide leave subtype/timestamps, Mix exposes work modes and masked leave count. Daily/weekly/monthly history counts records not unique people, exact WIO only, no historical response rates without snapshots.

Existing read RPCs: department_attendance, department_attendance_summary, department_attendance_history, personal_attendance, department_directory. Directory admin full roster; employee eligible co-members only. Shared attendance RPCs fixed in 0018 as scoped definers. No direct sensitive table grants. provider_email column excluded from authenticated SELECT. Settings default working days Mon–Fri, reminder 08:00, followup 09:30 pending-only, summary 10:00 all eligible admins. Web Push only, multiple devices, PWA manifest/service worker, VAPID; per subscription/date/type dedup, worker claim and bounded retry, 410 disable. No email fallback.

## Verified progress
- Auth PoC: 27 runtime assertions passed; genuine session, refresh rotation/revocation, RLS and immediate deactivation denial. Browser persistence deferred.
- Catalog after 0018: 20/20. SQL suites 1B 45, 1C 82, 1E 66 passed (193 total); rollback clean. SDK 33/33; same-valid-JWT deactivation 8 before + 8 after passed; cleanup user confirmed. These are historical test results, not guarantees of future changes.
- Genuine overlapping transaction tests deferred: dblink connection authentication blocked; do not claim passed. Full activation/worker concurrency pending.
- 0019 submit_attendance(p_status,p_mix_status,p_leave_type): authenticated-only definer, department then caller profile FOR SHARE, eligibility recheck, named attendance_user_date_uq upsert, server identity/date, own response fields. Corrected phase1f1_submit_attendance.sql success marker observed, nine residue counts user confirmed zero. Catalog/docs housekeeping mixed with 0020 changes.

## Phase 1F.2 checkpoint

Migration 0020 is applied on disposable project `yqljstuvhnzamgflnytr` and is immutable. Use forward-only changes. Hosted PostgREST returned `PGRST106` for the private schema. `register-employee` version 1 is ACTIVE with `verify_jwt=false` and verifies caller JWTs in the handler.

- `register-employee` verifies the user JWT and reserves an eligible actor's request through service-only RPCs. Clients generate a UUID `request_id` once per employee and reuse it with the same name on retries. The private ledger binds actor, department, name, reserved email, and random provisioning marker to the resulting employee. Finalization checks the exact native Auth record and trusted `app_metadata` then commits the profile and completed ledger together. Ambiguous outcomes resume from the record without deleting Auth identities.
- Management locks the department before taking an actor share lock and a target update lock in UUID order. Deactivation preserves attendance, retires outstanding codes, disables push subscriptions and immediately denies HADIR access through profile eligibility. Reactivation records a private cutoff for native session creation time. The eligibility helpers reject missing, malformed, mismatched, or older session IDs when a cutoff applies. Refresh preserves the old native session and cannot recover application access. The cutoff controls HADIR application access. Native Auth refresh remains available under its own rules.
- In 1F.3/1F.4, permit fresh code issuance and redemption for returning employees who are active and already activated. Preserve the first `activated_at`, ensure the issued native session satisfies any cutoff, and recheck lifecycle and code claim under locks before returning a session.
- Accepted results: catalog 22/22, rollback SQL 48/48, mocked Edge 9/9, genuine SDK 95/95 with exit code 0, and three independent transaction checks. Management and registration waited on the acting administrator and denied after an eligibility change. Attendance submission waited on employee deactivation and denied. Other deferred uniqueness and lifecycle races were outside these checks. All 12 residue counts were zero after cleanup and on checkpoint recheck.
- Recovery covered real committed-state replay. Hosted transport fault injection and a genuine expired-signed-JWT request are deferred. No earlier test token was retained, and no Auth TTL or signing settings were changed. Unfinished reservations belonging to an ineligible actor require maintainer reconciliation. See `docs/V4_DATABASE_VERIFICATION.md` for coverage and cleanup.

## Batch A checkpoint

- Forward-only 0021 adds service-only activation issuance, claim and finalization, plus authenticated settings and push management. Activation uses a 32-byte base64 HMAC key in the hosted secret named `HADIR_ACTIVATION_HMAC_KEY`. The private singleton budget caps code-shaped requests globally at 120 per minute. It can throttle legitimate traffic if saturated.
- Claims are terminal for retries. An uncertain Auth handoff requires administrator reissue, which revokes the outstanding claim. A session is returned only after finalization under locks. Returning employees keep the first activation timestamp, and their new native session must satisfy the 0020 cutoff. Application payloads omit the Auth user object and email fields. Native JWTs retain Supabase's standard email claim.
- Push subscriptions accept only supported provider HTTPS endpoints, preserve history on removal and reject ownership/key changes for any previously recorded endpoint. The later delivery worker must enforce the provider allowlist at send time, disable redirects, and restrict private, loopback, link-local and reserved destinations at egress. No delivery worker ships in Batch A.
- Migration 0021 is applied to `yqljstuvhnzamgflnytr` and is now immutable. Both activation Edge Functions are ACTIVE. Hosted catalog 22/22, rollback SQL 37/37, and genuine SDK 59/59 passed with exit code 0. Independent issuance denial and HTTP 429 probes passed. All 13 residue counts were zero after scoped cleanup. Hosted transport fault injection and the previous genuine expired-signed-JWT check remain deferred. See `docs/V4_DATABASE_VERIFICATION.md` for coverage.

## Remaining roadmap
Next: 1F.7 mutation integration; 2B full deployment verification; 3 frontend async API/auth integration; 4 PWA/Web Push; 5 QA. Prioritize complete registration -> activation -> attendance -> admin view flow, then reminders. No production deployment until explicitly approved.

## Verification commands (only after approval)
`npx supabase migration list --remote=yqljstuvhnzamgflnytr`
`npx supabase db push --remote=yqljstuvhnzamgflnytr --dry-run` for future forward migrations.
Use SQL Editor for full rollback-safe suites. Verify zero rows in seven application tables, auth.users and zero tests schema after fictional fixtures cleaned. Never assume a static parse or a success report proves runtime behavior.
