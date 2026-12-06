import assert from 'node:assert/strict'
import { createECDH, randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

const project = 'yqljstuvhnzamgflnytr'
const url = `https://${project}.supabase.co`
const env = name => process.env[`SUPABASE_${name}`] || process.env[`POC_SUPABASE_${name}`]
if (process.argv.length !== 3 || process.argv[2] !== project || env('URL')?.replace(/\/$/, '') !== url) {
  throw new Error('Use the explicitly approved disposable project URL and reference')
}
const anonKey = env('ANON_KEY')
const serviceKey = env('SERVICE_ROLE_KEY')
if (!anonKey || !serviceKey) throw new Error('Disposable API credentials are required')

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const service = createClient(url, serviceKey, { auth })
const anonymous = () => createClient(url, anonKey, { auth })
const adminEmail = 'batch-a-sdk-admin@internal.hadir.example'
const targetEmail = 'batch-a-sdk-employee@internal.hadir.example'
const otherEmail = 'batch-a-sdk-other@internal.hadir.example'
let checks = 0
let checkpoint = 'fixture identities'

function equal(actual, expected, label) {
  assert.deepEqual(actual, expected, label)
  checks += 1
}

function ok(value, label) {
  assert.ok(value, label)
  checks += 1
}

async function signIn(email) {
  const link = await service.auth.admin.generateLink({ type: 'magiclink', email })
  if (link.error || !link.data?.properties?.hashed_token) throw new Error('Fixture link unavailable')
  const result = await anonymous().auth.verifyOtp({
    type: 'magiclink', token_hash: link.data.properties.hashed_token,
  })
  if (result.error || !result.data.session) throw new Error('Native fixture session unavailable')
  return result.data.session
}

function using(session) {
  return createClient(url, anonKey, {
    auth, global: { headers: { Authorization: `Bearer ${session.access_token}` } },
  })
}

async function edge(name, body, session) {
  const result = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
      ...(session ? { authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  })
  return { status: result.status, body: await result.json() }
}

const issue = (id, session) => edge('generate-activation-code', { user_id: id }, session)
const redeem = code => edge('redeem-activation-code', { code })

function expectIssued(result) {
  equal(result.status, 201, 'issuance success')
  equal(Object.keys(result.body).sort(), ['code', 'expires_at'], 'only code and expiry returned')
  ok(/^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/.test(result.body.code), 'Crockford code format')
  const ttl = Date.parse(result.body.expires_at) - Date.now()
  ok(ttl > 23 * 3600000 && ttl < 25 * 3600000, 'approximately one day validity')
}

function expectSession(result) {
  equal(result.status, 200, 'redemption success')
  equal(Object.keys(result.body).sort(), ['access_token', 'expires_in', 'refresh_token', 'token_type'],
    'only native session credentials returned')
  ok(result.body.access_token && result.body.refresh_token, 'native access and refresh tokens returned')
  return result.body
}

async function nativeIdentity(session) {
  const verified = await anonymous().auth.getUser(session.access_token)
  if (verified.error || !verified.data.user) throw new Error('Native credentials rejected')
  equal(verified.data.user.email, targetEmail, 'fixture native identity')
  return verified.data.user.id
}

async function activationTime(client, identity) {
  const result = await client.from('profiles').select('activated_at').eq('user_id', identity).single()
  if (result.error) throw new Error('No eligible profile visible')
  return result.data.activated_at
}

async function expectBlocked(session) {
  const client = using(session)
  const { error, data } = await client.rpc('department_directory')
  equal([error, data], [null, []], 'old session has no eligible roster')
  const removal = await client.rpc('remove_push_subscription', { p_subscription_id: randomUUID() })
  equal(removal.error?.code, '42501', 'old session cannot mutate subscriptions')
}

try {
  const adminSession = await signIn(adminEmail)
  const otherSession = await signIn(otherEmail)
  const admin = using(adminSession)
  const other = using(otherSession)
  const directory = await admin.rpc('department_directory')
  equal(directory.error, null, 'fixture directory visible')
  const target = directory.data.find(row => row.name === 'Fictional Batch A Employee')
  ok(target?.is_active && !target.activated, 'dedicated target starts unactivated')
  const targetId = target.user_id
  const otherId = otherSession.user.id
  equal(otherSession.user.email, otherEmail, 'fictional foreign-department fixture')

  checkpoint = 'activation issuance and concurrent redemption'
  equal((await issue(targetId)).status, 401, 'unauthenticated issuance denied')
  equal((await issue(targetId, otherSession)).status, 403, 'ordinary employee cannot issue')
  equal((await issue(otherId, adminSession)).status, 403, 'cross-department issuance denied')
  const first = await issue(targetId, adminSession)
  expectIssued(first)
  const second = await issue(targetId, adminSession)
  expectIssued(second)
  ok(first.body.code !== second.body.code, 'different code on reissuance')
  equal((await redeem(first.body.code)).status, 401, 'previous code revoked')
  const results = await Promise.all([redeem(second.body.code), redeem(second.body.code)])
  equal(results.map(r => r.status).sort(), [200, 401], 'exactly one concurrent redemption')
  const original = expectSession(results.find(r => r.status === 200))
  equal(await nativeIdentity(original), targetId, 'native identity matches the employee')
  equal((await redeem(second.body.code)).status, 401, 'used code rejected')
  const originalClient = using(original)
  const activatedAt = await activationTime(originalClient, targetId)
  ok(activatedAt, 'first activation timestamp set')

  checkpoint = 'settings and push ownership'
  const settings = {
    p_working_days: [1, 3, 7], p_reminder_time: '08:15', p_followup_time: '09:15',
    p_summary_time: '10:15', p_reminders_enabled: false,
  }
  const saved = await admin.rpc('update_settings', settings)
  equal(saved.error, null, 'admin can update settings')
  equal(saved.data.working_days, settings.p_working_days, 'working days roundtrip')
  equal([saved.data.reminder_time, saved.data.followup_time, saved.data.summary_time,
    saved.data.reminders_enabled, saved.data.updated_by],
  ['08:15:00', '09:15:00', '10:15:00', false, adminSession.user.id], 'schedule and audit actor roundtrip')
  equal((await originalClient.rpc('update_settings', settings)).error?.code, '42501', 'employee settings denied')
  equal((await admin.rpc('update_settings', { ...settings, p_working_days: [1, 1] })).error?.code,
    '22023', 'duplicate working day denied')

  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const input = {
    p_endpoint: `https://fcm.googleapis.com/fcm/send/fictional-${randomUUID()}`,
    p_p256dh: ecdh.getPublicKey().toString('base64url'),
    p_auth: randomBytes(16).toString('base64url'),
  }
  const device = await originalClient.rpc('register_push_subscription', input)
  ok(!device.error && device.data, 'employee registers a device')
  equal((await originalClient.rpc('register_push_subscription', input)).data, device.data, 'same device replays')
  const extra = await originalClient.rpc('register_push_subscription', { ...input, p_endpoint: input.p_endpoint + '-2' })
  ok(extra.data && extra.data !== device.data, 'separate device supported')
  equal((await other.rpc('register_push_subscription', input)).error?.code, '23505', 'active foreign endpoint denied')
  equal((await other.rpc('remove_push_subscription', { p_subscription_id: device.data })).data,
    false, 'foreign device removal denied')
  equal((await originalClient.rpc('register_push_subscription', { ...input, p_endpoint: 'https://127.0.0.1/fixture' }))
    .error?.code, '22023', 'unsafe destination denied')
  equal((await originalClient.rpc('remove_push_subscription', { p_subscription_id: device.data })).data,
    true, 'own device removed')
  equal((await other.rpc('register_push_subscription', input)).error?.code, '23505', 'inactive foreign endpoint denied')

  checkpoint = 'returning employee cutoff'
  const employee = { p_target_user_id: targetId }
  const deactivated = await admin.rpc('deactivate_employee', employee)
  equal(deactivated.data?.[0]?.is_active, false, 'employee deactivated')
  equal(deactivated.data?.[0]?.disabled_subscriptions, 1, 'remaining active device disabled')
  equal((await issue(targetId, adminSession)).status, 403, 'inactive target cannot receive code')
  equal((await admin.rpc('reactivate_employee', employee)).data?.[0]?.activated, true, 'returning employee reactivated')
  await expectBlocked(original)
  const refreshed = await anonymous().auth.refreshSession({ refresh_token: original.refresh_token })
  ok(refreshed.data.session && !refreshed.error, 'old session still refreshes natively')
  await expectBlocked(refreshed.data.session)
  const returning = await issue(targetId, adminSession)
  expectIssued(returning)
  const fresh = expectSession(await redeem(returning.body.code))
  equal(await nativeIdentity(fresh), targetId, 'returning native identity unchanged')
  equal(await activationTime(using(fresh), targetId), activatedAt, 'first activation time preserved')
  equal((await using(fresh).rpc('remove_push_subscription', { p_subscription_id: extra.data })).data,
    false, 'previously disabled subscription stays disabled')
  await expectBlocked(refreshed.data.session)

  console.log(`SUITE PASSED: phase1f_batch_a_runtime (${checks} assertions)`)
} catch {
  console.error(`SUITE FAILED at ${checkpoint} after ${checks} assertions. Follow the fixture cleanup instructions.`)
  process.exitCode = 1
}
