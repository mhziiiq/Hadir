-- 0012: RLS lockdown extension (V4; spec V4 section 08).
-- Extends 0007's lockdown to the two new tables. All seven application
-- tables now have RLS enabled and deny-by-default for client roles until
-- trusted access paths are implemented (Phase 1F/4).
--
-- Execution order: this migration runs AFTER 0008 (which grants SELECT on
-- the four client-readable tables: departments, profiles, attendance,
-- settings, scoped by its policies). Those grants are existing controls and
-- are intentionally NOT revoked here. This migration touches ONLY the new
-- sensitive tables, which must have zero client access of any kind.

-- RLS enablement (completes the seven-table set):
--   0007: departments, profiles, settings, attendance, notification_log
--   here: activation_codes, push_subscriptions
alter table public.activation_codes   enable row level security;
alter table public.push_subscriptions enable row level security;

-- No FORCE ROW LEVEL SECURITY (same rationale as 0007): the table owner
-- (postgres; maintainer bootstrap and migrations) retains owner-level
-- access. The service role bypasses RLS by design (Edge Functions, cron).
-- Client roles are locked out by the revokes below plus RLS deny-by-default
-- (no policies exist on these two tables at all - by design: activation
-- codes and push subscriptions are accessed exclusively through trusted
-- server components).

-- Explicit PUBLIC + client-role revocations on the new tables (mirroring
-- 0007's pattern; PostgreSQL grants PUBLIC no table privileges by default,
-- but Supabase's default privileges DO re-grant anon/authenticated access
-- to newly created public tables - the explicit revoke closes that path and
-- makes the deny state durable and self-documenting).
revoke all on public.activation_codes   from public;
revoke all on public.push_subscriptions from public;
revoke all on public.activation_codes   from anon, authenticated;
revoke all on public.push_subscriptions from anon, authenticated;

-- Sequence integrity summary (all seven tables):
--   RLS enabled:        departments, profiles, settings, attendance,
--                       notification_log (0007) + activation_codes,
--                       push_subscriptions (here)
--   Client SELECT:      departments, profiles, attendance, settings only
--                       (0008 grants; policy-scoped)
--   Zero client access: notification_log, activation_codes,
--                       push_subscriptions
--   Mutations:          no client INSERT/UPDATE/DELETE anywhere; all writes
--                       flow through trusted SECURITY DEFINER RPCs / Edge
--                       Functions (Phase 1F/4)