import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyReply, deliver, isPublicIpv4, notificationPayload, pushEndpoint,
} from '../functions/_shared/push-transport.mts'
import { pinnedPushSender } from '../functions/_shared/pinned-push.mts'

const subscription = {
  kind: 'followup',
  endpoint: 'https://fcm.googleapis.com/fcm/send/fictional-token',
  p256dh: 'fictional-private-to-worker',
  auth: 'fictional-private-to-worker',
  summary: null,
}
const encrypted = { headers: { authorization: 'fictional-vapid', ttl: 300 }, body: new Uint8Array([1]) }
const address = '142.250.190.74'
const lookup = async () => [address]
const eligible = async () => subscription
const noSend = async () => { throw new Error('A connection should not have been attempted') }

test('canonical supported HTTPS providers only', () => {
  for (const endpoint of [
    subscription.endpoint,
    'https://updates.push.services.mozilla.com/wpush/v2/task',
    'https://web.push.apple.com/task',
    'https://wns2-tor.notify.windows.com/task',
  ]) assert.equal(pushEndpoint(endpoint)?.href, endpoint)
  for (const endpoint of [
    'http://fcm.googleapis.com/fcm/send/task',
    'https://127.0.0.1/fcm/send/task',
    'https://fcm.googleapis.com.attacker.invalid/fcm/send/task',
    'https://fcm.googleapis.com@127.0.0.1/fcm/send/task',
    'https://fcm.googleapis.com:443/fcm/send/task',
    'https://fcm.googleapis.com/fcm/send/../task',
    'https://fcm.googleapis.com/fcm/send/%2e%2e',
    'https://fcm.googleapis.com/fcm/send/task?x=y',
    'https://fcm.googleapis.com/fcm/send/task#fragment',
    'https://fcm.googleapis.com/fcm/send/task\n',
  ]) assert.equal(pushEndpoint(endpoint), null)
})

test('private, reserved, mapped and IPv6 addresses are rejected', () => {
  for (const bad of ['0.1.0.1', '10.0.0.1', '100.64.0.1', '127.0.0.2', '169.254.169.254',
    '172.31.0.1', '192.0.0.8', '192.0.2.1', '192.88.99.1', '192.168.0.1', '198.18.0.1',
    '198.51.100.1', '203.0.113.9', '224.0.0.1', '255.255.255.255', '::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicIpv4(bad), false, bad)
  }
  assert.equal(isPublicIpv4(address), true)
})

test('mixed DNS answers fail closed before eligibility recheck or send', async () => {
  const result = await deliver(subscription, async () => assert.fail('unexpected recheck'), () => encrypted,
    async () => [address, '127.0.0.1'], noSend)
  assert.deepEqual(result, { outcome: 'failed' })
})

test('DNS resolver error is safe to retry before network dispatch', async () => {
  const result = await deliver(subscription, eligible, () => encrypted, async () => { throw new Error() }, noSend)
  assert.deepEqual(result, { outcome: 'retry' })
})

test('revoked eligibility and changed endpoint or keys prevent outbound traffic', async () => {
  for (const latest of [null, { ...subscription, endpoint: subscription.endpoint + '-changed' },
    { ...subscription, p256dh: 'changed' }]) {
    let calls = 0
    const result = await deliver(subscription, async () => latest, () => encrypted, lookup, async () => {
      calls++
      return { status: 201 }
    })
    assert.deepEqual(result, { outcome: 'skipped' })
    assert.equal(calls, 0)
  }
})

test('transport pins DNS, verifies the original host and uses a single HTTP request', async () => {
  const steps = []
  let sentBytes
  let remaining = 'HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 201 Created\r\nRetry-After: 60\r\n\r\n'
  const tcp = { close: () => steps.push('tcp-close') }
  const send = pinnedPushSender(async ip => {
    assert.equal(ip, address)
    steps.push('connect')
    return tcp
  }, async (connection, host) => {
    assert.equal(connection, tcp)
    assert.equal(host, 'fcm.googleapis.com')
    steps.push('tls')
    return {
      close: () => steps.push('close'),
      write: async bytes => { sentBytes = bytes; return bytes.length },
      read: async dest => {
        if (!remaining) return null
        const part = Buffer.from(remaining.slice(0, 11))
        remaining = remaining.slice(11)
        dest.set(part)
        return part.length
      },
    }
  })
  const result = await deliver(subscription, async () => { steps.push('recheck'); return subscription },
    () => { steps.push('encrypt'); return encrypted },
    async host => { steps.push('DNS'); assert.equal(host, 'fcm.googleapis.com'); return [address] },
    send)
  assert.deepEqual(steps, ['DNS', 'recheck', 'encrypt', 'connect', 'tls', 'close'])
  const wire = Buffer.from(sentBytes).toString()
  assert.match(wire, /^POST \/fcm\/send\/fictional-token HTTP\/1\.1\r\nHost: fcm\.googleapis\.com\r\n/)
  assert.match(wire, /Content-Length: 1\r\n\r\n/)
  assert.deepEqual(result, { outcome: 'sent' })
})
test('native TLS hostname rejection sends no application bytes', async () => {
  let closed = false
  const send = pinnedPushSender(async () => ({ close: () => { closed = true } }), async (_, host) => {
    assert.equal(host, 'fcm.googleapis.com')
    throw new Error('invalid peer certificate')
  })
  const observations = []
  const result = await deliver(subscription, eligible, () => encrypted, lookup, send, value => observations.push(value))
  assert.deepEqual(result, { outcome: 'failed' })
  assert.deepEqual(observations, ['tls_failed'])
  assert.equal(closed, true)
})

test('redirect is terminal and the request is never followed', async () => {
  let sent = 0
  const result = await deliver(subscription, eligible, () => encrypted, lookup, async () => {
    sent++
    return { status: 307, location: 'http://127.0.0.1/' }
  })
  assert.deepEqual(result, { outcome: 'failed' })
  assert.equal(sent, 1)
})

test('explicit provider outcomes distinguish expiration, retries and permanent errors', () => {
  for (const status of [404, 410]) assert.deepEqual(classifyReply({ status }), { outcome: 'gone' })
  for (const status of [408, 429, 502, 503]) {
    assert.deepEqual(classifyReply({ status, retryAfter: '240' }), { outcome: 'retry', retryAfter: 240 })
  }
  assert.deepEqual(classifyReply({ status: 429, retryAfter: '2701' }), { outcome: 'failed' })
  assert.deepEqual(classifyReply({ status: 403 }), { outcome: 'failed' })
})

test('connection uncertainty fails closed and is not retried', async () => {
  const result = await deliver(subscription, eligible, () => encrypted, lookup, async () => { throw new Error() })
  assert.deepEqual(result, { outcome: 'failed' })
})

test('notification payload exposes only permitted fields and aggregate summary', () => {
  const payload = notificationPayload({ ...subscription, kind: 'summary', summary: { total: 7, responded: 4 } })
  assert.deepEqual(payload, { v: 1, kind: 'summary', title: 'HADIR',
    body: '4 of 7 have recorded attendance today.', destination: 'admin-summary' })
  assert.equal(notificationPayload(subscription).destination, 'attendance')
})
