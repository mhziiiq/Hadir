-- 0004: settings (V4 revision; spec V4 section 06). One row per department.
-- Schedules are local MYT wall-clock times; V4 defaults 08:00 / 09:30 / 10:00.

create table public.settings (
  department_id    uuid primary key
                   references public.departments (department_id) on delete restrict,
  working_days     smallint[] not null default '{1,2,3,4,5}',
  reminder_time    time not null default '08:00',
  followup_time    time not null default '09:30',
  summary_time     time not null default '10:00',
  reminders_enabled boolean not null default true,
  updated_by       uuid not null,
  updated_at       timestamptz not null default now()
);

-- OD-2 (admin-profile-first bootstrap): the initial settings row is inserted
-- AFTER the first admin profile exists, so updated_by always references a
-- real profile. Bootstrap order: departments -> first admin profile ->
-- settings -> activate department. Departments remain inactive until
-- provisioning and settings creation succeed (V4 section 02).
-- The trusted provisioning RPC/Edge Function must enforce this order.

-- working_days: distinct ISO weekdays 1-7, one-dimensional, no NULLs,
-- nonempty (V4 sections 06/07). Validation lives in the IMMUTABLE
-- hadir_internal helper (CHECK constraints cannot contain subqueries).
alter table public.settings
  add constraint settings_working_days_valid
  check (hadir_internal.working_days_valid(working_days));

-- Schedule ordering: reminder < followup < summary (V4 section 06).
alter table public.settings
  add constraint settings_schedule_order
  check (reminder_time < followup_time and followup_time < summary_time);

-- updated_by: same-department actor integrity (V4 section 06). Composite FK
-- (updated_by, department_id) -> profiles(user_id, department_id) ensures the
-- actor is a member of the department the settings belong to.
alter table public.settings
  add constraint settings_fk_updated_by
    foreign key (updated_by, department_id)
    references public.profiles (user_id, department_id)
    on delete restrict;

comment on table public.settings is 'Department schedules for Web Push reminders. 1:1 with departments. MYT wall-clock times. Bootstrap: admin profile first (OD-2).';