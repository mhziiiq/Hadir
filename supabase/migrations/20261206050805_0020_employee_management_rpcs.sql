-- 0020: Employee management, resumable registration and native session cutoff.
create table hadir_internal.employee_registration_requests (
  actor_id uuid not null references public.profiles (user_id),
  request_id uuid not null,
  department_id uuid not null references public.departments (department_id),
  employee_name text not null,
  synthetic_email text not null unique default (gen_random_uuid()::text || '@internal.hadir.example'),
  provisioning_id uuid not null unique default gen_random_uuid(),
  employee_id uuid unique references public.profiles (user_id),
  constraint employee_registration_requests_pkey primary key (actor_id, request_id)
);

create table hadir_internal.employee_session_cutoffs (
  user_id uuid primary key references public.profiles (user_id),
  require_session_after timestamptz not null
);

alter table hadir_internal.employee_registration_requests enable row level security;
alter table hadir_internal.employee_session_cutoffs enable row level security;
revoke all on table hadir_internal.employee_registration_requests,
  hadir_internal.employee_session_cutoffs from public, anon, authenticated, service_role;

-- Called inside owner routines. Use native session creation time, never JWT iat.
create function hadir_internal.session_meets_cutoff(p_user_id uuid, p_session_id text)
returns boolean
language sql stable set search_path = ''
as $$
  select not exists (
    select 1 from hadir_internal.employee_session_cutoffs c
    where c.user_id = p_user_id
      and not exists (
        select 1 from auth.sessions s
         where s.id = case
           when length(p_session_id) = 36
            and p_session_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
           then p_session_id::uuid
         end
           and s.user_id = p_user_id
           and s.created_at > c.require_session_after
      )
  );
$$;

-- Lock the department, then the actor and scoped employee in UUID order.
-- An actor share lock conflicts with profile changes and permits unrelated
-- registrations by the same administrator to proceed concurrently.
create function hadir_internal.lock_employee_admin(
  p_actor_id uuid, p_session_id text, p_target_user_id uuid
)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_department_id uuid;
  v_profile_id uuid;
  v_target_locked boolean := false;
begin
  select p.department_id into v_department_id
    from public.profiles p where p.user_id = p_actor_id;
  perform 1 from public.departments d
   where d.department_id = v_department_id and d.is_active for share;
  if not found then
    raise exception 'ADMIN_NOT_ELIGIBLE' using errcode = '42501';
  end if;

  for v_profile_id in
    select p.user_id from public.profiles p
     where p.department_id = v_department_id
       and (p.user_id = p_actor_id
         or (p.user_id = p_target_user_id and p.role = 'employee'))
     order by p.user_id
  loop
    if v_profile_id = p_actor_id then
      perform 1 from public.profiles p where p.user_id = v_profile_id for share;
    else
      perform 1 from public.profiles p
       where p.user_id = v_profile_id
         and p.department_id = v_department_id and p.role = 'employee'
       for update;
      v_target_locked := found;
    end if;
  end loop;

  if not exists (
    select 1 from public.profiles p
     where p.user_id = p_actor_id and p.department_id = v_department_id
       and p.role = 'admin' and p.is_active and p.activated_at is not null
  ) or not hadir_internal.session_meets_cutoff(p_actor_id, p_session_id) then
    raise exception 'ADMIN_NOT_ELIGIBLE' using errcode = '42501';
  end if;
  if p_target_user_id = p_actor_id then
    raise exception 'CANNOT_TARGET_SELF' using errcode = '42501';
  end if;
  if p_target_user_id is not null and not v_target_locked then
    raise exception 'TARGET_NOT_FOUND_OR_NOT_ALLOWED' using errcode = '42501';
  end if;
  return v_department_id;
end;
$$;

create function hadir_internal.lock_registration(
  p_actor_id uuid, p_session_id text, p_request_id uuid, p_name text, p_reserve boolean
)
returns hadir_internal.employee_registration_requests
language plpgsql set search_path = ''
as $$
declare
  v_department_id uuid;
  v_request hadir_internal.employee_registration_requests;
begin
  v_department_id := hadir_internal.lock_employee_admin(p_actor_id, p_session_id, null);
  if p_request_id is null or p_name is null or length(p_name) not between 1 and 120
     or p_name ~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]' then
    raise exception 'VALIDATION_FAILED' using errcode = '22023';
  end if;

  if p_reserve then
    insert into hadir_internal.employee_registration_requests (actor_id, request_id, department_id, employee_name)
    values (p_actor_id, p_request_id, v_department_id, p_name)
    on conflict on constraint employee_registration_requests_pkey do nothing;
  end if;

  select r.* into v_request from hadir_internal.employee_registration_requests r
   where r.actor_id = p_actor_id and r.request_id = p_request_id for update;
  if not found then
    raise exception 'REGISTRATION_NOT_RESERVED' using errcode = 'P0001';
  end if;
  if v_request.department_id <> v_department_id or v_request.employee_name <> p_name then
    raise exception 'REQUEST_CONFLICT' using errcode = '23505';
  end if;
  return v_request;
end;
$$;

create function hadir_internal.registration_identity(
  p_request hadir_internal.employee_registration_requests
)
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_user auth.users;
begin
  select u.* into strict v_user from auth.users u
   where u.email = p_request.synthetic_email for share;
  if v_user.deleted_at is not null or v_user.email_confirmed_at is null
     or v_user.raw_app_meta_data -> 'hadir_provisioning_id'
          is distinct from to_jsonb(p_request.provisioning_id) then
    raise exception 'REGISTRATION_IDENTITY_UNVERIFIED' using errcode = 'P0001';
  end if;
  return v_user.id;
exception
  when no_data_found then return null;
  when too_many_rows then
    raise exception 'REGISTRATION_IDENTITY_UNVERIFIED' using errcode = 'P0001';
end;
$$;

-- Registration success describes the creation event, including on replay.
create function hadir_internal.registration_result(
  p_request hadir_internal.employee_registration_requests
)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case when (p_request).employee_id is not null then
    jsonb_build_object('user_id', (p_request).employee_id, 'name', (p_request).employee_name,
                       'role', 'employee', 'is_active', true, 'activated', false)
  end;
$$;

create function public.reserve_employee_registration(
  p_actor_id uuid, p_session_id text, p_request_id uuid, p_name text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_request hadir_internal.employee_registration_requests;
begin
  v_request := hadir_internal.lock_registration(p_actor_id, p_session_id, p_request_id, p_name, true);
  return jsonb_build_object('email', v_request.synthetic_email,
                            'provisioning_id', v_request.provisioning_id,
                            'result', hadir_internal.registration_result(v_request));
end;
$$;

create function public.reconcile_employee_registration(
  p_actor_id uuid, p_session_id text, p_request_id uuid, p_name text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_request hadir_internal.employee_registration_requests;
begin
  v_request := hadir_internal.lock_registration(p_actor_id, p_session_id, p_request_id, p_name, false);
  if v_request.employee_id is not null then
    return jsonb_build_object('result', hadir_internal.registration_result(v_request));
  end if;
  return jsonb_build_object('identity_ready',
                            hadir_internal.registration_identity(v_request) is not null);
end;
$$;

create function public.finalize_employee_registration(
  p_actor_id uuid, p_session_id text, p_request_id uuid, p_name text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_request hadir_internal.employee_registration_requests;
  v_employee_id uuid;
begin
  v_request := hadir_internal.lock_registration(p_actor_id, p_session_id, p_request_id, p_name, false);
  if v_request.employee_id is not null then
    return hadir_internal.registration_result(v_request);
  end if;

  v_employee_id := hadir_internal.registration_identity(v_request);
  if v_employee_id is null then
    raise exception 'REGISTRATION_IDENTITY_UNVERIFIED' using errcode = 'P0001';
  end if;

  -- A pre-existing profile is an error. Only this request's completed record
  -- permits replay. The FK and the request update commit with the insert.
  insert into public.profiles (user_id, department_id, name, provider_email, role, is_active, activated_at)
  values (v_employee_id, v_request.department_id, v_request.employee_name,
          v_request.synthetic_email, 'employee', true, null);

  update hadir_internal.employee_registration_requests r set employee_id = v_employee_id
   where r.actor_id = p_actor_id and r.request_id = p_request_id
   returning r.* into v_request;
  return hadir_internal.registration_result(v_request);
end;
$$;

revoke all on function
  hadir_internal.session_meets_cutoff(uuid, text),
  hadir_internal.lock_employee_admin(uuid, text, uuid),
  hadir_internal.lock_registration(uuid, text, uuid, text, boolean),
  hadir_internal.registration_identity(hadir_internal.employee_registration_requests),
  hadir_internal.registration_result(hadir_internal.employee_registration_requests)
from public, anon, authenticated, service_role;

revoke all on function
  public.reserve_employee_registration(uuid, text, uuid, text),
  public.reconcile_employee_registration(uuid, text, uuid, text),
  public.finalize_employee_registration(uuid, text, uuid, text)
from public, anon, authenticated, service_role;
grant execute on function
  public.reserve_employee_registration(uuid, text, uuid, text),
  public.reconcile_employee_registration(uuid, text, uuid, text),
  public.finalize_employee_registration(uuid, text, uuid, text)
to service_role;

create function public.update_employee_name(p_target_user_id uuid, p_name text)
returns table (user_id uuid, name text)
language plpgsql security definer set search_path = ''
as $$
begin
  if p_target_user_id is null then
    raise exception 'TARGET_NOT_FOUND_OR_NOT_ALLOWED' using errcode = '42501';
  end if;
  perform hadir_internal.lock_employee_admin(auth.uid(), auth.jwt() ->> 'session_id', p_target_user_id);
  if p_name is null or btrim(p_name) = '' or btrim(p_name) <> p_name then
    raise exception 'VALIDATION_FAILED' using errcode = '23514';
  end if;

  return query update public.profiles p set name = p_name
   where p.user_id = p_target_user_id returning p.user_id, p.name;
end;
$$;

create function public.deactivate_employee(p_target_user_id uuid)
returns table (user_id uuid, is_active boolean, deactivated_at timestamptz,
               revoked_codes integer, disabled_subscriptions integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_deactivated_at timestamptz;
  v_revoked integer;
  v_disabled integer;
begin
  if p_target_user_id is null then
    raise exception 'TARGET_NOT_FOUND_OR_NOT_ALLOWED' using errcode = '42501';
  end if;
  perform hadir_internal.lock_employee_admin(auth.uid(), auth.jwt() ->> 'session_id', p_target_user_id);

  update public.profiles p
     set is_active = false, deactivated_at = coalesce(p.deactivated_at, clock_timestamp())
   where p.user_id = p_target_user_id returning p.deactivated_at into v_deactivated_at;

  update public.activation_codes ac set revoked_at = clock_timestamp()
   where ac.user_id = p_target_user_id and ac.used_at is null and ac.revoked_at is null;
  get diagnostics v_revoked = row_count;

  update public.push_subscriptions ps set is_active = false, updated_at = clock_timestamp()
   where ps.user_id = p_target_user_id and ps.is_active;
  get diagnostics v_disabled = row_count;

  return query select p_target_user_id, false, v_deactivated_at, v_revoked, v_disabled;
end;
$$;

create function public.reactivate_employee(p_target_user_id uuid)
returns table (user_id uuid, is_active boolean, activated boolean)
language plpgsql security definer set search_path = ''
as $$
begin
  if p_target_user_id is null then
    raise exception 'TARGET_NOT_FOUND_OR_NOT_ALLOWED' using errcode = '42501';
  end if;
  perform hadir_internal.lock_employee_admin(auth.uid(), auth.jwt() ->> 'session_id', p_target_user_id);

  update public.profiles p set is_active = true, deactivated_at = null
   where p.user_id = p_target_user_id and not p.is_active;
  if found then
    insert into hadir_internal.employee_session_cutoffs (user_id, require_session_after)
    values (p_target_user_id, clock_timestamp())
    on conflict on constraint employee_session_cutoffs_pkey
    do update set require_session_after = excluded.require_session_after;
  end if;

  return query select p.user_id, p.is_active, p.activated_at is not null
    from public.profiles p where p.user_id = p_target_user_id;
end;
$$;

revoke all on function public.update_employee_name(uuid, text),
  public.deactivate_employee(uuid), public.reactivate_employee(uuid)
from public, anon, authenticated, service_role;
grant execute on function public.update_employee_name(uuid, text),
  public.deactivate_employee(uuid), public.reactivate_employee(uuid) to authenticated;

-- Gate all existing caller eligibility and scope helpers. auth.uid() and
-- hadir_auth_uid() still report identity only. Roster rows still describe
-- profile eligibility independently of the caller's individual session.
create or replace function hadir_internal.hadir_current_department_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.department_id
    from public.profiles p
   where p.user_id = auth.uid()
     and hadir_internal.session_meets_cutoff(p.user_id, auth.jwt() ->> 'session_id')
       and p.is_active
$$;
create or replace function hadir_internal.hadir_current_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles p
   where p.user_id = auth.uid()
     and hadir_internal.session_meets_cutoff(p.user_id, auth.jwt() ->> 'session_id')
       and p.is_active
$$;
create or replace function hadir_internal.hadir_is_active_profile()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
     where p.user_id = auth.uid()
       and hadir_internal.session_meets_cutoff(p.user_id, auth.jwt() ->> 'session_id')
       and p.is_active
  )
$$;
create or replace function hadir_internal.hadir_is_active_department()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
      join public.departments d on d.department_id = p.department_id
     where p.user_id = auth.uid()
       and hadir_internal.session_meets_cutoff(p.user_id, auth.jwt() ->> 'session_id')
       and p.is_active
       and d.is_active
  )
$$;
create or replace function hadir_internal.hadir_is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
      join public.departments d on d.department_id = p.department_id
     where p.user_id = auth.uid()
       and hadir_internal.session_meets_cutoff(p.user_id, auth.jwt() ->> 'session_id')
       and p.is_active
       and p.role = 'admin'
       and d.is_active
  )
$$;
create or replace function hadir_internal.hadir_is_eligible()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
      join public.departments d on d.department_id = p.department_id
     where p.user_id = auth.uid()
       and hadir_internal.session_meets_cutoff(p.user_id, auth.jwt() ->> 'session_id')
       and p.is_active
       and p.activated_at is not null   -- OD-1: unactivated users blocked
       and d.is_active
  )
$$;
create or replace function hadir_internal.hadir_is_eligible_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles p
      join public.departments d on d.department_id = p.department_id
     where p.user_id = auth.uid()
       and hadir_internal.session_meets_cutoff(p.user_id, auth.jwt() ->> 'session_id')
       and p.is_active
       and p.activated_at is not null
       and p.role = 'admin'
       and d.is_active
  )
$$;

revoke all on function hadir_internal.hadir_current_department_id(),
  hadir_internal.hadir_current_role(), hadir_internal.hadir_is_active_profile(),
  hadir_internal.hadir_is_active_department(), hadir_internal.hadir_is_active_admin(),
  hadir_internal.hadir_is_eligible(), hadir_internal.hadir_is_eligible_admin()
from public, anon, authenticated, service_role;
grant execute on function hadir_internal.hadir_current_department_id(),
  hadir_internal.hadir_current_role(), hadir_internal.hadir_is_active_profile(),
  hadir_internal.hadir_is_active_department(), hadir_internal.hadir_is_active_admin(),
  hadir_internal.hadir_is_eligible(), hadir_internal.hadir_is_eligible_admin()
to authenticated;
