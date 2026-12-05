-- 0002: departments registry (spec section 04).
-- Maintainer-managed; no frontend department creation (spec section 01).

create table public.departments (
  department_id uuid primary key default gen_random_uuid(),
  name           text not null,
  code           text not null unique,
  is_active      boolean not null default false,
  created_at    timestamptz not null default now()
);

-- code: normalised uppercase, nonblank (spec section 04).
alter table public.departments
  add constraint departments_code_format
  check (btrim(code) = code and length(btrim(code)) > 0 and upper(code) = code);

-- name: nonblank (spec section 04).
alter table public.departments
  add constraint departments_name_nonblank
  check (btrim(name) = name and length(btrim(name)) > 0);

comment on table public.departments is 'Department registry. One organisation, eight initial subdepartments (Hadir_System_Requirements_v3 section 01/04).';