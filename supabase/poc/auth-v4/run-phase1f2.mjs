import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

// See docs/V4_DATABASE_VERIFICATION.md for fixture setup and cleanup.
const target = 'yqljstuvhnzamgflnytr'
if (process.argv.length !== 3 || process.argv[2] !== target) {
  throw new Error('Pass the explicitly approved disposable project reference')
}
const url = `https://${target}.supabase.co`
const anonKey = process.env.SUPABASE_ANON_KEY
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!anonKey || !serviceKey) throw new Error('Provide disposable project credentials in the environment')

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const service = createClient(url, serviceKey, { auth })
const adminEmail = 'f2-runtime-admin@internal.hadir.example'
const employeeEmail = 'f2-runtime-employee@internal.hadir.example'
const endpoint = `${url}/functions/v1/register-employee`
const request = (name = 'Fictional F2 Registration') => ({ name, request_id: randomUUID() })
let checks = 0
let checkpoint = 'fixture sign-in'

function equal(actual, expected, label) {
  assert.deepEqual(actual, expected, label)
  checks += 1
}

async function signIn(email) {
  const link = await service.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error || !link.data?.properties?.hashed_token) throw new Error('Fixture link unavailable')
  const client = createClient(url, anonKey, { auth })
  const { data, error } = await client.auth.verifyOtp({
    type: 'magiclink',
    token_hash: link.data.properties.hashed_token,
  })
  if (error || !data.session) throw new Error('Fixture session unavailable')
  return { client, session: data.session }
}

function asSession(session) {
  return createClient(url, anonKey, {
    auth,
    global: { headers: { Authorization: `Bearer ${session.access_token}` } },
  })
}

function sessionId(session) {
  return JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString()).session_id
}

async function register(token, body) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

function expectCreated(response, input) {
  equal(response.status, 201, 'registration status')
  equal(response.body, {
    user_id: response.body.user_id,
    name: input.name,
    role: 'employee',
    is_active: true,
    activated: false,
  }, 'registration response and exact keys')
  equal(/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(response.body.user_id), true, 'native UUID')
}

async function expectBlocked(session) {
  const client = asSession(session)
  const dates = { from_date: '2000-01-01', to_date: '2099-12-31' }
  const results = await Promise.all([
    client.from('profiles').select('user_id'),
    client.from('departments').select('department_id'),
    client.from('settings').select('department_id'),
    client.from('attendance').select('user_id'),
    client.rpc('department_directory'),
    client.rpc('department_attendance'),
    client.rpc('department_attendance_history', dates),
    client.rpc('personal_attendance', dates),
  ])
  for (const [index, { data, error }] of results.entries()) {
    equal([error, data], [null, []], `protected read ${index + 1} is filtered`)
  }
  const summary = await client.rpc('department_attendance_summary')
  equal([summary.error, summary.data], [null, [{ total: 0, responded: 0, pending: 0, response_rate: null }]],
    'attendance summary returns the empty aggregate')
  const submission = await client.rpc('submit_attendance', { p_status: 'WIO' })
  equal(submission.error?.code, '42501', 'attendance submission denied')
}

try {
  const administrator = await signIn(adminEmail)
  const employee = await signIn(employeeEmail)
  const adminToken = administrator.session.access_token
  const employeeId = employee.session.user.id
  equal(administrator.session.user.email, adminEmail, 'fictional admin fixture')
  equal(employee.session.user.email, employeeEmail, 'fictional employee fixture')

  const admin = asSession(administrator.session)
  const params = (input) => ({
    p_actor_id: administrator.session.user.id,
    p_session_id: sessionId(administrator.session),
    p_request_id: input.request_id,
    p_name: input.name,
  })
  const denied = request()
  checkpoint = 'gateway and caller authorization'
  const preflight = await fetch(endpoint, {
    method: 'OPTIONS',
    headers: { origin: 'https://fiction.invalid', 'access-control-request-method': 'POST' },
  })
  equal(preflight.ok && !!preflight.headers.get('access-control-allow-origin'), true, 'browser preflight')
  equal((await register(null, denied)).status, 401, 'missing JWT')
  equal((await register('fake.jwt.value', denied)).status, 401, 'invalid JWT')
  equal(await register(employee.session.access_token, denied),
    { status: 403, body: { error: 'ADMIN_NOT_ELIGIBLE' } }, 'employee denied')
  equal(await register(adminToken, { ...denied, user_id: employeeId }),
    { status: 422, body: { error: 'VALIDATION_FAILED' } }, 'untrusted target UUID denied')
  for (const rpc of ['reserve', 'reconcile', 'finalize']) {
    const result = await admin.rpc(`${rpc}_employee_registration`, params(denied))
    equal(['42501', 'PGRST202'].includes(result.error?.code), true, `client cannot ${rpc}`)
  }
  const unseen = await service.rpc('reconcile_employee_registration', params(denied))
  equal(unseen.error?.code, 'P0001', 'failed requests left no reservation for the admin')

  checkpoint = 'concurrent registration and replay'
  const input = request()
  const concurrent = await Promise.all([register(adminToken, input), register(adminToken, input)])
  concurrent.forEach((response) => expectCreated(response, input))
  equal(concurrent[0], concurrent[1], 'concurrent requests converge')
  equal(await register(adminToken, input), concurrent[0], 'sequential replay')
  equal(await register(adminToken, { ...input, name: 'Different Name' }),
    { status: 409, body: { error: 'REQUEST_CONFLICT' } }, 'changed payload conflicts')
  const duplicateName = request(input.name)
  const duplicate = await register(adminToken, duplicateName)
  expectCreated(duplicate, duplicateName)
  equal(duplicate.body.user_id !== concurrent[0].body.user_id, true, 'identical name, distinct identity')

  checkpoint = 'discarded responses after genuine writes'
  for (const stage of ['reservation', 'Auth create', 'finalization']) {
    const retry = request(`Fictional F2 Lost ${stage}`)
    const reserve = await service.rpc('reserve_employee_registration', params(retry))
    equal(reserve.error, null, 'reservation committed')
    if (stage !== 'reservation') {
      const create = await service.auth.admin.createUser({
        email: reserve.data.email,
        email_confirm: true,
        app_metadata: { hadir_provisioning_id: reserve.data.provisioning_id },
      })
      equal(create.error, null, 'Auth identity committed')
    }
    if (stage === 'finalization') {
      const finalized = await service.rpc('finalize_employee_registration', params(retry))
      equal(finalized.error, null, 'profile committed')
    }
    const recovered = await register(adminToken, retry)
    expectCreated(recovered, retry)
    const reconciliation = await service.rpc('reconcile_employee_registration', params(retry))
    equal(reconciliation.data, { result: recovered.body }, 'replay agrees with ledger')
  }

  checkpoint = 'untrusted Auth metadata'
  const spoofed = request('Fictional F2 Spoofed Identity')
  const reserved = await service.rpc('reserve_employee_registration', params(spoofed))
  equal(reserved.error, null, 'reserved identity slot')
  const spoof = await service.auth.admin.createUser({
    email: reserved.data.email,
    email_confirm: true,
    user_metadata: { hadir_provisioning_id: reserved.data.provisioning_id },
  })
  equal(spoof.error, null, 'staged mismatched provenance')
  equal(await register(adminToken, spoofed),
    { status: 502, body: { error: 'REGISTRATION_RETRY_REQUIRED' } }, 'spoofed identity fails closed')
  const directory = await admin.rpc('department_directory')
  equal(directory.data?.some((row) => row.user_id === spoof.data.user.id), false, 'spoof has no profile')

  checkpoint = 'native sessions across employee reactivation'
  const oldClient = asSession(employee.session)
  const submission = await oldClient.rpc('submit_attendance', { p_status: 'WIO' })
  equal(submission.error, null, 'old session initially works')
  const employeeTarget = { p_target_user_id: employeeId }
  const deactivated = await admin.rpc('deactivate_employee', employeeTarget)
  equal(deactivated.data?.[0]?.is_active, false, 'employee deactivated')
  await expectBlocked(employee.session)
  const during = await signIn(employeeEmail)
  const reactivated = await admin.rpc('reactivate_employee', employeeTarget)
  equal(reactivated.data, [{ user_id: employeeId, is_active: true, activated: true }], 'employee reactivated')
  await expectBlocked(employee.session)
  await expectBlocked(during.session)
  const refreshed = await employee.client.auth.refreshSession({ refresh_token: employee.session.refresh_token })
  equal(refreshed.error, null, 'old native refresh still works')
  equal(sessionId(refreshed.data.session), sessionId(employee.session), 'refresh preserves session ID')
  await expectBlocked(refreshed.data.session)
  const fresh = await signIn(employeeEmail)
  equal(sessionId(fresh.session) !== sessionId(employee.session), true, 'fresh native session ID')
  const freshClient = asSession(fresh.session)
  const attendance = await freshClient.from('attendance').select('user_id,status')
  equal(attendance.data, [{ user_id: employeeId, status: 'WIO' }], 'fresh session sees preserved attendance')
  const repeated = await admin.rpc('reactivate_employee', employeeTarget)
  equal(repeated.data, reactivated.data, 'already active reactivation is a no-op')
  const stillFresh = await freshClient.rpc('department_directory')
  equal(stillFresh.data?.some((row) => row.user_id === employeeId), true, 'repeat preserves accepted session')

  console.log(`SUITE PASSED: phase1f2_runtime (${checks} assertions)`)
} catch {
  console.error(`SUITE FAILED at ${checkpoint} after ${checks} assertions. Follow the fixture cleanup notes.`)
  process.exitCode = 1
}
