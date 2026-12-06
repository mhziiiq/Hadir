import { isPublicIpv4, pushEndpoint, type PushReply, type PushRequest } from './push-transport.mts'

type Tcp = { close(): void }
type Tls = Tcp & {
  read(buffer: Uint8Array): Promise<number | null>
  write(buffer: Uint8Array): Promise<number>
}
type Dial<T extends Tcp> = (ip: string) => Promise<T>
type Upgrade<T extends Tcp> = (conn: T, hostname: string) => Promise<Tls>

const forwardedHeaders = new Set(['authorization', 'content-encoding', 'content-type', 'topic', 'ttl', 'urgency'])

function requestBytes(url: URL, push: PushRequest): Uint8Array {
  const headers = [`POST ${url.pathname} HTTP/1.1`, `Host: ${url.hostname}`, 'Connection: close']
  for (const [name, raw] of Object.entries(push.headers)) {
    const value = String(raw)
    if (!forwardedHeaders.has(name.toLowerCase())) continue
    if (/[^\x20-\x7e]/.test(value)) throw new Error('Invalid transport header')
    headers.push(`${name}: ${value}`)
  }
  const payload = push.body ?? new Uint8Array()
  headers.push(`Content-Length: ${payload.length}`)
  const prefix = new TextEncoder().encode(headers.join('\r\n') + '\r\n\r\n')
  const bytes = new Uint8Array(prefix.length + payload.length)
  bytes.set(prefix)
  bytes.set(payload, prefix.length)
  return bytes
}

async function readReply(conn: Tls): Promise<PushReply> {
  const decoder = new TextDecoder()
  const chunk = new Uint8Array(1024)
  let header = ''
  let read = 0
  while (read < 8192) {
    const length = await conn.read(chunk)
    if (length === null || length === 0) break
    read += length
    header += decoder.decode(chunk.subarray(0, length), { stream: true })
    let end = header.indexOf('\r\n\r\n')
    while (end >= 0) {
      const [line, ...fields] = header.slice(0, end).split('\r\n')
      const status = Number(/^HTTP\/1\.[01] ([1-5]\d\d)(?: |$)/.exec(line)?.[1])
      if (!status || status === 101) throw new Error('Invalid push provider response')
      if (status >= 200) {
        const retry = fields.find(field => /^retry-after:/i.test(field))
        return { status, retryAfter: retry?.slice('retry-after:'.length).trim() }
      }
      header = header.slice(end + 4)
      end = header.indexOf('\r\n\r\n')
    }
  }
  throw new Error('Missing or oversized push response headers')
}

export function pinnedPushSender<T extends Tcp>(connect: Dial<T>, startTls: Upgrade<T>) {
  return async (url: URL, address: string, push: PushRequest): Promise<PushReply> => {
    if (!isPublicIpv4(address) || !pushEndpoint(url.href)) throw new Error('Unsafe push destination')
    const bytes = requestBytes(url, push)
    let socket: Tcp | undefined
    let expired = false
    let timer: ReturnType<typeof setTimeout> | undefined

    function close() {
      // startTls consumes its TCP connection. During a timeout it may already
      // be closed, or finish later and be closed by the check below.
      try { socket?.close() } catch { /* already closed */ }
      socket = undefined
    }

    async function send(): Promise<PushReply> {
      const tcp = await connect(address)
      socket = tcp
      if (expired) { close(); throw new Error('Push connection timeout') }

      // Keep the actual destination pinned to the validated A record.
      // TLS uses the original provider hostname for SNI and certificate checks.
      const tls = await startTls(tcp, url.hostname)
      socket = tls
      if (expired) { close(); throw new Error('Push connection timeout') }

      let offset = 0
      while (offset < bytes.length) {
        const written = await tls.write(bytes.subarray(offset))
        if (written <= 0) throw new Error('Push connection closed during write')
        offset += written
      }
      return readReply(tls)
    }

    try {
      return await Promise.race([
        send(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            expired = true
            close()
            reject(new Error('Push connection timeout'))
          }, 8000)
        }),
      ])
    } finally {
      clearTimeout(timer)
      close()
    }
  }
}
