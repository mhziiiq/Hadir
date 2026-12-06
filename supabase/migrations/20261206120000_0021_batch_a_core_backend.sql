-- Phase 1F.3–1F.6: activation, settings and personal subscriptions.
-- The fixed-size global bucket bounds online guesses without trusting IP headers.
create table hadir_internal.activation_redemption_budget (
  singleton boolean primary key default true check (singleton),
  window_start timestamptz not null,
  attempts integer not null check (attempts between 1 and 120)
);
alter table hadir_internal.activation_redemption_budget enable row level security;
revoke all on hadir_internal.activation_redemption_budget from public, anon, authenticated, service_role;

create function public.issue_activation_code(
  p_actor_id uuid, p_session_id text, p_target_user_id uuid, p_code_hash text
)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_department uuid;
  v_now timestamptz;
begin
  if p_target_user_id is null or p_code_hash is null or length(p_code_hash) <> 64
     or p_code_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'VALIDATION_FAILED' using errcode = '22023';
  end if;
  v_department := hadir_internal.lock_employee_admin(p_actor_id, p_session_id, p_target_user_id);
  if not exists (
    select 1 from public.profiles p join auth.users u
      on u.id = p.user_id and u.email = p.provider_email
    where p.user_id = p_target_user_id and p.is_active
      and u.deleted_at is null and u.email_confirmed_at is not null
  ) then
    raise exception 'TARGET_NOT_FOUND_OR_NOT_ALLOWED' using errcode = '42501';
  end if;

  -- Serialize digest allocation across departments, including historical use.
  perform pg_advisory_xact_lock(hashtextextended(p_code_hash, 31403));
  if exists (select 1 from public.activation_codes c where c.code_hash = p_code_hash) then
    raise exception 'ACTIVATION_DIGEST_COLLISION' using errcode = '23505';
  end if;
  v_now := clock_timestamp();
  update public.activation_codes c set revoked_at = v_now
  where c.user_id = p_target_user_id and c.used_at is null and c.revoked_at is null;
  insert into public.activation_codes (user_id, department_id, created_by, code_hash, created_at, expires_at)
  values (p_target_user_id, v_department, p_actor_id, p_code_hash, v_now, v_now + interval '24 hours');
  return v_now + interval '24 hours';
end;
$$;

create function hadir_internal.lock_activation_employee(p_department_id uuid, p_user_id uuid)
returns text
language plpgsql set search_path = ''
as $$
declare
  v_email text;
begin
  perform 1 from public.departments d where d.department_id = p_department_id and d.is_active for share;
  if not found then return null; end if;
  select p.provider_email into v_email from public.profiles p
  where p.user_id = p_user_id and p.department_id = p_department_id
    and p.role = 'employee' and p.is_active
  for update;
  if v_email is null or not exists (
    select 1 from auth.users u where u.id = p_user_id and u.email = v_email
      and u.deleted_at is null and u.email_confirmed_at is not null
  ) then
    return null;
  end if;
  return v_email;
end;
$$;

create function public.claim_activation_code(p_code_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_window timestamptz := date_trunc('minute', clock_timestamp());
  v_code public.activation_codes;
  v_email text;
  v_claim uuid;
begin
  -- This increment commits even when there is no matching or eligible code.
  insert into hadir_internal.activation_redemption_budget as b (singleton, window_start, attempts)
  values (true, v_window, 1)
  on conflict on constraint activation_redemption_budget_pkey do update
    set window_start = greatest(b.window_start, excluded.window_start),
        attempts = case when b.window_start < excluded.window_start then 1 else b.attempts + 1 end
    where b.window_start < excluded.window_start or b.attempts < 120;
  if not found then return '{"status":"rate_limited"}'::jsonb; end if;

  select c.* into v_code from public.activation_codes c
  where c.code_hash = p_code_hash and c.used_at is null and c.revoked_at is null;
  if not found or v_code.claim_id is not null or v_code.expires_at <= clock_timestamp() then
    return '{"status":"invalid"}'::jsonb;
  end if;
  v_email := hadir_internal.lock_activation_employee(v_code.department_id, v_code.user_id);
  if v_email is null then return '{"status":"invalid"}'::jsonb; end if;

  update public.activation_codes c
    set claimed_at = clock_timestamp(), claim_id = gen_random_uuid(), attempts = c.attempts + 1
  where c.activation_id = v_code.activation_id and c.claim_id is null
    and c.used_at is null and c.revoked_at is null and c.expires_at > clock_timestamp()
  returning c.claim_id into v_claim;
  if not found then return '{"status":"invalid"}'::jsonb; end if;
  return jsonb_build_object('status', 'claimed', 'activation_id', v_code.activation_id,
                            'claim_id', v_claim, 'user_id', v_code.user_id, 'email', v_email);
end;
$$;

create function public.finalize_activation_code(p_activation_id uuid, p_claim_id uuid, p_session_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_code public.activation_codes;
  v_email text;
  v_now timestamptz;
begin
  select c.* into v_code from public.activation_codes c where c.activation_id = p_activation_id;
  if not found then return false; end if;
  v_email := hadir_internal.lock_activation_employee(v_code.department_id, v_code.user_id);
  if v_email is null then return false; end if;
  select c.* into v_code from public.activation_codes c where c.activation_id = p_activation_id for update;
  v_now := clock_timestamp();
  if not found or p_claim_id is null or p_claim_id is distinct from v_code.claim_id
     or v_code.used_at is not null or v_code.revoked_at is not null or v_code.expires_at <= v_now
     or not exists (
       select 1 from auth.sessions s where s.id = p_session_id and s.user_id = v_code.user_id
         and s.created_at >= v_code.claimed_at
     )
     or not hadir_internal.session_meets_cutoff(v_code.user_id, p_session_id::text) then
    return false;
  end if;

  update public.activation_codes c set used_at = v_now where c.activation_id = p_activation_id;
  update public.profiles p set activated_at = v_now
    where p.user_id = v_code.user_id and p.activated_at is null;
  return true;
end;
$$;

create function public.update_settings(
  p_working_days smallint[], p_reminder_time time, p_followup_time time,
  p_summary_time time, p_reminders_enabled boolean
)
returns public.settings
language plpgsql security definer set search_path = ''
as $$
declare
  v_department uuid;
  v_settings public.settings;
begin
  v_department := hadir_internal.lock_employee_admin(auth.uid(), auth.jwt()->>'session_id', null);
  if not coalesce(hadir_internal.working_days_valid(p_working_days), false)
     or p_reminders_enabled is null
     or not coalesce(p_reminder_time < p_followup_time and p_followup_time < p_summary_time
                     and p_summary_time < time '24:00', false) then
    raise exception 'VALIDATION_FAILED' using errcode = '22023';
  end if;
  update public.settings s
     set working_days = p_working_days, reminder_time = p_reminder_time,
         followup_time = p_followup_time, summary_time = p_summary_time,
         reminders_enabled = p_reminders_enabled, updated_by = auth.uid(), updated_at = clock_timestamp()
   where s.department_id = v_department returning s.* into v_settings;
  if not found then raise exception 'SETTINGS_NOT_FOUND' using errcode = 'P0002'; end if;
  return v_settings;
end;
$$;

create function hadir_internal.lock_eligible_caller()
returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_department uuid;
begin
  select p.department_id into v_department from public.profiles p where p.user_id = v_actor;
  perform 1 from public.departments d where d.department_id = v_department and d.is_active for share;
  if not found then raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501'; end if;
  perform 1 from public.profiles p where p.user_id = v_actor and p.department_id = v_department for share;
  if not found or not hadir_internal.hadir_is_eligible() then
    raise exception 'CALLER_NOT_ELIGIBLE' using errcode = '42501';
  end if;
  return v_actor;
end;
$$;

create function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := hadir_internal.lock_eligible_caller();
  v_subscription uuid;
begin
  -- Permit standard provider hosts and opaque URL-safe paths. No userinfo,
  -- port override, redirects, IPs, query strings or path traversal.
  if p_endpoint is null or length(p_endpoint) > 2048 or p_endpoint ~ '[^a-zA-Z0-9:/_.~-]'
     or p_endpoint !~ '^https://(fcm\.googleapis\.com/fcm/send|updates\.push\.services\.mozilla\.com/wpush/v2|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[A-Za-z0-9_~:-]+(/[A-Za-z0-9_~:-]+)*$'
     or p_p256dh is null or length(p_p256dh) <> 87
     or p_p256dh !~ '^B[A-Za-z0-9_-]{85}[AEIMQUYcgkosw048]$'
     or p_auth is null or length(p_auth) <> 22 or p_auth !~ '^[A-Za-z0-9_-]{21}[AQgw]$' then
    raise exception 'VALIDATION_FAILED' using errcode = '22023';
  end if;
  if get_byte(decode(translate(p_p256dh, '-_', '+/') || '=', 'base64'), 0) <> 4 then
    raise exception 'VALIDATION_FAILED' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_endpoint, 31406));
  if exists (
    select 1 from public.push_subscriptions ps where ps.endpoint = p_endpoint
      and (ps.user_id <> v_actor or ps.p256dh <> p_p256dh or ps.auth <> p_auth)
  ) then
    raise exception 'SUBSCRIPTION_CONFLICT' using errcode = '23505';
  end if;
  select ps.subscription_id into v_subscription
  from public.push_subscriptions ps where ps.endpoint = p_endpoint and ps.user_id = v_actor
  order by ps.is_active desc, ps.created_at desc, ps.subscription_id limit 1;
  if found then
    update public.push_subscriptions ps set is_active = true, updated_at = clock_timestamp()
    where ps.subscription_id = v_subscription and not ps.is_active;
  else
    insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (v_actor, p_endpoint, p_p256dh, p_auth)
    returning subscription_id into v_subscription;
  end if;
  return v_subscription;
end;
$$;

create function public.remove_push_subscription(p_subscription_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := hadir_internal.lock_eligible_caller();
begin
  update public.push_subscriptions ps set is_active = false, updated_at = clock_timestamp()
  where ps.subscription_id = p_subscription_id and ps.user_id = v_actor and ps.is_active;
  return found;
end;
$$;

create index push_subscriptions_endpoint_history_idx on public.push_subscriptions using hash (endpoint);

revoke all on function hadir_internal.lock_activation_employee(uuid, uuid),
 hadir_internal.lock_eligible_caller(),
 public.issue_activation_code(uuid, text, uuid, text), public.claim_activation_code(text),
 public.finalize_activation_code(uuid, uuid, uuid),
 public.update_settings(smallint[], time, time, time, boolean),
 public.register_push_subscription(text, text, text), public.remove_push_subscription(uuid)
from public, anon, authenticated, service_role;

grant execute on function public.issue_activation_code(uuid, text, uuid, text),
 public.claim_activation_code(text), public.finalize_activation_code(uuid, uuid, uuid) to service_role;
grant execute on function public.update_settings(smallint[], time, time, time, boolean),
 public.register_push_subscription(text, text, text), public.remove_push_subscription(uuid) to authenticated;

