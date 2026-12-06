import {
  authClient, digest, isUuid, json, normalizeCode, postOnly, readField, serviceClient,
} from '../_shared/activation.ts'

const invalid = () => json({ error: 'INVALID_OR_EXPIRED_CODE' }, 401)
const unavailable = () => json({ error: 'ACTIVATION_UNAVAILABLE' }, 503)

Deno.serve(async (req: Request) => {
  const methodResponse = postOnly(req)
  if (methodResponse) return methodResponse
  const code = normalizeCode(await readField(req, 'code'))
  if (code === null) return invalid()

  try {
    const service = serviceClient()
    const { data: claim, error: claimError } = await service.rpc('claim_activation_code', {
      p_code_hash: await digest(code),
    })
    if (claimError || !claim) return unavailable()
    if (claim.status === 'rate_limited') return json({ error: 'TRY_AGAIN_LATER' }, 429)
    if (claim.status !== 'claimed') return invalid()
    if (!isUuid(claim.activation_id) || !isUuid(claim.claim_id) || !isUuid(claim.user_id)
        || typeof claim.email !== 'string') return unavailable()

    const link = await service.auth.admin.generateLink({ type: 'magiclink', email: claim.email })
    if (link.error || link.data.user?.id !== claim.user_id || !link.data.properties?.hashed_token) {
      return unavailable()
    }

    // Keep verification in a separate unprivileged client. The native session
    // stays server-side until finalization confirms the claim and cutoff.
    const client = authClient()
    const { data, error } = await client.auth.verifyOtp({
      type: 'magiclink',
      token_hash: link.data.properties.hashed_token,
    })
    if (error || data.user?.id !== claim.user_id || !data.session) return unavailable()
    const { data: verified, error: claimsError } = await client.auth.getClaims(data.session.access_token)
    const sessionId = verified?.claims.session_id
    if (claimsError || verified?.claims.sub !== claim.user_id || !isUuid(sessionId)) return unavailable()

    const finalized = await service.rpc('finalize_activation_code', {
      p_activation_id: claim.activation_id,
      p_claim_id: claim.claim_id,
      p_session_id: sessionId,
    })
    if (finalized.error) return unavailable()
    if (finalized.data !== true) return invalid()
    return json({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_in: data.session.expires_in,
      token_type: data.session.token_type,
    })
  } catch {
    // Do not release the claim or return a session after an uncertain write.
    return unavailable()
  }
})
