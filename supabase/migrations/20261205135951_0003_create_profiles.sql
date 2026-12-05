-- 0003: profiles (spec section 05).
-- Application roles live here in trusted server-managed rows, NOT in
-- client-editable auth metadata (spec section 08).

create table public.profiles (
  user_id        uuid primary key,
  department_id  uuid not null references public.departments (department_id) on delete restrict,
  name           text not null,
  email          text not null unique,
  role           text not null default 'employee'
                 check (role in ('admin', 'employee')),
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  deactivated_at timestamptz,
  constraint profiles_fk_auth_users
    foreign key (user_id) references auth.users (id) on delete restrict
);

-- DESIGN DECISION: ON DELETE RESTRICT (not CASCADE) to auth.users.
-- Hadir has a deactivation-only lifecycle (spec section 02: "Deactivate rather
-- than delete users"). A profile that owns attendance history must never be
-- silently removed when an auth identity is deleted. Deleting an auth user
-- that still has a profile raises an FK violation instead, forcing the
-- maintainer to deal with membership explicitly. The DB therefore enforces
-- the spec's deactivation-only policy structurally.

-- name: nonblank, trimmed (spec section 05).
alter table public.profiles
  add constraint profiles_name_nonblank
  check (btrim(name) = name and length(btrim(name)) > 0);

-- email: lowercase trimmed (spec section 05).
alter table public.profiles
  add constraint profiles_email_format
  check (email = lower(btrim(email)) and length(btrim(email)) > 0);

-- deactivated_at set exactly when is_active is false (spec section 05:
-- "Set on deactivation; clear on reactivation").
alter table public.profiles
  add constraint profiles_deactivation_consistency
  check (
    (is_active = true and deactivated_at is null)
    or (is_active = false and deactivated_at is not null)
  );

-- Composite unique constraint supporting composite FKs from attendance and
-- notification_log (spec section 04). Keeps every record tied to membership at
-- the department (transfers unsupported in MVP).
alter table public.profiles
  add constraint profiles_user_dept_uq
  unique (user_id, department_id);

comment on table public.profiles is 'User identity, role and department membership. 1:1 with auth.users; 1:N attendance, notification_log.';