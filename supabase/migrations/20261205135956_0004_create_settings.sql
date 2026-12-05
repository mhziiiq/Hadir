-- 0004: settings (spec section 06). One row per department (1:1).
-- Schedules are local MYT wall-clock times; defaults are the illustrative
-- values from spec section 06.

create table public.settings (
  department_id    uuid primary key
                   references public.departments (department_id) on delete restrict,
  working_days     smallint[] not null default '{1,2,3,4,5}',
  reminder_time    time not null default '08:00',
  followup_time    time not null default '09:00',
  summary_time     time not null default '10:00',
  reminders_enabled boolean not null default true,
  updated_at       timestamptz not null default now()
);

-- working_days: distinct ISO weekdays 1-7, one-dimensional, no NULLs, nonempty
-- (spec section 07). Validation lives in the IMMUTABLE helper
-- hadir_working_days_valid because PostgreSQL forbids subqueries inside CHECK
-- constraints; the helper is the single source of truth used by CHECK and,
-- later, the update_settings RPC.
alter table public.settings
  add constraint settings_working_days_valid
  check (public.hadir_working_days_valid(working_days));

-- Schedule ordering: reminder < followup < summary (spec section 07).
-- NOTE: 09:00 follow-up per Requirements v3 (frontend mock used 09:30 —
-- documented in docs/API_CONTRACT.md; spec is provisional source of truth).
alter table public.settings
  add constraint settings_schedule_order
  check (reminder_time < followup_time and followup_time < summary_time);

comment on table public.settings is 'Department schedules for automated reminders. 1:1 with departments. MYT wall-clock times.';