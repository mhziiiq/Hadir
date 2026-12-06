import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function authClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, clientOptions)
}

export function serviceClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, clientOptions)
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && uuid.test(value)
}

export function generateCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => alphabet[byte & 31]).join('')
}

export function normalizeCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 24 || /[^a-zA-Z0-9 -]/.test(value)) return null
  const code = value.toUpperCase().replace(/[ -]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return code.length === 8 && [...code].every(char => alphabet.includes(char)) ? code : null
}

export async function digest(code: string): Promise<string> {
  const keyBytes = Uint8Array.from(atob(Deno.env.get('HADIR_ACTIVATION_HMAC_KEY') ?? ''), char => char.charCodeAt(0))
  if (keyBytes.length !== 32) throw new Error('Activation HMAC configuration invalid')
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(code))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

export function postOnly(req: Request): Response | undefined {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED' }, 405)
}

export async function readField(req: Request, field: string): Promise<unknown> {
  const body: unknown = await req.json().catch(() => null)
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return undefined
  if (Object.keys(body).length !== 1 || !Object.hasOwn(body, field)) return undefined
  return (body as Record<string, unknown>)[field]
}
