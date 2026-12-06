-- 0019: submit_attendance mutation RPC (V4 section 08).
-- First submission + unlimited same-day edits for eligible callers.
--
-- SECURITY DESIGN:
--  * SECURITY DEFINER with set search_path = '' and fully qualified names:
--    the function performs the INSERT/UPDATE as owner (table grants stay
--    revoked for client roles; no broad grants added; RLS untouched).
--  * ALL identity data is server-derived:
--      user_id, updated_by = auth.uid()
--      department_id       = the caller's profile department (subquery)
--      date                = hadir_internal.my_today()  (MYT wall date)
--      submitted_at        = DB now() on first insert ONLY
--      updated_at          = DB now() on every write
--    None of these are parameters.
--  * Eligibility gate: hadir_internal.hadir_is_eligible() rejects
--    anonymous (EXECUTE revoked), inactive, unactivated and
--    inactive-department callers BEFORE any row is touched.
--  * Validation: the INSERT ... ON CONFLICT row passes through the table's
--    EXISTING constraints (attendance_status_valid, mix_status_valid via
--    hadir_internal.mix_valid, leave_type_valid, updated_after_submitted,
--    attendance_user_date_uq, composite FKs) - no duplicated logic.
--  * Field clearing on status transitions: the RPC writes normalised values
--    (mix_status empty for non-Mix, leave_type NULL for non-On-Leave), so a
--    status switch clears the irrelevant fields (CHECK constraints enforce).
--  * submitted_at preserved: the ON CONFLICT UPDATE never sets submitted_at.
--  * Historical protection: the only writable row is (auth.uid(), my_today());
--    the server-derived date makes past/future writes impossible - admins
--    cannot act for another employee because user_id is always auth.uid().
--  * Deactivation/eligibility race:
--    Acquire shared row locks on the caller's department and
--    profile, in that order, then recheck eligibility before
--    writing attendance. Conflicting eligibility updates must
--    wait until the attendance transaction finishes.
--    Genuine overlapping-transaction verification remains
--    deferred with the T-series.
--  * Non-working days: allowed (working_days gate reminders only).
--
-- RESPONSE: minimal, frontend-friendly projection of the CALLER'S OWN saved
-- row: date, status, mix_status, leave_type, submitted_at, updated_at.
-- No user_id/department_id/provider_email/updated_by exposure.

create or replace function public.submit_attendance(
  p_status     text,
  p_mix_status text[] default '{}',
  p_leave_type text  default null
)
returns table (
  date date,
  status text,
  mix_status text[],
  leave_type text,
  submitted_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id   uuid := auth.uid();
  v_dept_id   uuid;
  v_today     date;
  -- capture variables shadowing the RETURNS TABLE columns for RETURN NEXT
  v_ret_date    date;
  v_ret_status  text;
  v_ret_mix     text[];
  v_ret_leave   text;
  v_ret_sub     timestamptz;
  v_ret_upd     timestamptz;
begin
  -- 1. Authentication: EXECUTE is authenticated-only (revoked below), so
  --    reaching here implies a JWT; auth.uid() null check is defence in depth.
  if v_user_id is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;

    -- 2. Initial eligibility check.
  if not hadir_internal.hadir_is_eligible() then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- 3. Resolve the caller's department.
  select p.department_id into v_dept_id
    from public.profiles p
   where p.user_id = v_user_id;

  if not found then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- Lock department first, then profile.
  -- Keep this lock order consistent across future mutation APIs.
  perform 1
    from public.departments d
   where d.department_id = v_dept_id
     and d.is_active
   for share;

  if not found then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  perform 1
    from public.profiles p
   where p.user_id = v_user_id
     and p.department_id = v_dept_id
     and p.is_active
     and p.activated_at is not null
   for share;

  if not found then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- Recheck eligibility after acquiring both locks.
  if not hadir_internal.hadir_is_eligible() then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  -- 4. Server-derived MYT date.
  v_today := hadir_internal.my_today();

  -- 5. Normalise conditional fields (clearing on transitions):
  --    non-Mix -> empty mix array; non-On-Leave -> NULL leave_type.
  if p_status = 'Mix' then
    -- validated by attendance_mix_status_valid via hadir_internal.mix_valid
    null;
  else
    p_mix_status := '{}';
  end if;
  if p_status <> 'On Leave' then
    p_leave_type := null;
  end if;

  -- 6. Atomic upsert on the existing UNIQUE(user_id, date) constraint.
  --    First insert: submitted_at = now(). Edit: submitted_at PRESERVED
  --    (absent from the UPDATE set), updated_at/updated_by refreshed.
  insert into public.attendance as a
    (user_id, department_id, date, status, mix_status, leave_type,
     submitted_at, updated_at, updated_by)
  values
    (v_user_id, v_dept_id, v_today, p_status, p_mix_status, p_leave_type,
     now(), now(), v_user_id)
  on conflict on constraint attendance_user_date_uq do update
    set status     = excluded.status,
        mix_status = excluded.mix_status,
        leave_type = excluded.leave_type,
        updated_at = now(),
        updated_by = excluded.updated_by
  where a.user_id = v_user_id            -- belt and braces: own row only
    and a.date   = v_today               -- server date only (never client)
  returning a.date, a.status, a.mix_status, a.leave_type,
            a.submitted_at, a.updated_at
    into v_ret_date, v_ret_status, v_ret_mix,
       v_ret_leave, v_ret_sub, v_ret_upd;

  if not found then
    raise exception 'ATTENDANCE_WRITE_FAILED'
      using errcode = 'P0001';
  end if;

  return query
    select v_ret_date, v_ret_status, v_ret_mix,
           v_ret_leave, v_ret_sub, v_ret_upd;

  -- 7. Error translation: map PostgreSQL constraint violations
  --    to the documented RPC error contract.
exception
  when unique_violation then
    raise exception 'ATTENDANCE_ALREADY_RECORDED' using errcode = '23505';
  when check_violation then
    -- message contains the constraint name (0005 checks)
    raise exception 'VALIDATION_FAILED: %', sqlerrm using errcode = '23514';
  when foreign_key_violation then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
end;
$$;

-- EXECUTE contract: authenticated only; PUBLIC and anon explicitly revoked.
revoke all on function public.submit_attendance(text, text[], text) from public;
revoke all on function public.submit_attendance(text, text[], text) from anon;
grant execute on function public.submit_attendance(text, text[], text) to authenticated;

comment on function public.submit_attendance(text, text[], text) is 'Submit/edit own attendance for today (MYT, server-derived). Eligible callers only; atomic upsert; submitted_at preserved on edits; conditional fields cleared on status transitions.';