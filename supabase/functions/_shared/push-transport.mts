import { resolve4 } from 'node:dns/promises'
import { isIPv4 } from 'node:net'

type Kind = 'reminder' | 'followup' | 'summary'
export type Delivery = {
  kind: Kind
  endpoint: string
  p256dh: string
  auth: string
  summary: { total: number; responded: number } | null
}
export type PushRequest = { headers: Record<string, string | number>; body: Uint8Array | null }
export type Outcome = { outcome: 'sent' | 'retry' | 'gone' | 'failed' | 'skipped'; retryAfter?: number }
export type PushReply = { status: number; retryAfter?: string }
type Sender = (url: URL, address: string, push: PushRequest) => Promise<PushReply>
type Observation = 'blocked_endpoint' | 'dns_failed' | 'blocked_dns' | 'eligibility_changed'
  | 'encryption_failed' | 'connection_failed' | 'tls_failed' | 'connection_unsupported'
  | 'connection_permission' | 'connection_timeout' | `http_${number}`

const providerEndpoint = /^https:\/\/(fcm\.googleapis\.com\/fcm\/send|updates\.push\.services\.mozilla\.com\/wpush\/v2|web\.push\.apple\.com|[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.notify\.windows\.com)\/[A-Za-z0-9_~:-]+(?:\/[A-Za-z0-9_~:-]+)*$/

export function pushEndpoint(endpoint: string): URL | null {
  if (endpoint.length > 2048 || /[^a-zA-Z0-9:/_.~-]/.test(endpoint) || !providerEndpoint.test(endpoint)) return null
  const url = new URL(endpoint)
  return url.href === endpoint && !url.port && !url.username && !url.password && !url.search && !url.hash
    ? url : null
}

export function isPublicIpv4(address: string): boolean {
  if (!isIPv4(address)) return false
  const [a, b, c] = address.split('.').map(Number)
  return !(a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && ((b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99) || b === 168))
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    || (a === 203 && b === 0 && c === 113))
}

async function resolveProvider(host: string): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      resolve4(host),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('DNS timeout')), 4000) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export function notificationPayload(details: Delivery) {
  const content = {
    reminder: { body: 'Record your attendance for today.', destination: 'attendance' },
    followup: { body: 'Your attendance for today is still pending.', destination: 'attendance' },
    summary: { body: 'Open HADIR to view today’s attendance summary.', destination: 'admin-summary' },
  }[details.kind]
  if (details.kind === 'summary' && details.summary
      && Number.isSafeInteger(details.summary.responded) && Number.isSafeInteger(details.summary.total)) {
    content.body = `${details.summary.responded} of ${details.summary.total} have recorded attendance today.`
  }
  return { v: 1, kind: details.kind, title: 'HADIR', ...content }
}

export function classifyReply(reply: PushReply, now = Date.now()): Outcome {
  if (reply.status >= 200 && reply.status < 300) return { outcome: 'sent' }
  if (reply.status === 404 || reply.status === 410) return { outcome: 'gone' }
  if (reply.status === 408 || reply.status === 429 || reply.status >= 500 && reply.status <= 599) {
    const delay = reply.retryAfter && (/^[0-9]+$/.test(reply.retryAfter)
      ? Number(reply.retryAfter) : Math.ceil((Date.parse(reply.retryAfter) - now) / 1000))
    if (typeof delay === 'number' && delay > 2700) return { outcome: 'failed' }
    return { outcome: 'retry', retryAfter: typeof delay === 'number' && Number.isFinite(delay) ? Math.max(0, delay) : 0 }
  }
  return { outcome: 'failed' }
}

export async function deliver(
  details: Delivery,
  recheck: () => Promise<Delivery | null>,
  encrypt: (latest: Delivery) => PushRequest,
  lookup = resolveProvider,
  send: Sender,
  observe: (event: Observation) => void = () => {},
): Promise<Outcome> {
  const url = pushEndpoint(details.endpoint)
  if (!url) {
    observe('blocked_endpoint')
    return { outcome: 'failed' }
  }
  let addresses: string[]
  try {
    addresses = await lookup(url.hostname)
  } catch {
    observe('dns_failed')
    return { outcome: 'retry' }
  }
  if (!addresses.length || !addresses.every(isPublicIpv4)) {
    observe('blocked_dns')
    return { outcome: 'failed' }
  }

  const latest = await recheck()
  if (!latest || latest.kind !== details.kind || latest.endpoint !== details.endpoint
      || latest.p256dh !== details.p256dh || latest.auth !== details.auth) {
    observe('eligibility_changed')
    return { outcome: 'skipped' }
  }
  let push: PushRequest
  try {
    push = encrypt(latest)
  } catch {
    observe('encryption_failed')
    return { outcome: 'failed' }
  }
  try {
    const reply = await send(url, addresses[0], push)
    observe(`http_${reply.status}`)
    return classifyReply(reply)
  } catch (error) {
    const failure = error as { code?: string; name?: string; message?: string } | null
    const description = [failure?.code, failure?.name, failure?.message].join(' ')
    if (/certificate|server name|ERR_TLS_|CERT_|UNABLE_TO_VERIFY|DEPTH_ZERO/i.test(description)) observe('tls_failed')
    else if (/not implemented|not supported|unimplemented|ERR_INVALID_ARG/i.test(description)) observe('connection_unsupported')
    else if (/permission denied|not permitted|permissiondenied|EACCES/i.test(description)) observe('connection_permission')
    else if (/timed out|timeout|ETIMEDOUT|AbortError/i.test(description)) observe('connection_timeout')
    else observe('connection_failed')
    // Once a connection attempt has started, delivery can be ambiguous.
    return { outcome: 'failed' }
  }
}
