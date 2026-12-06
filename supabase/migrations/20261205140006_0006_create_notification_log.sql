-- 0006: notification_log (V4 revision; spec V4 section 07).
-- Server-only delivery tracking and deduplication for Web Push
-- reminder / followup / summary notifications. No frontend surface.
--
-- PHASE 1E.2 INTERIM STATE: provider_id removed (OD-3). The
-- subscription_id column, per-subscription deduplication and the
-- recipient/subscription consistency FK are ADDED IN PHASE 1E.3 together
-- with push_subscriptions (dependency: this table cannot reference
-- push_subscriptions before it exists). Until then the recipient-based
-- composite FK and the department+recipient+date+type dedup remain as the
-- interim constraints; 1E.3 replaces them with the V4 key.

create table public.notification_log (
  notification_id   uuid primary key default gen_random_uuid(),
  department_id     uuid not null references public.departments (department_id) on delete restrict,
  recipient_id      uuid not null,
  date              date not null,
  notification_type text not null,
  delivery_state    text not null default 'queued',
  attempts          integer not null default 0,
  sent_at           timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Composite recipient FK ensures the recipient belongs to the same
-- department (V4 sections 06-07). Retained as interim; 1E.3 adds the
-- subscription composite FK and may retire this one.
alter table public.notification_log
  add constraint notification_log_fk_recipient
    foreign key (recipient_id, department_id)
    references public.profiles (user_id, department_id)
    on delete restrict;

-- notification_type domain (V4 section 07).
alter table public.notification_log
  add constraint notification_log_type_valid
  check (notification_type in ('reminder', 'followup', 'summary'));

-- delivery_state domain (V4 section 07).
alter table public.notification_log
  add constraint notification_log_state_valid
  check (delivery_state in ('queued', 'sending', 'sent', 'failed', 'skipped'));

-- attempts nonnegative (V4 section 07).
alter table public.notification_log
  add constraint notification_log_attempts_nonneg
  check (attempts >= 0);

-- sent state requires sent_at (V4 section 07).
alter table public.notification_log
  add constraint notification_log_sent_requires_timestamp
  check ((delivery_state = 'sent') = (sent_at is not null));

-- INTERIM deduplication (V4 final key lands in 1E.3 with subscription_id):
-- at most one row per dept+recipient+date+type.
alter table public.notification_log
  add constraint notification_log_dedup_uq
  unique (department_id, recipient_id, date, notification_type);

-- Scheduled delivery and stale-claim recovery (V4 section 07).
create index notification_log_delivery_idx
  on public.notification_log (date, delivery_state, updated_at);

comment on table public.notification_log is 'Web Push delivery tracking and deduplication. Server/Edge-Function only access; RLS denies all client roles. subscription_id arrives in Phase 1E.3.';