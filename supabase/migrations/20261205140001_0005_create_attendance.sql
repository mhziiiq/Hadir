-- 0005: attendance (spec section 05).
-- One record per user per MYT calendar date. Pending is never stored; it is
-- derived from absence of a record.

create table public.attendance (
  attendance_id uuid primary key default gen_random_uuid(),
  user_id       uuid not null,
  department_id uuid not null,
  date          date not null,
  status        text not null,
  mix_status    text[] not null default '{}',
  leave_type    text,
  submitted_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid not null,
  constraint attendance_fk_profile
    foreign key (user_id, department_id)
    references public.profiles (user_id, department_id)
    on delete restrict,
  -- The correcting/authoring actor must belong to the SAME department as the
  -- record itself. A single-column FK to profiles(user_id) would allow an
  -- admin from another department to be recorded as updated_by. The composite
  -- FK closes that cross-department actor hole structurally (spec sections
  -- 02, 08: admin scope is own department only).
  constraint attendance_fk_updated_by
    foreign key (updated_by, department_id)
    references public.profiles (user_id, department_id)
    on delete restrict
);

-- status domain: six allowed main statuses; Pending is derived (absence of a
-- record), never stored (spec sections 03, 07).
alter table public.attendance
  add constraint attendance_status_valid
  check (status in ('WIO', 'WOO', 'WFH', 'Mix', 'On Leave', 'MC'));

-- One attendance record per employee per date (spec sections 03, 07).
alter table public.attendance
  add constraint attendance_user_date_uq
  unique (user_id, date);

-- updated_at never regresses below submitted_at (spec section 07).
alter table public.attendance
  add constraint attendance_updated_after_submitted
  check (updated_at >= submitted_at);

-- Mix validation via the IMMUTABLE helper (spec section 07): valid for Mix,
-- must be empty for every other status. MC never appears inside mix_status.
-- The helper returns false (never NULL) for NULL/invalid input.
alter table public.attendance
  add constraint attendance_mix_status_valid
  check (
    (status = 'Mix' and hadir_internal.mix_valid(mix_status))
    or (status <> 'Mix' and cardinality(mix_status) = 0)
  );

-- leave_type: required for On Leave (trimmed 1-30 chars), NULL otherwise
-- (spec sections 03, 07).
alter table public.attendance
  add constraint attendance_leave_type_valid
  check (
    (status = 'On Leave'
      and leave_type is not null
      and leave_type = btrim(leave_type)
      and length(btrim(leave_type)) between 1 and 30)
    or (status <> 'On Leave' and leave_type is null)
  );

-- NOTE ON DEPARTMENT TRANSFERS: the composite FK (user_id, department_id)
-- does NOT by itself prohibit a profile's department_id being changed (a
-- transfer) for members with no dependent records. The upcoming mutation
-- functions (Phase 1D) must therefore explicitly reject any change of
-- department_id, and no client-side UPDATE privilege exists (RLS: no UPDATE
-- policies) - see spec section 02: transfers are out of MVP scope.
-- historical department identifiers are preserved by ON DELETE RESTRICT.

-- Dashboard, history and filter index (spec section 07).
create index attendance_dept_date_status_idx
  on public.attendance (department_id, date, status);

comment on table public.attendance is 'One record per user per MYT date. Pending is derived (absence of record), never stored.';
comment on constraint attendance_user_date_uq on public.attendance is 'One attendance record per employee per Malaysian calendar date.';
comment on constraint attendance_fk_updated_by on public.attendance is 'Actor (updated_by) must belong to the same department as the record.';