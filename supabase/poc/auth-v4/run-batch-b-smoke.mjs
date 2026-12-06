import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const project = 'yqljstuvhnzamgflnytr'
const url = `https://${project}.supabase.co`
const env = name => process.env[`SUPABASE_${name}`] || process.env[`POC_SUPABASE_${name}`]
if (process.argv.length !== 3 || process.argv[2] !== project || env('URL')?.replace(/\/$/, '') !== url) {
  throw new Error('Use the explicitly approved disposable project')
}
const anonKey = env('ANON_KEY')
const serviceKey = env('SERVICE_ROLE_KEY')
if (!anonKey || !serviceKey) throw new Error('Disposable API credentials are required')

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const service = createClient(url, serviceKey, { auth })
const client = () => createClient(url, anonKey, { auth })
const email = 'batch-b-smoke-admin@internal.hadir.example'
const employeeName = 'Fictional Batch B Smoke Employee'
const requestId = randomUUID()
let checks = 0
let checkpoint = 'administrator session'

function equal(value, expected) {
  assert.deepEqual(value, expected)
  checks++
}
function verified(ok) {
  assert.ok(ok)
  checks++
}
async function rpc(sessionClient, name, args) {
  const { data, error } = await sessionClient.rpc(name, args)
  if (error) throw new Error('Unexpected RPC result')
  return data
}
async function edge(name, body, session) {
  const result = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: {
      apikey: anonKey, 'content-type': 'application/json',
      ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
    }, body: JSON.stringify(body),
  })
  return { status: result.status, body: await result.json() }
}
async function setSession(session) {
  const appClient = client()
  const result = await appClient.auth.setSession(session)
  if (result.error || !result.data.session) throw new Error('Native session unavailable')
  return { appClient, session: result.data.session }
}
async function activate(id, adminSession) {
  const issued = await edge('generate-activation-code', { user_id: id }, adminSession)
  equal(issued.status, 201)
  const redeemed = await edge('redeem-activation-code', { code: issued.body.code })
  equal(redeemed.status, 200)
  equal(Object.keys(redeemed.body).sort(), ['access_token', 'expires_in', 'refresh_token', 'token_type'])
  return setSession(redeemed.body)
}

try {
  const link = await service.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error || !link.data?.properties?.hashed_token) throw new Error('Fixture admin unavailable')
  const admin = client()
  const signedIn = await admin.auth.verifyOtp({ type: 'magiclink', token_hash: link.data.properties.hashed_token })
  if (signedIn.error || !signedIn.data.session) throw new Error('Fixture login failed')
  equal(signedIn.data.user?.email, email)
  const adminSession = signedIn.data.session
  const initial = await rpc(admin, 'department_attendance_summary')
  equal(initial[0]?.total, 1)

  checkpoint = 'employee registration and first activation'
  const registered = await edge('register-employee', { name: employeeName, request_id: requestId }, adminSession)
  equal(registered.status, 201)
  const id = registered.body.user_id
  verified(/^[a-f\d-]{36}$/i.test(id))
  equal(registered.body, { user_id: id, name: employeeName, role: 'employee', is_active: true, activated: false })
  equal((await rpc(admin, 'department_directory')).find(row => row.user_id === id)?.activated, false)
  const employee = await activate(id, adminSession)
  equal(employee.session.user.id, id)
  equal((await rpc(admin, 'department_attendance')).find(row => row.user_id === id)?.status, 'Pending')

  checkpoint = 'attendance, masking and dashboard'
  const original = (await rpc(employee.appClient, 'submit_attendance', { p_status: 'MC' }))[0]
  equal(original.status, 'MC')
  const dates = { from_date: original.date, to_date: original.date }
  const ownHistory = await rpc(employee.appClient, 'personal_attendance', dates)
  equal(ownHistory[0]?.status, 'MC')
  const masked = (await rpc(admin, 'department_attendance')).find(row => row.user_id === id)
  equal(masked?.status, 'On Leave')
  verified(masked.responded && !('leave_type' in masked) && !('submitted_at' in masked))
  const raw = await admin.from('attendance').select('user_id').eq('user_id', id)
  equal([raw.error, raw.data], [null, []])
  const updated = (await rpc(employee.appClient, 'submit_attendance', { p_status: 'WFH' }))[0]
  equal([updated.date, updated.status, updated.submitted_at], [original.date, 'WFH', original.submitted_at])
  const summary = (await rpc(admin, 'department_attendance_summary'))[0]
  equal([summary.total, summary.responded, summary.pending], [2, 1, 1])

  checkpoint = 'deactivation, reactivation and fresh session'
  const target = { p_target_user_id: id }
  equal((await rpc(admin, 'deactivate_employee', target))[0]?.is_active, false)
  equal(await rpc(employee.appClient, 'department_directory'), [])
  verified(!(await rpc(admin, 'department_attendance')).some(row => row.user_id === id))
  equal((await rpc(admin, 'reactivate_employee', target))[0]?.activated, true)
  equal(await rpc(employee.appClient, 'department_directory'), [])
  const refreshed = await client().auth.refreshSession({ refresh_token: employee.session.refresh_token })
  verified(!refreshed.error && refreshed.data.session)
  const old = await setSession(refreshed.data.session)
  equal(await rpc(old.appClient, 'personal_attendance', dates), [])
  const fresh = await activate(id, adminSession)
  equal(fresh.session.user.id, id)
  equal((await rpc(fresh.appClient, 'personal_attendance', dates))[0]?.status, 'WFH')
  equal((await rpc(admin, 'department_attendance')).find(row => row.user_id === id)?.status, 'WFH')

  console.log(`SUITE PASSED: phase1f_batch_b_smoke (${checks} assertions)`)
} catch {
  console.error(`SUITE FAILED at ${checkpoint} after ${checks} assertions. Retain the fixture ledger for owner-scoped cleanup.`)
  process.exitCode = 1
} finally {
  console.log('Fictional registration request ID: ' + requestId)
}
