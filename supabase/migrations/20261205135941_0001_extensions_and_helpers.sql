-- 0001: Shared SQL helper functions.
-- Source: Hadir_System_Requirements_v3.pdf sections 04-07.

-- pgcrypto is intentionally NOT installed: gen_random_uuid() has been a core
-- PostgreSQL function since version 13, and hosted Supabase projects run
-- PostgreSQL 15 or newer. NOTE: the local supabase/config.jsonc
-- db.major_version value does NOT prove the hosted project's actual version -
-- verify on the hosted database with `show server_version;` before relying on
-- version-specific behaviour. Installing pgcrypto would require superuser
-- privileges for no benefit.

-- MYT date derivation (spec sections 03, 08): attendance dates are server-derived
-- Asia/Kuala_Lumpur wall dates, never client-supplied. STABLE, not IMMUTABLE,
-- because the result depends on now().
create or replace function public.hadir_my_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date;
$$;

-- Mix validation helper (spec section 07). IMMUTABLE so CHECK constraints can
-- use it (no subqueries appear inside the CHECK itself). Rules:
--   - one-dimensional array (array_ndims = 1), no NULL elements
--   - elements restricted to WIO, WOO, WFH, AL, EL, HL (MC is never a mix element)
--   - 2-6 distinct elements
--   - at least one work arrangement (WIO/WOO/WFH)
-- Returns false (never NULL) for NULL or invalid input, so CHECK constraints
-- cannot be bypassed via NULL results.
create or replace function public.hadir_mix_valid(mix_status text[])
returns boolean
language sql
immutable
as $$
  select coalesce(
    mix_status is not null
    and array_ndims(mix_status) = 1
    and cardinality(mix_status) between 2 and 6
    and (select count(distinct e) from unnest(mix_status) e) = cardinality(mix_status)
    and not exists (
      select 1 from unnest(mix_status) e
      where e is null or e not in ('WIO', 'WOO', 'WFH', 'AL', 'EL', 'HL')
    )
    and exists (
      select 1 from unnest(mix_status) e
      where e in ('WIO', 'WOO', 'WFH')
    ),
    false);
$$;

-- Working-days validation helper (spec section 07). IMMUTABLE (usable in
-- CHECK). Rules: one-dimensional, no NULLs, 1-7 distinct ISO weekdays 1-7,
-- nonempty. Returns false (never NULL) for NULL or invalid input.
create or replace function public.hadir_working_days_valid(days smallint[])
returns boolean
language sql
immutable
as $$
  select coalesce(
    days is not null
    and array_ndims(days) = 1
    and cardinality(days) between 1 and 7
    and (select count(distinct d) from unnest(days) d) = cardinality(days)
    and not exists (
      select 1 from unnest(days) d
      where d is null or d < 1 or d > 7
    ),
    false);
$$;

-- Restrict function EXECUTE grants (spec section 08). Revoke from PUBLIC
-- (PostgreSQL grants PUBLIC execute on functions by default) and from the
-- client roles. These helpers are internal validation building blocks used by
-- CHECK constraints and future SECURITY DEFINER RPCs; clients never need to
-- call them directly.
revoke all on function public.hadir_my_today() from public;
revoke all on function public.hadir_my_today() from anon, authenticated;
revoke all on function public.hadir_mix_valid(mix_status text[]) from public;
revoke all on function public.hadir_mix_valid(mix_status text[]) from anon, authenticated;
revoke all on function public.hadir_working_days_valid(days smallint[]) from public;
revoke all on function public.hadir_working_days_valid(days smallint[]) from anon, authenticated;