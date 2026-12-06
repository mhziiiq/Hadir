import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0'

const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

interface RegistrationInput {
  name: string
  request_id: string
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (req.method !== 'POST') return failure('METHOD_NOT_ALLOWED', 405, { allow: 'POST, OPTIONS' })

  const bearer = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i
    .exec(req.headers.get('authorization') ?? '')
  if (!bearer) return failure('AUTHENTICATION_REQUIRED', 401)

  const body: unknown = await req.json().catch(() => null)
  if (!isRegistrationInput(body)) return failure('VALIDATION_FAILED', 422)

  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: authOptions })
    const token = bearer[1]
    const { data: identity, error: authError } = await userClient.auth.getUser(token)
    if (authError || !identity.user) return failure('AUTHENTICATION_REQUIRED', 401)

    // Pass only claims from this verified JWT to the service RPCs. The
    // application never accepts actor identity or session ID from the body.
    const { data: verified, error: claimsError } = await userClient.auth.getClaims(token)
    if (claimsError || verified?.claims.sub !== identity.user.id) {
      return failure('AUTHENTICATION_REQUIRED', 401)
    }

    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: authOptions })
    const params = {
      p_actor_id: identity.user.id,
      p_session_id: verified.claims.session_id ?? null,
      p_request_id: body.request_id,
      p_name: body.name,
    }
    const { data: reservation, error: reserveError } = await service.rpc('reserve_employee_registration', params)
    if (reserveError) return rpcFailure(reserveError)
    if (reservation?.result) return registrationResponse(reservation.result)
    if (typeof reservation?.email !== 'string' || typeof reservation?.provisioning_id !== 'string') {
      return retryable()
    }

    const { data: existing, error: reconcileError } = await service.rpc('reconcile_employee_registration', params)
    if (reconcileError) return rpcFailure(reconcileError)
    if (existing?.result) return registrationResponse(existing.result)
    if (existing?.identity_ready === false) {
      // Concurrent and retried creates use exactly the same email and marker.
      // Even if the response is lost, finalization can verify the Auth row.
      await service.auth.admin.createUser({
        email: reservation.email,
        email_confirm: true,
        app_metadata: { hadir_provisioning_id: reservation.provisioning_id },
      }).catch(() => null)
    } else if (existing?.identity_ready !== true) {
      return retryable()
    }

    const finalization = await service.rpc('finalize_employee_registration', params).then((response) => response, () => null)
    if (finalization && !finalization.error && finalization.data) return registrationResponse(finalization.data)
    if (finalization?.error?.code === '42501') return rpcFailure(finalization.error)

    const recovered = await service.rpc('reconcile_employee_registration', params)
    if (recovered.error) return rpcFailure(recovered.error)
    return recovered.data?.result ? registrationResponse(recovered.data.result) : retryable()
  } catch {
    // All effects are replayable through the same request ID.
    return retryable()
  }
})

function isRegistrationInput(value: unknown): value is RegistrationInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { name, request_id } = value as Record<string, unknown>
  return Object.keys(value).length === 2
    && typeof name === 'string' && name.trim() === name && name.length > 0
    && [...name].length <= 120 && !/[\p{Cc}\p{Cs}]/u.test(name)
    && typeof request_id === 'string' && request_id.length === 36 && uuid.test(request_id)
}

function rpcFailure(error: { code?: string; message?: string }): Response {
  if (error.code === '42501') return failure('ADMIN_NOT_ELIGIBLE', 403)
  if (error.code === '23505' && error.message === 'REQUEST_CONFLICT') return failure('REQUEST_CONFLICT', 409)
  if (error.code === '22023') return failure('VALIDATION_FAILED', 422)
  return retryable()
}

function retryable(): Response {
  return failure('REGISTRATION_RETRY_REQUIRED', 502)
}

function registrationResponse(result: unknown): Response {
  if (typeof result !== 'object' || result === null) return retryable()
  const { user_id, name, role, is_active, activated } = result as Record<string, unknown>
  if (typeof user_id !== 'string' || !uuid.test(user_id) || typeof name !== 'string'
      || role !== 'employee' || is_active !== true || activated !== false) return retryable()
  return json({ user_id, name, role, is_active, activated }, 201)
}

function failure(error: string, status: number, headers: Record<string, string> = {}): Response {
  return json({ error }, status, headers)
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, ...headers, 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}
