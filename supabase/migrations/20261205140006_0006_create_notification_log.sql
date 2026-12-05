-- 0006: notification_log (spec section 06). Server-only delivery tracking and
-- deduplication for reminder / followup / summary emails. No frontend surface.

create table public.notification_log (
  notification_id   uuid primary key default gen_random_uuid(),
  department_id     uuid not null references public.departments (department_id) on delete restrict,
  recipient_id      uuid not null,
  date              date not null,
  notification_type text not null,
  delivery_state    text not null default 'queued',
  attempts          integer not null default 0,
  provider_id       text,
  sent_at           timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Composite recipient FK ensures the recipient belongs to the same department
-- (spec sections 06, 07).
alter table public.notification_log
  add constraint notification_log_fk_recipient
    foreign key (recipient_id, department_id)
    references public.profiles (user_id, department_id)
    on delete restrict;

-- notification_type domain (spec section 06).
alter table public.notification_log
  add constraint notification_log_type_valid
  check (notification_type in ('reminder', 'followup', 'summary'));

-- delivery_state domain (spec section 06).
alter table public.notification_log
  add constraint notification_log_state_valid
  check (delivery_state in ('queued', 'sending', 'sent', 'failed', 'skipped'));

-- attempts nonnegative (spec section 07).
alter table public.notification_log
  add constraint notification_log_attempts_nonneg
  check (attempts >= 0);

-- sent state requires sent_at (spec section 07).
alter table public.notification_log
  add constraint notification_log_sent_requires_timestamp
  check ((delivery_state = 'sent') = (sent_at is not null));

-- Deduplication: at most one row per dept+recipient+date+type (spec section 07).
alter table public.notification_log
  add constraint notification_log_dedup_uq
  unique (department_id, recipient_id, date, notification_type);

-- Scheduled delivery and stale-claim recovery (spec section 07).
create index notification_log_delivery_idx
  on public.notification_log (date, delivery_state, updated_at);

comment on table public.notification_log is 'Reminder delivery tracking and deduplication. Server/Edge-Function only access; RLS denies all client roles.';