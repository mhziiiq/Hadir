# HADIR Phase 1D — V4 Authentication Proof of Concept

Isolated experiment proving that a supported Supabase Auth workflow can issue
genuine sessions to employees without any employee-facing email address, using
the flow proposed in `docs/V4_RECONCILIATION.md` (Option A).

**This directory is throwaway.** It is not part of the production app, shares
no code with the frontend, and never runs against the Hadir production project.

## Architecture

Two clients, strictly separated:

- **Privileged client** (service-role key): provisioning only —
  `admin.createUser`, `admin.generateLink`, `admin.signOut`, `admin.deleteUser`.
- **Employee client** (anon key, no session): redemption only —
  `verifyOtp({ token_hash, type: 'magiclink' })` → session →
  `setSession` → `getUser` → `refreshSession`.

The privileged client is never used after a session exists on the employee
client (asserted in the script).

## Flow under test (documented APIs only)

1. `auth.admin.createUser({ email: <synthetic-internal>, email_confirm: true, user_metadata: { name } })`
   — creates identity, no session (documented behaviour).
2. `auth.admin.generateLink({ type: 'magiclink', email: <synthetic-internal> })`
   — returns `properties.hashed_token` (and an action_link) **without sending
   email** because delivery is the caller's responsibility with this API.
3. `auth.verifyOtp({ token_hash, type: 'magiclink' })` on the **employee**
   client — mints a genuine session (access + refresh token).
4. `auth.setSession(...)` on a **second, fresh** client — proves the session can
   be installed into a normal browser-style client; persistence across
   "reload" is represented by a third fresh client doing `getSession()`.
5. `auth.getUser()` — identity check.
6. `auth.refreshSession()` — refresh rotation.
7. Repeat `verifyOtp` with the same token_hash — must fail (single-use).
8. `admin.signOut(jwt, { scope: 'global' })` — revocation behaviour.

Synthetic internal email format: `<uuid>@poc.invalid` — the reserved `.invalid`
TLD (RFC 2606) guarantees no accidental delivery to any real mailbox.

## Files

- `.env.example` — template; copy to `.env` and fill.
- `run-poc.mjs` — the test script (sanitised output only).
- `rls-experiment.sql` — Part E RLS compatibility experiment (run in the
  disposable project's SQL editor with a session-supplied JWT, instructions
  inside).
- `cleanup.md` — post-test resource removal steps.

## Run instructions

1. Create a **disposable** Supabase project (separate from Hadir production).
2. In its dashboard: keep "Allow new users to sign up" **off** for the test of
   invite-style provisioning (note: with signup disabled, `createUser` as
   service role still works — this is itself part of the PoC).
3. `cp .env.example .env` and fill the three PoC values.
4. Run: `node run-poc.mjs`
5. Review the sanitised PASS/FAIL summary.
6. Follow `cleanup.md` (requires approval for deletes).

## Safety

- No service-role key, access token, refresh token, token hash or synthetic
  email is ever printed or written to a file — the script prints only
  PASS/FAIL, lengths, booleans and UUID matches.
- Fixture is one fictional employee (`POC_EMPLOYEE_NAME`, default "Aisyah Fiction").
- Nothing touches the Hadir production project or the eight HADIR migrations.
