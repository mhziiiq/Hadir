# HADIR backend setup and production release

## D1 status and release gates

This is a preparation runbook. Execute production commands only after explicit approval for the original Supabase project `ynsmpkiylstbbpphwhqm`. Its current database, Auth, and Edge state were outside the D1 review. A historical report recorded zero migrations. Establish the live baseline after approval.

Backend release candidate `7a86901440efbc9229c74b5b7ebc8c2382009f2b` is on `origin/feature/backend`. Migrations 0001 through 0022, four Edge entrypoints, and the disabled disposable scheduler are present. The user accepted 173/173 hosted B/C checks on disposable. Use [the verification record](V4_DATABASE_VERIFICATION.md) for the test scope and [the API contract](API_CONTRACT.md) for frontend wiring. Production rollout and browser delivery are separate gates.

| Release gate | Status at review |
| --- | --- |
| Integrated frontend | Open. Default `main` at `0ef6b7d` has no frontend. `feature/admin` at `451a818` and `feature/employee` at `0cd2488` share `frontend-ui` at `c2ee689`. Both still contain the mock API, with no Supabase client or current Auth/activation integration found in the frontend source. |
| Service worker and privacy | Open. The admin worker caches general GET responses. The employee worker excludes cross-origin and authorized requests and caches static assets only. Use that narrower policy and finish the versioned push payload and guarded click mapping. |
| Production controls | Open. Confirm project authority, live migration history, restore coverage, approved HTTPS frontend origin, production-only secrets and a maintainer-controlled admin login. |
| Scheduler and real device delivery | Off. Organizer permission and explicit approval are required. No production scheduler workflow or environment is configured. A real browser subscription has yet to prove delivery. |

## 0. Prepare the release candidate

1. After merge approval, branch `integration/hadir-release` from current `origin/main`. Merge reviewed `feature/backend` first. Merge `feature/employee` next to carry the shared `frontend-ui` baseline and the narrower service worker. Then merge `feature/admin`. Both role branches already contain `frontend-ui`, so a separate baseline merge is unnecessary. Keep production deployment and both schedulers off during integration.
2. Have both frontend owners review the six paths changed independently since their shared base: `frontend/src/components/NavBar.jsx`, `frontend/src/index.css`, `frontend/src/lib/api.js`, `frontend/src/pages/History.jsx`, `frontend/src/pages/Team.jsx`, and `frontend/src/pages/TeamAvailability.jsx`. Review the shared contracts in `lib/auth.jsx`, `main.jsx`, `components/Guards.jsx`, `package.json` and its lockfile, `public/manifest.json`, `public/sw.js`, and the PWA/notification helpers. A single owner resolves each shared file with both reviewers. Keep both roles' routes and authorization guards, one async Supabase adapter and session provider, and one service worker. Regenerate the lockfile from the agreed dependencies when necessary. Review the result against the API contract and both branches before resolving the PR.
3. Build the merged candidate against disposable using Node 24. From the repository root run `npm.cmd --prefix frontend ci` and `npm.cmd --prefix frontend run build`. Reuse the disposable SDK smoke and run the browser matrix below on the same candidate. Record the commit, browsers, and results. Open the release PR to `main` only after both frontend owners and the backend maintainer sign off. Keep fixture data, credentials, and diagnostics outside the release.

## 1. Original project preflight and migrations

**After production approval only.** Use an authenticated Supabase CLI 3.5.0 session with the appropriate project permissions. The commands below use literal targets and operate independently of the workstation link. Keep the frontend unpublished and both schedulers off. Verify the Dashboard shows the original project ref. Record the current migration history, function versions and deployment commit. Confirm recoverability through the project's available backup or PITR plan and the restore operator before writing. Confirm automatic Data API grants are disabled and only `public` and, if needed, `graphql_public` are exposed. Keep `hadir_internal`, `auth`, `vault` and `net` outside the Data API. Avoid pushing the repository's local Auth configuration to production. [Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)

```powershell
$env:DO_NOT_TRACK = '1'
npx.cmd supabase@3.5.0 migration list --remote=ynsmpkiylstbbpphwhqm
npx.cmd supabase@3.5.0 db push --remote=ynsmpkiylstbbpphwhqm --dry-run
```

On an empty history the dry run must list exactly all 22 committed migrations in timestamp order. The groups are 0001–0008 foundation and RLS, 0009–0016 Auth-related tables, notification and privacy hardening, 0017–0019 reads and attendance writes, 0020 registration and session cutoff, 0021 activation/settings/push devices, and 0022 notification queue. If the history is a verified prefix, the dry run must show exactly the remaining suffix. Stop on any unexpected version, gap, seed, role file, or project target. Preserve all migration files. Never reset or relink.

```powershell
npx.cmd supabase@3.5.0 db push --remote=ynsmpkiylstbbpphwhqm --yes
npx.cmd supabase@3.5.0 migration list --remote=ynsmpkiylstbbpphwhqm
npx.cmd supabase@3.5.0 db push --remote=ynsmpkiylstbbpphwhqm --dry-run
npx.cmd supabase@3.5.0 db query --remote=ynsmpkiylstbbpphwhqm --yes --file supabase/tests/phase2a_catalog_verification.sql
```

Require 22 aligned history entries, an empty subsequent dry run, and the existing catalog summary at 22/22. Run catalog as owner because the restricted CLI role filters column-grant metadata. This catalog SQL is read-only even though the CLI owner mode requires `--yes`. Reuse rollback and SDK mutation suites on the disposable project. For production Data API exclusion, use the approved [read-only PostgREST probe](V4_DATABASE_VERIFICATION.md) with the **production** publishable key. A request to `/rest/v1/employee_registration_requests?select=request_id&limit=0` with `Accept-Profile: hadir_internal` must return HTTP 406 with `PGRST106`. A 401 is inconclusive. [Explicit CLI targeting](https://supabase.com/docs/guides/local-development/local-and-hosted-projects)

## 2. Auth configuration, server secrets, and Edge deployment

In the original project's Dashboard, enable email/password sign-in for provisioned administrators and require email confirmation. Disable public signup and anonymous sign-in. Disable unused providers. Set the Auth Site URL to the approved frontend HTTPS origin and allow only exact needed production callback or recovery URLs. Leave the normal native JWT expiry and signing configuration in place. The employee flow uses the activation code and native sessions and sends no email. Configure trusted SMTP only if the release uses administrator recovery email. [Supabase Auth configuration](https://supabase.com/docs/guides/auth/general-configuration)

Provision these **production-specific** values through the project secret manager or Edge Secrets settings. Confirm names only. Keep the disposable keys separate.

| Hosted Edge value | Requirement |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Injected by Supabase. The current Edge code expects the legacy anon and service-role values to remain available. If production disables legacy keys, stop and review a compatible forward code change. |
| `HADIR_ACTIVATION_HMAC_KEY` | Standard base64 of 32 random bytes. Stable across releases. Replacement invalidates outstanding activation codes. |
| `HADIR_PUSH_WORKER_KEY` | Unpadded base64url of 32 random bytes. Use the same production value in the worker and approved production scheduler secret. |
| `HADIR_VAPID_PUBLIC_KEY`, `HADIR_VAPID_PRIVATE_KEY`, `HADIR_VAPID_SUBJECT` | Generate a separate production P-256 pair. Subject is a monitored `mailto:` address. Share only the public key with Vite. Preserve the pair across releases. |

```powershell
npx.cmd supabase@3.5.0 functions deploy register-employee --remote=ynsmpkiylstbbpphwhqm --use-api --no-verify-jwt --yes
npx.cmd supabase@3.5.0 functions deploy generate-activation-code --remote=ynsmpkiylstbbpphwhqm --use-api --no-verify-jwt --yes
npx.cmd supabase@3.5.0 functions deploy redeem-activation-code --remote=ynsmpkiylstbbpphwhqm --use-api --no-verify-jwt --yes
npx.cmd supabase@3.5.0 functions deploy send-attendance-notifications --remote=ynsmpkiylstbbpphwhqm --use-api --no-verify-jwt --yes
npx.cmd supabase@3.5.0 functions list --remote=ynsmpkiylstbbpphwhqm
```

Require four ACTIVE functions with the intended versions and `verify_jwt=false`. Registration and issuance verify the actual caller JWT and role in the handler/database. Redemption uses the code and server-side claim. The worker requires its scheduler credential. Verify missing and wrong authorization on protected endpoints before exposing UI traffic. [Supabase Edge environment secrets](https://supabase.com/docs/guides/functions/secrets)

## 3. Secure department and administrator bootstrap

In the original Dashboard, use Auth Users to create one maintainer-approved confirmed email/password account. Use a generated password stored in the team's password manager. Capture the native user UUID from Auth. Only the owner may run the following in the original project's SQL Editor after replacing the UUID, department values and administrator display name. The sample values suit a fictional demo department. A real department and real attendance require workplace authorization. The transaction fails if the Auth row is absent, unconfirmed, deleted, already mapped, or the department code is occupied. If the Auth account was created but the transaction outcome is ambiguous, inspect the exact profile and department before retrying.

```sql
begin;
do $bootstrap$
declare
  v_admin uuid := '00000000-0000-0000-0000-000000000000'; -- Replace with native Auth UUID
  v_department uuid;
begin
  if not exists (
    select 1 from auth.users u
    where u.id = v_admin and u.email is not null
      and u.email_confirmed_at is not null and u.deleted_at is null
  ) then
    raise exception 'BOOTSTRAP_CONFIRMED_AUTH_USER_REQUIRED';
  end if;
  if exists (select 1 from public.profiles p where p.user_id = v_admin) then
    raise exception 'BOOTSTRAP_PROFILE_ALREADY_EXISTS';
  end if;

  insert into public.departments (name, code, is_active)
    values ('HADIR Demo Operations', 'DEMO', true)
    returning department_id into v_department;
  insert into public.profiles (user_id, department_id, name, role, is_active, activated_at)
    values (v_admin, v_department, 'Demo Administrator', 'admin', true, now());
  insert into public.settings (department_id, updated_by)
    values (v_department, v_admin);
end;
$bootstrap$;
commit;
```

Verify from owner SQL that exactly one active department, one activated admin profile and one matching settings row exist for the chosen identifiers. Check the settings audit actor and Mon–Fri defaults at 08:00, 09:30 and 10:00 MYT. Password sign-in and the authorized admin directory must also work. Admin profiles may leave `provider_email` null. Employee identities and their synthetic emails are created by the existing registration Edge Function.

## 4. Frontend cutover and acceptance

Set these three public build variables on the production frontend host, build the reviewed integration commit, and initially keep the deployment restricted to release testers. Use an HTTPS origin, SPA navigation fallback, and same-origin manifest/service worker. Keep authenticated requests network-only and clear old broad caches on service worker upgrades.

```dotenv
VITE_SUPABASE_URL=https://ynsmpkiylstbbpphwhqm.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<production publishable key>
VITE_HADIR_VAPID_PUBLIC_KEY=<production VAPID public key>
```

The Vite app receives public values only. Keep CLI tokens, service-role credentials, HMAC keys, worker credentials, and the VAPID private key out of the bundle and repository.

### Static-only service worker release gate

- Use a new versioned HADIR cache. Only cache an explicit list of public, same-origin static GET assets and approved build assets. Keep navigations and HTML network-only, along with all API, Auth, Edge, cross-origin, and credentialed requests. Cache only successful same-origin static responses. The offline state must show no previous user data.
- On worker activation, await deletion of legacy HADIR caches, including the admin branch's unsafe `hadir-v2` and the superseded `hadir-v3` when changing versions. Preserve the current cache and caches owned by other applications on the same origin. Ensure old workers stop controlling existing tabs before accepting the migration. Clear protected application state on sign-out and never persist API responses in the Cache API.
- In a disposable browser profile, seed the legacy HADIR cache with a harmless sentinel, an unrelated cache with a different sentinel, and open two previously controlled tabs. Upgrade through the normal service worker lifecycle. Verify both tabs switch to the new worker after applying the update or reopening, the legacy entries disappear, the unrelated cache survives, and authenticated requests are never served from cache. Test online, offline, and an account switch. Use DevTools Cache Storage and Network for evidence.

### Disposable browser integration acceptance

Run using the reviewed frontend build with `https://yqljstuvhnzamgflnytr.supabase.co` and its public keys. Use dedicated fictional accounts in two departments with owner-approved cleanup. Keep scheduling off. Record browser/OS, build SHA and each pass, fail or deferred result. The frontend owners implement the UI; this matrix is their shared acceptance gate.

| Area | Browser checks |
| --- | --- |
| Auth and route guards | Provisioned admin password sign-in, employee code-only session, refresh and reload persistence, correct role on both routes, sign-out and clearance of protected state. Confirm anonymous or ineligible sessions cannot load protected data, and one department cannot view another. |
| Registration and activation | Register by name, retry the same request UUID, reject changed payload on replay, and accept duplicate names under new UUIDs. Verify the directory shows the unactivated employee to the admin. Reissue the activation code and reject the previous and used codes. Test employee and cross-department issuance denial and safe error states. |
| Attendance and dashboard | Submit and edit same-day attendance while preserving `submitted_at`. Cover valid and invalid Mix and On Leave input and standalone MC. Verify own-only raw and personal history, masked shared roster, derived Pending, exact summary totals, and daily/weekly/monthly history filters. Confirm shared results omit leave details and private timestamps. |
| Management and session cutoff | Rename through the admin UI. Deactivate and verify roster visibility and immediate HADIR denial. Reactivate, confirm old and refreshed sessions stay blocked, then redeem a new code and verify that fresh access restores preserved history. Verify ordinary employees cannot run management actions. |
| Settings | Load own-department settings, save working days, MYT times and reminders toggle as admin, and verify persistence after reload. Reject invalid weekdays, out-of-order times and employee writes. |
| Push and PWA | Verify manifest/install, user-gesture opt-in and denied/unsupported states, multiple device registrations, idempotent registration, foreign-device rejection and own-device removal. Test installed iOS Home Screen permission and fixed same-origin click destinations. Exercise the cache upgrade test above. Use a controlled browser subscription for real delivery only after scheduler approval; keep browser receipt pending until observed. |
| Error and security gates | Check missing/incorrect credentials, private schema HTTP 406/`PGRST106`, deny worker invocation without its scheduler credential, and confirm safe loading, empty, and retry states. Keep expired-signed-JWT, hosted activation fault injection and still-deferred concurrency cases explicitly outstanding. |

Require both role owners and the backend maintainer to accept the intended launch scope before public frontend cutover. Preserve the [API contract](API_CONTRACT.md) as the source of request and response shapes.

## 5. Production scheduler configuration (keep disabled)

The committed workflow is disposable-only. For an approved production follow-up, derive `.github/workflows/hadir-production-notifications.yml` from the tested [disposable workflow](../.github/workflows/hadir-disposable-notifications.yml). Make these exact scope substitutions and retain method, redirect, timeout, batch cap, response validation, repository/default-branch guards and `permissions: {}`.

| Workflow field | Production setting |
| --- | --- |
| Literal endpoint | `https://ynsmpkiylstbbpphwhqm.supabase.co/functions/v1/send-attendance-notifications` |
| GitHub environment and concurrency group | `hadir-production-notifications`, branch protection restricted to reviewed default branch `main`, with `cancel-in-progress: false` |
| Environment secrets | `HADIR_PRODUCTION_WORKER_KEY` from the original worker configuration and `HADIR_PRODUCTION_SUPABASE_API_KEY` from the original publishable/anon key. Replace the two corresponding step environment names and inline Node lookups. |
| Opt-in repository variable | `HADIR_PRODUCTION_SCHEDULER_ENABLED`. Leave absent or false. Keep the disposable variable separate. |
| Schedule and manual trigger | `2-57/5 * * * *` plus `workflow_dispatch`. The workflow must be on the default branch. Each job drains a bounded number of batches. |

Keep Supabase Cron and pg_net out of this flow. Hosted pg_net queue ACLs are managed and the scheduler credential must stay out of that queue. After organizer permission and explicit approval only, allow the reviewed default branch and enable the production variable. Run one authorized manual invocation, verify sanitized counters, and confirm a scheduled tick and a controlled device receipt. Pause by clearing the variable and waiting for any active job. GitHub can delay or drop runs. The database schedules in MYT per department, deduplicates jobs, enqueues only within **15 minutes** of each scheduled time, and expires delivery after **45 minutes** on the same MYT day. Missing the enqueue window may skip the event. [GitHub schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## 6. Fictional demo and recovery

For a concise demonstration, use the dedicated fictional department and admin above. Register **Aina Demo**, **Kumar Demo** and **Mei Demo**. Activate Aina and Kumar. Leave Mei unactivated to demonstrate the directory and attendance roster difference. Keep Kumar pending, have Aina submit WIO and edit to Mix, and show the admin totals and personal/shared masking. Use a temporary MC submission only if the fixture is fictional and the team is demonstrating masking. Show deactivation and issue a fresh code for reactivation. Keep passwords and codes out of screen recordings. Capture the department UUID, fixture Auth UUIDs and request IDs for later owner-scoped cleanup. Keep demo records separate from real workplace data. Use the disposable runbook for automated fixture cleanup; do not run its test runner against production.

- **Partial database release:** Freeze cutover. Capture failed migration and actual history. Use an approved forward migration and repeat catalog and scope checks. Do not reset, relink, edit applied files, mark an unapplied migration as applied, or rerun destructive commands.
- **Bad frontend or Edge release:** Pause scheduling and roll back the frontend host to the last compatible build or maintenance page. Redeploy only a previously verified Edge source version compatible with the current schema, using an explicit production ref. Re-run the affected checks before reopening access.
- **Data loss or wrong-target incident:** Stop writes and scheduling, protect the evidence, and have the owner verify the backup/PITR boundary and Auth impact. Restore or validate in isolation where supported before approved cutover. Preserve audit history. [Supabase database backups](https://supabase.com/docs/guides/platform/backups)
- **Credential or delivery incident:** Pause the scheduler, review scoped status and claim history, and coordinate any approved rotation across the worker and scheduler. Reissue codes after an HMAC replacement. VAPID replacement requires browser resubscription. Reconcile registration by request ledger before any compensation. Preserve ambiguous delivery records and avoid replaying stale sends automatically.
