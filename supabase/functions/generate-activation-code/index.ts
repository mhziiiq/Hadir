import {
  authClient, digest, generateCode, isUuid, json, postOnly, readField, serviceClient,
} from '../_shared/activation.ts'

Deno.serve(async (req: Request) => {
  const methodResponse = postOnly(req)
  if (methodResponse) return methodResponse
  const bearer = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i
    .exec(req.headers.get('authorization') ?? '')
  if (!bearer) return json({ error: 'AUTHENTICATION_REQUIRED' }, 401)

  const targetId = await readField(req, 'user_id')
  if (!isUuid(targetId)) return json({ error: 'VALIDATION_FAILED' }, 422)

  try {
    const auth = authClient()
    const token = bearer[1]
    const { data: identity, error: authError } = await auth.auth.getUser(token)
    if (authError || !identity.user) return json({ error: 'AUTHENTICATION_REQUIRED' }, 401)
    const { data: verified, error: claimsError } = await auth.auth.getClaims(token)
    if (claimsError || verified?.claims.sub !== identity.user.id) {
      return json({ error: 'AUTHENTICATION_REQUIRED' }, 401)
    }

    const service = serviceClient()
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = generateCode()
      const { data: expiry, error } = await service.rpc('issue_activation_code', {
        p_actor_id: identity.user.id,
        p_session_id: verified.claims.session_id ?? null,
        p_target_user_id: targetId,
        p_code_hash: await digest(code),
      })
      if (!error && typeof expiry === 'string') return json({ code, expires_at: expiry }, 201)
      if (error?.code === '42501') return json({ error: 'NOT_ALLOWED' }, 403)
      if (error?.code !== '23505' || error.message !== 'ACTIVATION_DIGEST_COLLISION') break
    }
  } catch {
    // An unknown commit outcome requires explicit reissuance by the admin.
  }
  return json({ error: 'ACTIVATION_ISSUE_UNAVAILABLE' }, 503)
})
