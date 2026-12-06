-- Notification delivery is a service-only queue. Use MYT wall time and
-- the existing uniqueness key (subscription, MYT date, notification type).
alter table public.notification_log
  add column worker_claim_id uuid,
  add column lease_until timestamptz,
  add column next_attempt_at timestamptz not null default now(),
  add constraint notification_log_worker_lease_pair check (
    (worker_claim_id is null and lease_until is null)
    or (worker_claim_id is not null and lease_until is not null and delivery_state = 'sending')
  );

create index notification_log_ready_idx on public.notification_log (date, next_attempt_at, notification_id)
where delivery_state = 'queued';

create function hadir_internal.enqueue_due_notifications(p_now timestamptz)
returns integer
language plpgsql set search_path = ''
as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Kuala_Lumpur';
  v_enqueued integer;
begin
  insert into public.notification_log
    (department_id, recipient_id, date, notification_type, subscription_id, next_attempt_at)
  select d.department_id, p.user_id, v_local::date, schedule.kind, ps.subscription_id, p_now
  from public.departments d
  join public.settings s on s.department_id = d.department_id
  join public.profiles p on p.department_id = d.department_id
  join public.push_subscriptions ps on ps.user_id = p.user_id
  cross join lateral (values ('reminder', s.reminder_time), ('followup', s.followup_time),
                             ('summary', s.summary_time)) as schedule(kind, wall_time)
  where d.is_active and p.is_active and p.activated_at <= p_now and ps.is_active
    and s.reminders_enabled and extract(isodow from v_local)::smallint = any(s.working_days)
    and v_local >= v_local::date + schedule.wall_time
    and v_local < v_local::date + schedule.wall_time + interval '15 minutes'
    and (schedule.kind <> 'summary' or p.role = 'admin')
    and (schedule.kind <> 'followup' or not exists (
      select 1 from public.attendance a where a.user_id = p.user_id and a.date = v_local::date
    ))
  order by ps.subscription_id, schedule.kind
  on conflict on constraint notification_log_dedup_uq do nothing;
  get diagnostics v_enqueued = row_count;
  return v_enqueued;
end;
$$;

create function public.claim_notification_deliveries(p_limit integer)
returns table (notification_id uuid, claim_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_today date := (v_now at time zone 'Asia/Kuala_Lumpur')::date;
begin
  if p_limit is null or p_limit not between 1 and 20 then
    raise exception 'INVALID_BATCH_SIZE' using errcode = '22023';
  end if;
  perform hadir_internal.enqueue_due_notifications(v_now);

  -- An abandoned sending lease might already have reached the push provider.
  -- Fail it closed instead of sending a second copy.
  with stale as (
    select n.notification_id from public.notification_log n
    where (n.delivery_state = 'sending' and (n.lease_until <= v_now or n.lease_until is null))
       or (n.delivery_state = 'queued' and n.date < v_today)
    order by n.notification_id limit 100 for update skip locked
  )
  update public.notification_log n
    set delivery_state = case when n.delivery_state = 'sending' then 'failed' else 'skipped' end,
        worker_claim_id = null, lease_until = null, updated_at = v_now
  from stale where n.notification_id = stale.notification_id;

  return query
    with ready as (
      select n.notification_id from public.notification_log n
      where n.delivery_state = 'queued' and n.date = v_today and n.next_attempt_at <= v_now
        and n.attempts < 3
      order by n.next_attempt_at, n.notification_id limit p_limit for update skip locked
    )
    update public.notification_log n
      set delivery_state = 'sending', attempts = n.attempts + 1, updated_at = v_now,
          worker_claim_id = gen_random_uuid(), lease_until = clock_timestamp() + interval '2 minutes'
    from ready where n.notification_id = ready.notification_id
    returning n.notification_id, n.worker_claim_id;
end;
$$;

create function hadir_internal.notification_delivery_details(
  p_notification_id uuid, p_claim_id uuid, p_now timestamptz
)
returns jsonb
language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'kind', n.notification_type, 'endpoint', ps.endpoint,
    'p256dh', ps.p256dh, 'auth', ps.auth,
    'summary', case when n.notification_type = 'summary' then (
      select jsonb_build_object('total', count(*), 'responded', count(a.user_id))
      from public.profiles m
      left join public.attendance a on a.user_id = m.user_id and a.date = n.date
      where m.department_id = n.department_id and m.is_active and m.activated_at is not null
    ) end
  )
  from public.notification_log n
  join public.departments d on d.department_id = n.department_id
  join public.settings s on s.department_id = d.department_id
  join public.profiles p on p.user_id = n.recipient_id and p.department_id = d.department_id
  join public.push_subscriptions ps on ps.subscription_id = n.subscription_id and ps.user_id = p.user_id
  cross join lateral (select p_now at time zone 'Asia/Kuala_Lumpur' as local_now) as t
  cross join lateral (
    select case n.notification_type when 'reminder' then s.reminder_time
      when 'followup' then s.followup_time else s.summary_time end as wall_time
  ) as schedule
  where n.notification_id = p_notification_id and n.worker_claim_id = p_claim_id
    and n.delivery_state = 'sending' and n.lease_until > p_now and n.date = t.local_now::date
    and d.is_active and p.is_active and p.activated_at is not null and ps.is_active
    and p.activated_at <= p_now
    and s.reminders_enabled and extract(isodow from t.local_now)::smallint = any(s.working_days)
    and t.local_now >= n.date + schedule.wall_time
    and t.local_now < n.date + schedule.wall_time + interval '45 minutes'
    and (n.notification_type <> 'summary' or p.role = 'admin')
    and (n.notification_type <> 'followup' or not exists (
      select 1 from public.attendance a where a.user_id = p.user_id and a.date = n.date
    ));
$$;

create function public.prepare_notification_delivery(p_notification_id uuid, p_claim_id uuid)
returns jsonb
language sql volatile security definer set search_path = ''
as $$
  select hadir_internal.notification_delivery_details(p_notification_id, p_claim_id, clock_timestamp());
$$;

create function public.finish_notification_delivery(
  p_notification_id uuid, p_claim_id uuid, p_outcome text, p_retry_after_seconds integer default 0
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.notification_log;
  v_now timestamptz;
begin
  if p_outcome is null or p_outcome not in ('sent', 'retry', 'gone', 'failed', 'skipped')
     or p_retry_after_seconds is null or p_retry_after_seconds not between 0 and 2700 then
    raise exception 'INVALID_DELIVERY_OUTCOME' using errcode = '22023';
  end if;

  if p_outcome = 'gone' then
    select n.* into v_job from public.notification_log n where n.notification_id = p_notification_id
      and n.worker_claim_id = p_claim_id and n.delivery_state = 'sending';
    if not found then return false; end if;
    perform 1 from public.departments d where d.department_id = v_job.department_id for share;
    perform 1 from public.profiles p where p.user_id = v_job.recipient_id for share;
  end if;

  v_now := clock_timestamp();
  update public.notification_log n
    set delivery_state = case
          when p_outcome = 'retry' and n.attempts < 3 then 'queued'
          when p_outcome in ('retry', 'gone') then 'failed'
          else p_outcome end,
        next_attempt_at = case when p_outcome = 'retry' and n.attempts < 3 then
          v_now + make_interval(secs => greatest(p_retry_after_seconds, case n.attempts when 1 then 120 else 300 end))
          else n.next_attempt_at end,
        sent_at = case when p_outcome = 'sent' then v_now end,
        worker_claim_id = null, lease_until = null, updated_at = v_now
  where n.notification_id = p_notification_id and n.worker_claim_id = p_claim_id
    and n.delivery_state = 'sending' and n.lease_until > v_now
  returning n.* into v_job;
  if not found then return false; end if;
  if p_outcome = 'gone' then
    update public.push_subscriptions ps set is_active = false, updated_at = v_now
    where ps.subscription_id = v_job.subscription_id and ps.user_id = v_job.recipient_id and ps.is_active;
  end if;
  return true;
end;
$$;

revoke all on function hadir_internal.enqueue_due_notifications(timestamptz),
  hadir_internal.notification_delivery_details(uuid, uuid, timestamptz),
  public.claim_notification_deliveries(integer), public.prepare_notification_delivery(uuid, uuid),
  public.finish_notification_delivery(uuid, uuid, text, integer)
from public, anon, authenticated, service_role;

grant execute on function public.claim_notification_deliveries(integer),
  public.prepare_notification_delivery(uuid, uuid),
  public.finish_notification_delivery(uuid, uuid, text, integer) to service_role;
