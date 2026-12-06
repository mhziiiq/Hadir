-- 0007: RLS enablement and default lockdown (spec section 08).
-- Enable RLS on every application table and revoke default access from the
-- anon and authenticated roles until explicit policies are added later.
-- RLS must never be disabled (spec: "Do not disable RLS").

alter table public.departments      enable row level security;
alter table public.profiles         enable row level security;
alter table public.settings         enable row level security;
alter table public.attendance       enable row level security;
alter table public.notification_log enable row level security;

-- No FORCE ROW LEVEL SECURITY: the table owner (postgres, used for maintainer
-- bootstrap via the hosted SQL editor - Docker is unavailable on this machine)
-- must retain owner-level access to seed departments and admin profiles.
-- Client roles (anon/authenticated) are fully locked out by the revokes below
-- plus RLS deny-by-default. The service role bypasses RLS by design and is
-- never used client-side.

-- Lock down API access: no policies exist yet, and RLS deny-by-default already
-- blocks anon/authenticated. Revoke grants EXPLICITLY and per-table (spec
-- section 08: "Revoke direct client mutations") - schema-wide "revoke all on
-- all tables" would also strip future privileges granted to these roles for
-- unrelated public objects, so every HADIR table is named instead.

-- Explicitly revoke unintended PUBLIC privileges on all five HADIR tables.
-- PostgreSQL does not grant PUBLIC table privileges by default, but future
-- default-privilege changes or dashboard operations could; the explicit
-- revoke makes the deny state durable and self-documenting.
revoke all on public.departments      from public;
revoke all on public.profiles         from public;
revoke all on public.settings         from public;
revoke all on public.attendance       from public;
revoke all on public.notification_log from public;

revoke all on public.departments      from anon, authenticated;
revoke all on public.profiles         from anon, authenticated;
revoke all on public.settings         from anon, authenticated;
revoke all on public.attendance       from anon, authenticated;
revoke all on public.notification_log from anon, authenticated;

-- PostgreSQL grants PUBLIC EXECUTE on functions by default. All three helpers
-- are already revoked from PUBLIC and the client roles in migration 0001;
-- this is repeated per-table for tables only. Sequences: no user-owned
-- sequences exist in the HADIR schema (all PKs are UUID defaults).

-- Note: these revokes remove default table-level privileges for the five
-- HADIR application tables. A later migration will re-grant SELECT where the
-- policy matrix requires it, together with the specific policies.