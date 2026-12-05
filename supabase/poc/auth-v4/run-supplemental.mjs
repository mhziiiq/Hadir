// HADIR Phase 1D — supplemental checks (disposable project only):
//  S1 fixture mutation actually changes state (verified via authenticated read)
//  S2/S3 authenticated/anonymous clients CANNOT execute poc_set_active
//  S4 (browser-vs-node persistence distinction documented in report)
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'

const env = {}
for (const line of readFileSync(new URL('./.env', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2]
}
const URL_ = env.POC_SUPABASE_URL || env.SUPABASE_URL
const ANON = env.POC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY
const SERVICE = env.POC_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY
const { a: uuidA } = JSON.parse(readFileSync(new URL('./.poc-uuids.json', import.meta.url), 'utf8'))

const results = []
const report = (id, ok, note) => {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}${note ? ' — ' + note : ''}`)
}

const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } })
const anon = createClient(URL_, ANON, { auth: { persistSession: false } })

// Re-issue session for employee A (existing identity).
async function sessionFor(uuid) {
  let page = 1
  let email
  for (;;) {
    const { data } = await admin.auth.admin.listUsers({ page, perPage: 200 })
    const hit = data.users.find(u => u.id === uuid)
    if (hit) { email = hit.email; break }
    if (data.users.length < 200) throw new Error('not found')
    page++
  }
  const { data: l } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  const fresh = createClient(URL_, ANON, { auth: { persistSession: false } })
  const { error } = await fresh.auth.verifyOtp({ token_hash: l.properties.hashed_token, type: 'magiclink' })
  if (error) throw new Error('verifyOtp failed')
  return fresh
}
const clientA = await sessionFor(uuidA)

// S2 authenticated client cannot execute the fixture function
{
  const { error } = await clientA.rpc('poc_set_active', { target: uuidA, active: false })
  report('S2 authenticated client cannot call poc_set_active', !!error,
    error ? 'permission denied (expected)' : 'unexpected success')
}

// S3 anonymous client cannot execute the fixture function
{
  const { error } = await anon.rpc('poc_set_active', { target: uuidA, active: false })
  report('S3 anonymous client cannot call poc_set_active', !!error,
    error ? 'permission denied (expected)' : 'unexpected success')
}

// S1 fixture mutation via service role actually flips state; authenticated
// employee read reflects the change (state visible through the policy path).
{
  await admin.rpc('poc_set_active', { target: uuidA, active: false })
  const { data } = await clientA.from('poc_notes').select('is_active').eq('owner', uuidA)
  report('S1a deactivate visible to employee (0 rows = blocked)', data?.length === 0)
  await admin.rpc('poc_set_active', { target: uuidA, active: true })
  const { data: back } = await clientA.from('poc_notes').select('is_active').eq('owner', uuidA)
  report('S1b reactivate restores visibility (1 row)', back?.length === 1)
}

// S5 direct client mutations remain denied (fresh session, re-verify)
{
  const i = await clientA.from('poc_notes').insert({ owner: uuidA, note: 'x' })
  const u = await clientA.from('poc_notes').update({ note: 'x' }).eq('owner', uuidA)
  const d = await clientA.from('poc_notes').delete().eq('owner', uuidA)
  report('S5 direct client INSERT/UPDATE/DELETE still denied', !!i.error && !!u.error && !!d.error)
}

console.log('\n=== Summary ===')
const passed = results.filter(r => r.ok).length
console.log(`${passed}/${results.length} checks passed`)
if (results.some(r => !r.ok)) process.exit(1)
