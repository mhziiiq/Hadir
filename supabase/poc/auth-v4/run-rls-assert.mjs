// HADIR Phase 1D — Part E RLS assertions (disposable project only).
// REUSES the two existing fictional identities (from .poc-uuids.json):
// sessions are re-issued for the SAME auth.users rows via generateLink+verifyOtp,
// so auth.uid() resolves to the UUIDs the poc_notes rows reference.
// Sanitised output: PASS/FAIL and booleans only. No tokens, keys or emails printed.

import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = {}
for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/)
  if (m) env[m[1]] = m[2]
}
const URL_ = env.POC_SUPABASE_URL || env.SUPABASE_URL
const ANON = env.POC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
const SERVICE = env.POC_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY

const { a: uuidA, b: uuidB } = JSON.parse(
  readFileSync(new URL('./.poc-uuids.json', import.meta.url), 'utf8'))

const results = []
function report(id, ok, note) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}${note ? ' — ' + note : ''}`)
}

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })

// Look up the existing fictional users' emails by UUID (never printed).
async function emailFor(uuid) {
  let page = 1
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    if (error) throw new Error('listUsers failed: ' + error.message)
    const hit = data.users.find(u => u.id === uuid)
    if (hit) return hit.email
    if (data.users.length < 200) throw new Error('user not found in disposable project')
    page++
  }
}

// Re-issue a genuine session for an EXISTING identity (proven flow).
async function sessionFor(uuid) {
  const email = await emailFor(uuid)
  const { data: l, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) throw new Error('generateLink failed: ' + error.message)
  const fresh = createClient(URL_, ANON, { auth: { persistSession: false } })
  const { data: v, error: e3 } = await fresh.auth.verifyOtp({
    token_hash: l.properties.hashed_token, type: 'magiclink',
  })
  if (e3) throw new Error('verifyOtp failed: ' + e3.message)
  const { data: u } = await fresh.auth.getUser()
  if (u?.user?.id !== uuid) throw new Error('session identity mismatch')
  return fresh
}

const clientA = await sessionFor(uuidA)
const clientB = await sessionFor(uuidB)
console.log('sessions re-issued for both existing fictional identities (same UUIDs)')

const sel = (c) => c.from('poc_notes').select('owner,note,is_active')

// E1 own-row access
{
  const { data, error } = await sel(clientA)
  report('E1 employee A reads own row (exactly 1, correct row)',
    !error && data?.length === 1 && data[0].owner === uuidA && data[0].note === 'fictional note A')
}

// E2 cross-user isolation (RLS-filtered)
{
  const { data, error } = await sel(clientA)
  report('E2 A cannot see B row (RLS-filtered, zero extra rows)',
    !error && !data?.some(r => r.owner === uuidB))
  const { data: dataB } = await sel(clientB)
  report('E2b B sees only own row', dataB?.length === 1 && dataB[0].owner === uuidB)
}

// E3 auth.uid() matches provisioned UUID (policy owner = auth.uid(), rows visible)
{
  const { data, error } = await sel(clientA)
  report('E3 auth.uid() matches provisioned UUID (policy-derived)',
    !error && data?.length === 1 && data[0].owner === uuidA)
}

// E4 anonymous access denied (privilege layer)
{
  const anon = createClient(URL_, ANON, { auth: { persistSession: false } })
  const { data, error } = await sel(anon)
  report('E4 anonymous access denied (permission error)', !!error && !data,
    error ? 'error class: permission denied' : 'unexpected rows returned')
}

// E4b direct client mutations denied for authenticated (select-only grant)
{
  const i = await clientA.from('poc_notes').insert({ owner: uuidA, note: 'x', is_active: true })
  report('E4b INSERT denied for authenticated client', !!i.error)
  const u = await clientA.from('poc_notes').update({ note: 'x' }).eq('owner', uuidA)
  report('E4c UPDATE denied for authenticated client', !!u.error)
  const d = await clientA.from('poc_notes').delete().eq('owner', uuidA)
  report('E4d DELETE denied for authenticated client', !!d.error)
}

// E5 deactivation blocks access immediately despite a still-valid token
{
  // service role bypasses RLS: flip the row flag representing profile deactivation
  await admin.rpc('poc_set_active', { target: uuidA, active: false })
  const { data, error } = await sel(clientA)  // SAME genuine access token as E1
  report('E5 deactivated profile blocked despite valid token (0 rows)',
    !error && data?.length === 0)
  // restore for later phases / inventory
  await admin.rpc('poc_set_active', { target: uuidA, active: true })
  const { data: after } = await sel(clientA)
  report('E5b access restored after reactivation (1 row)', after?.length === 1)
}

// E6 global revocation kills the re-issued session family (revocation semantics)
{
  const { data: sess } = await clientA.auth.getSession()
  await admin.auth.admin.signOut(sess.session.access_token, 'global')
  let refreshWorked = true
  try {
    const r = await clientA.auth.refreshSession()
    refreshWorked = !r.error && !!r.data?.session
  } catch { refreshWorked = false }
  report('E6 admin global signOut revokes refresh for re-issued session', !refreshWorked)
}

console.log('\n=== Summary ===')
const passed = results.filter(r => r.ok).length
console.log(`${passed}/${results.length} checks passed`)
if (results.some(r => !r.ok)) {
  console.log('FAILED:', results.filter(r => !r.ok).map(f => f.id).join(', '))
  process.exit(1)
}

