-- 0001: Private schema, shared SQL helper functions (V4 revision).
-- Source: Hadir_Database_Backend_Requirements_V4.pdf sections 03-08.
-- OD-12: internal helpers live in hadir_internal, NOT exposed through the
-- Data API (PostgREST only exposes schemas listed in api.schemas; only
-- public is listed, so hadir_internal objects are invisible to clients).

create schema if not exists hadir_internal;

-- gen_random_uuid() is core PostgreSQL (13+). No pgcrypto install (superuser
-- not required; verify hosted version with `show server_version;`).
-- NOTE: supabase/config.jsonc db.major_version does not prove the hosted
-- project's actual version.

-- MYT date derivation (V4 sections 02, 08): attendance dates are
-- server-derived Asia/Kuala_Lumpur wall dates, never client-supplied.
-- STABLE because the result depends on now().
create or replace function hadir_internal.my_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'Asia/Kuala_Lumpur')::date;
$$;

-- Mix validation helper (V4 section 02/07). IMMUTABLE (CHECK-usable).
-- Rules: one-dimensional, no NULLs, elements from WIO/WOO/WFH/AL/EL/HL
-- (MC is never a mix element), 2-6 distinct, at least one work option.
-- Returns false (never NULL) for NULL or invalid input.
create or replace function hadir_internal.mix_valid(mix_status text[])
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

-- Working-days validation helper (V4 section 06/07). IMMUTABLE.
-- One-dimensional, no NULLs, 1-7 distinct ISO weekdays 1-7, nonempty.
-- Returns false (never NULL) for NULL or invalid input.
create or replace function hadir_internal.working_days_valid(days smallint[])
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

-- EXECUTE grants (V4 section 08): none for PUBLIC or client roles. These
-- helpers are internal validation building blocks for CHECK constraints and
-- future SECURITY DEFINER RPCs. The service role (bypasses grants checks on
-- its own objects) and object owners are the only users.
revoke all on function hadir_internal.my_today() from public;
revoke all on function hadir_internal.my_today() from anon, authenticated;
revoke all on function hadir_internal.mix_valid(mix_status text[]) from public;
revoke all on function hadir_internal.mix_valid(mix_status text[]) from anon, authenticated;
revoke all on function hadir_internal.working_days_valid(days smallint[]) from public;
revoke all on function hadir_internal.working_days_valid(days smallint[]) from anon, authenticated;

-- USAGE on the private schema: revoked from client roles (defence in depth;
-- default is no grant, made explicit).
revoke usage on schema hadir_internal from public, anon, authenticated;