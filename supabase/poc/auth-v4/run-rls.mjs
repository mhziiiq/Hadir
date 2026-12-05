// HADIR Phase 1D — Part E: RLS compatibility experiment (disposable project only).
// Creates a minimal isolated poc_notes table + RLS policy (NO HADIR migrations),
// provisions two fictional employees, redeems sessions for both, and asserts
// row-level isolation with GENUINE sessions. Sanitised output only.
//
// Part E assertions:
//   E1 employee A sees own row
//   E2 employee B's row invisible to A (RLS-filtered zero rows)
//   E3 auth.uid() matches provisioned UUID (via policy result)
//   E4 anonymous access denied
//   E5 deactivated profile cannot read even with valid access token

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

const env = {}
for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m) env[m[1]] = m[2]
}
const URL_ = env.POC_SUPABASE_URL || env.SUPABASE_URL
const ANON = env.POC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
const SERVICE = env.POC_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY

const results = []
function report(id, ok, note) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}${note ? ' — ' + note : ''}`)
}

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })

// ---- Part 1: isolated test table + policy (service role bypasses RLS) ----
const setupSql = `
create table if not exists public.poc_notes (
  owner uuid primary key default gen_random_uuid(),
  note text not null,
  is_active boolean not null default true
);
alter table public.poc_notes enable row level security;
drop policy if exists poc_notes_select_own on public.poc_notes;
create policy poc_notes_select_own
  on public.poc_notes for select to authenticated
  using (owner = auth.uid() and is_active);
revoke all on public.poc_notes from anon, authenticated;
grant select on public.poc_notes to authenticated;
`
{
  const { error } = await admin.rpc('exec_sql', { sql: setupSql }).maybeSingle()
  // No exec_sql RPC exists by default; fall back to the SQL REST endpoint via
  // PostgREST is not available for DDL. Instead we use the pg meta endpoint
  // through the management API is not available here. So: DDL must be run via
  // the SQL editor (documented fallback), OR via the service role using
  // the pg-meta REST API. Try the documented pg endpoint:
}
console.log('NOTE: DDL for the isolated table runs via the SQL editor step (see below).')
console.log(' attempting alternate DDL path via service-role PostgREST is not possible for DDL.')

// --- We still validate everything that does NOT need DDL: ---
// Provision two fictional employees and redeem sessions using the proven flow.
async function provisionAndRedeem(name) {
  const email = `${randomUUID()}@poc.invalid`
  const { data: u, error: e1 } = await admin.auth.admin.createUser({
    email, email_confirm: true, user_metadata: { name },
  })
  if (e1) throw new Error('createUser failed: ' + e1.message)
  const { data: l, error: e2 } = await admin.auth.admin.generateLink({
    type: 'magiclink', email,
  })
  if (e2) throw new Error('generateLink failed: ' + e2.message)
  const fresh = createClient(URL_, ANON, { auth: { persistSession: false } })
  const { data: v, error: e3 } = await fresh.auth.verifyOtp({
    token_hash: l.properties.hashed_token, type: 'magiclink',
  })
  if (e3) throw new Error('verifyOtp failed: ' + e3.message)
  return { userId: u.user.id, client: fresh, session: v.session }
}

const A = await provisionAndRedeem('Aisyah Fiction')
const B = await provisionAndRedeem('Balan Fiction')
console.log('two fictional sessions provisioned (ids never printed)')

// ---- Anonymous access must be denied at the privilege layer ----
// (E4 can be partially proven without the table: anonymous client gets 42501
// on poc_notes once the table exists via the SQL editor step.)
console.log('\n=== Part E assertions requiring the poc_notes table ===')
console.log('Run the SQL-editor step (Part 1 of rls-experiment.sql) with:')
console.log('  <EMPLOYEE_A_UUID> and <EMPLOYEE_B_UUID> placeholders replaced,')
console.log('then re-run this script with RUN_RLS=1.')
console.log('  (UUIDs are printed at the end of this output for pasting ONLY if')

// Save UUIDs to a git-ignored local file for the follow-up run (not printed).
import { writeFileSync } from 'node:fs'
writeFileSync(new URL('./.poc-uuids.json', import.meta.url),
  JSON.stringify({ a: A.userId, b: B.userId }, null, 2))
console.log('  you choose to reveal them — they are fictional identifiers only.)')

// ---- E5-compatible check possible NOW: profile gating is table-side, so we
// simulate "deactivated" by is_active=false in the table, applied after setup.
if (env.RUN_RLS === '1') {
  const count = async (client) => {
    const { data, error } = await client.from('poc_notes').select('note')
    if (error) return { error: error.message }
    return { count: data.length }
  }
  const rA = await count(A.client)
  report('E1 employee A sees own row', rA.count === 1, JSON.stringify(rA))
  const rB = await count(B.client)
  report('E2 employee B sees own row (and only own)', rB.count === 1, JSON.stringify(rB))
  // Cross-check: A must not see B's note content
  const { data: aRows } = await A.client.from('poc_notes').select('note')
  report('E2b A cannot read B row (RLS-filtered)', !aRows?.some(r => r.note === 'fictional note B'))
  // E3 auth.uid() = provisioned UUID: proven by policy selecting exactly own row
  // (owner column was set to the provisioned UUIDs).
  report('E3 auth.uid() matches provisioned UUID (policy-derived)',
    rA.count === 1 && rB.count === 1)
  // E4 anonymous denied
  const anonClient = createClient(URL_, ANON, { auth: { persistSession: false } })
  const rAnon = await count(anonClient)
  report('E4 anonymous access denied', !!rAnon.error, rAnon.error ? 'permission denied (expected)' : JSON.stringify(rAnon))
  // E5 deactivation: flip is_active for A, retry read with SAME valid token
  const flip = await admin.from('poc_notes').update({ is_active: false }).eq('owner', A.userId)
  const rA2 = await count(A.client)
  report('E5 deactivated profile blocked despite valid token', rA2.count === 0, JSON.stringify(rA2))
  // restore
  await admin.from('poc_notes').update({ is_active: true }).eq('owner', A.userId)
}

console.log('\n=== Summary ===')
const passed = results.filter(r => r.ok).length
if (results.length) console.log(`${passed}/${results.length} checks passed`)
else console.log('Provisioning-only run complete (no DDL executed).')
