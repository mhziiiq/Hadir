-- 0010: push_subscriptions (V4; spec V4 section 06).
-- Web Push subscriptions, one user may own multiple devices.

create table public.push_subscriptions (
  subscription_id uuid primary key default gen_random_uuid(),
  user_id         uuid not null,
  endpoint        text not null,
  p256dh          text not null,
  auth            text not null,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint push_subscriptions_fk_profile
    foreign key (user_id)
    references public.profiles (user_id)
    on delete restrict
);

-- Endpoints are globally unique: one browser push endpoint maps to exactly
-- one subscription row. Ownership reassignment is NEVER a client-side
-- operation: when a different account registers an endpoint that already
-- exists, the trusted subscribe function deactivates the existing row and
-- creates a new one for the new owner. Historical notification_log rows
-- keep pointing at the OLD (deactivated) subscription - delivery ownership
-- is never silently reassigned (V4 section 06).
create unique index push_subscriptions_endpoint_uq
  on public.push_subscriptions (endpoint);

-- Composite unique (subscription_id, user_id): FK target for
-- notification_log's recipient/subscription consistency (0011).
create unique index push_subscriptions_sub_owner_uq
  on public.push_subscriptions (subscription_id, user_id);

-- Active subscription lookup (V4 section 07: (user_id, is_active)).
create index push_subscriptions_user_active_idx
  on public.push_subscriptions (user_id, is_active);

comment on table public.push_subscriptions is 'Web Push subscriptions (multi-device). Endpoint and keys are sensitive; access via trusted API only.';

-- SECURITY REQUIREMENTS (documented for Phase 4 implementation):
--  * p256dh and auth are client-generated keying material but MUST never be
--    exposed through shared client queries: no client RLS policies and no
--    table grants (0012); subscribe/unsubscribe run through the trusted
--    Edge Function which enforces "own account only".
--  * Cross-user access/mutation: structurally impossible via the API (no
--    policies/grants); the trusted function verifies auth.uid() = user_id.
--  * Endpoint validation (Phase 4, trusted function): endpoints must be
--    well-formed HTTPS URLs with an allow-listed push-service host
--    pattern; SSRF prevention - the server fetches ONLY the declared
--    endpoint URL via the Web Push library, never client-supplied URLs for
--    arbitrary fetches; no redirects followed; response body not parsed
--    into application state.
--  * Deactivation (logout, employee removal, invalid endpoint / HTTP 410)
--    sets is_active = false; historical notification_log references remain
--    valid (subscription_id FK) and unchanged.