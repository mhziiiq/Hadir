import { timingSafeEqual, createECDH } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'
// @ts-types="npm:@types/web-push@3.6.4"
import webpush from 'npm:web-push@3.6.7'
import { deliver, notificationPayload, type Delivery, type Outcome } from '../_shared/push-transport.mts'
import { pinnedPushSender } from '../_shared/pinned-push.mts'

const send = pinnedPushSender(
  address => Deno.connect({ hostname: address, port: 443 }),
  (tcp, hostname) => Deno.startTls(tcp, { hostname, alpnProtocols: ['http/1.1'] }),
)

const tokenFormat = /^[A-Za-z0-9_-]{43}$/
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

function response(body: unknown, status = 200, publicKey?: string): Response {
  return new Response(JSON.stringify(body), {
    status, headers: {
      'content-type': 'application/json', 'cache-control': 'no-store',
      ...(publicKey ? { 'x-hadir-vapid-public-key': publicKey } : {}),
    },
  })
}

function vapidDetails() {
  const subject = Deno.env.get('HADIR_VAPID_SUBJECT') ?? ''
  const publicKey = Deno.env.get('HADIR_VAPID_PUBLIC_KEY') ?? ''
  const privateKey = Deno.env.get('HADIR_VAPID_PRIVATE_KEY') ?? ''
  if (!/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject)
      || publicKey.length !== 87 || privateKey.length !== 43 || !tokenFormat.test(privateKey)) throw new Error('Invalid VAPID configuration')
  const key = createECDH('prime256v1')
  key.setPrivateKey(Buffer.from(privateKey, 'base64url'))
  if (key.getPublicKey().toString('base64url') !== publicKey) throw new Error('Mismatched VAPID keys')
  return { subject, publicKey, privateKey }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return response({ error: 'METHOD_NOT_ALLOWED' }, 405)

  const wanted = Deno.env.get('HADIR_PUSH_WORKER_KEY') ?? ''
  const supplied = req.headers.get('x-hadir-worker-key') ?? ''
  if (wanted.length !== 43 || !tokenFormat.test(wanted)) return response({ error: 'WORKER_UNAVAILABLE' }, 503)
  if (supplied.length !== 43 || !tokenFormat.test(supplied) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(wanted))) {
    return response({ error: 'WORKER_AUTH_REQUIRED' }, 401)
  }

  try {
    const vapid = vapidDetails()
    const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, clientOptions)
    const claims = await service.rpc('claim_notification_deliveries', { p_limit: 12 })
    if (claims.error || !Array.isArray(claims.data)) return response({ error: 'WORKER_UNAVAILABLE' }, 503)

    const transport: Record<string, number> = {}
    async function run(job: { notification_id: string; claim_id: string }): Promise<boolean> {
      const identity = { p_notification_id: job.notification_id, p_claim_id: job.claim_id }
      async function details(): Promise<Delivery | null> {
        const result = await service.rpc('prepare_notification_delivery', identity)
        if (result.error) throw new Error('Delivery eligibility unavailable')
        return result.data as Delivery | null
      }

      let outcome: Outcome
      try {
        const first = await details()
        outcome = first ? await deliver(first, details, latest => {
          return webpush.generateRequestDetails({
            endpoint: latest.endpoint, keys: { p256dh: latest.p256dh, auth: latest.auth },
          }, JSON.stringify(notificationPayload(latest)), {
            vapidDetails: vapid, TTL: 300, contentEncoding: 'aes128gcm',
            topic: job.notification_id.replaceAll('-', ''),
          })
        }, undefined, send, event => {
          transport[event] = (transport[event] ?? 0) + 1
        }) : { outcome: 'skipped' }
      } catch {
        // A failed eligibility read occurs before any outbound request.
        outcome = { outcome: 'retry' }
      }

      const finish = await service.rpc('finish_notification_delivery', {
        ...identity, p_outcome: outcome.outcome, p_retry_after_seconds: outcome.retryAfter ?? 0,
      })
      return !finish.error && finish.data === true
    }

    let finalized = 0
    for (let offset = 0; offset < claims.data.length; offset += 4) {
      const group = await Promise.allSettled(claims.data.slice(offset, offset + 4).map(run))
      finalized += group.filter(item => item.status === 'fulfilled' && item.value).length
    }
    return response({ claimed: claims.data.length, finalized, ...(claims.data.length ? { transport } : {}) }, finalized === claims.data.length ? 200 : 503, vapid.publicKey)
  } catch {
    return response({ error: 'WORKER_UNAVAILABLE' }, 503)
  }
})
