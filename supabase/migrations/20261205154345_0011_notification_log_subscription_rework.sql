-- 0011: notification_log subscription rework (V4; spec V4 section 07).
-- Finalises the Web Push delivery model deferred from Phase 1E.2 (0006).

-- 1. subscription_id: NN with referential integrity, owner-consistent with
--    the recipient via composite FK (subscription_id, recipient_id) ->
--    push_subscriptions(subscription_id, user_id): a notification row can
--    only reference a subscription OWNED by its recipient, in the same
--    department (recipient's composite department FK from 0006 remains).
alter table public.notification_log
  add column subscription_id uuid not null;

alter table public.notification_log
  add constraint notification_log_fk_subscription_owner
    foreign key (subscription_id, recipient_id)
    references public.push_subscriptions (subscription_id, user_id)
    on delete restrict;

-- 2. Per-subscription deduplication: at most one row per subscription,
--    attendance date and notification type (V4 section 07). Replaces the
--    interim recipient-based key. Multiple subscriptions of one employee
--    receive independent rows (per-device delivery).
alter table public.notification_log
  drop constraint notification_log_dedup_uq;

alter table public.notification_log
  add constraint notification_log_dedup_uq
  unique (subscription_id, date, notification_type);

-- 3. provider_id already removed in 0006 (OD-3); no further email-era
--    dependencies remain.

-- 4. Valid delivery-state transitions (documented; enforcement in the
--    trusted delivery worker, Phase 4 - a CHECK cannot express transitions):
--       queued  -> sending                       (claim by worker)
--       sending -> sent | failed | skipped
--       failed  -> sending                       (bounded retry, attempts+1)
--       sent    -> (terminal)
--       skipped -> (terminal: recipient responded / inactive / invalid endpoint)
--    Transitions NOT allowed: any -> queued; sent -> anything; skipped ->
--    anything. Stale 'sending' claims (crashed worker) are recoverable via
--    the (date, delivery_state, updated_at) index claim-sweep (documented
--    in the 0006 delivery index; worker requirement).
--
--    Retry / concurrent-worker requirements (Phase 4, not implemented):
--     * Atomic claim: UPDATE ... SET delivery_state = 'sending',
--       updated_at = now() WHERE notification_id = $1 AND
--       delivery_state IN ('queued','failed') - zero-row result means
--       another worker claimed it (dedup of workers).
--     * Bounded retries: attempts counter with max (e.g. 3) and backoff;
--       exhausted -> 'failed' terminal for the day.
--     * Recheck before send: recipient still pending (follow-up), profile
--       active, department active, subscription still active.
--     * Invalid endpoint (410/404 from push service): subscription
--       deactivated (is_active = false), log row 'skipped'.
--     * Push delivery is best-effort (V4 section 09): not exactly once.

-- 5. Drop the interim recipient-scoped department note: the recipient
--    composite FK (0006) plus the subscription-owner FK above jointly
--    guarantee department/recipient/subscription consistency (the
--    subscription owner IS the recipient; the recipient IS department-bound
--    via notification_log_fk_recipient).

comment on table public.notification_log is 'Web Push delivery tracking and deduplication per subscription/date/type. Server-only access; delivery worker in Phase 4.';
comment on constraint notification_log_dedup_uq on public.notification_log is 'Per-device deduplication: one notification row per subscription, date and type.';