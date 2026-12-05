-- 0003: profiles (V4 revision; spec V4 section 04).
-- Application roles live in trusted server-managed rows, NOT in
-- client-editable auth metadata (V4 section 08).
-- OD-7: synthetic internal identities UUID@internal.hadir.example,
-- never employee-facing, never exposed through shared projections.
-- Name-only registration; duplicate names are allowed.

create table public.profiles (
  user_id        uuid primary key,
  department_id  uuid not null references public.departments (department_id) on delete restrict,
  name           text not null,
  provider_email text,
  role           text not null default 'employee'
                 check (role in ('admin', 'employee')),
  is_active      boolean not null default true,
  activated_at   timestamptz,
  created_at     timestamptz not null default now(),
  deactivated_at timestamptz,
  constraint profiles_fk_auth_users
    foreign key (user_id) references auth.users (id) on delete restrict
);

-- DESIGN DECISION: ON DELETE RESTRICT (not CASCADE) to auth.users.
-- Deactivation-only lifecycle (V4 section 02): a profile that owns
-- attendance history must never be silently removed. Deleting an auth user
-- with a profile raises an FK violation, forcing explicit maintainer action.

-- name: nonblank, trimmed; duplicates allowed (V4 section 04).
alter table public.profiles
  add constraint profiles_name_nonblank
  check (btrim(name) = name and length(btrim(name)) > 0);

-- provider_email: synthetic internal identity (OD-7). NULL until the auth
-- identity exists; when set, must be the internal-domain format and unique
-- (uniqueness enforced by a partial unique index below so NULLs coexist).
-- NEVER employee-facing; excluded from every shared projection.
alter table public.profiles
  add constraint profiles_provider_email_format
  check (
    provider_email is null
    or (
      provider_email = lower(btrim(provider_email))
      and provider_email like '%@internal.hadir.example'
      and length(provider_email) > length('@internal.hadir.example')
    )
  );

-- Synthetic identities are unique when present (partial unique index:
-- NULLs - unprovisioned profiles - are allowed multiple times).
create unique index profiles_provider_email_uq
  on public.profiles (provider_email)
  where provider_email is not null;

-- activated_at: set exactly once, on first successful activation-code
-- redemption; never reset (V4 section 04). Immutability is enforced by the
-- trusted redemption path (set only, never updated; no client UPDATE
-- policies exist on this table), not by a CHECK constraint - CHECKs cannot
-- express "monotonically set-once" without triggers, which are deferred.

-- deactivated_at set exactly when is_active is false (V4 section 04:
-- "Set on deactivation; clear on reactivation").
alter table public.profiles
  add constraint profiles_deactivation_consistency
  check (
    (is_active = true and deactivated_at is null)
    or (is_active = false and deactivated_at is not null)
  );

-- Composite unique constraint supporting composite FKs from attendance,
-- activation_codes and notification_log (V4 section 03). Preserves
-- department membership integrity; transfers unsupported (V4 section 02).
alter table public.profiles
  add constraint profiles_user_dept_uq
  unique (user_id, department_id);

-- Active membership lookup index (V4 section 07).
create index profiles_dept_active_idx
  on public.profiles (department_id, is_active);

comment on table public.profiles is 'User identity, role and department membership. 1:1 with auth.users; 1:N attendance, activation_codes, push_subscriptions, notification_log.';