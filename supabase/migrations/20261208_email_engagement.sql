-- What happened to an email after it left: delivered, opened, clicked.
-- Resend reports these to /api/webhooks/resend; they are kept on the email's
-- queue row, and the Send log shows them.
--   delivered_at = when the mailbox accepted it
--   opened_at    = first open (approximate: Apple Mail opens emails by itself,
--                  and some apps block the tracking)
--   clicked_at   = first click on a link
--   open_count / click_count = how many times
-- The second part fills these in from the reports already received.
-- Safe to run more than once.

alter table public.email_queue
  add column if not exists delivered_at timestamptz,
  add column if not exists opened_at timestamptz,
  add column if not exists clicked_at timestamptz,
  add column if not exists open_count integer not null default 0,
  add column if not exists click_count integer not null default 0;

create index if not exists email_queue_smtp_message_id_idx on public.email_queue (smtp_message_id) where smtp_message_id is not null;

-- Fill in from the Resend reports already stored.
with ev as (
  select payload->'data'->>'email_id' as email_id, event_type, created_at
  from public.webhook_events
  where source = 'resend'
    and event_type in ('email.delivered', 'email.opened', 'email.clicked')
    and payload->'data'->>'email_id' is not null
), agg as (
  select email_id,
         min(created_at) filter (where event_type = 'email.delivered') as delivered_at,
         min(created_at) filter (where event_type = 'email.opened') as opened_at,
         min(created_at) filter (where event_type = 'email.clicked') as clicked_at,
         count(*) filter (where event_type = 'email.opened') as opens,
         count(*) filter (where event_type = 'email.clicked') as clicks
  from ev
  group by email_id
)
update public.email_queue q
set delivered_at = coalesce(q.delivered_at, agg.delivered_at, agg.opened_at, agg.clicked_at),
    opened_at    = coalesce(q.opened_at, agg.opened_at, agg.clicked_at),
    clicked_at   = coalesce(q.clicked_at, agg.clicked_at),
    open_count   = greatest(q.open_count, agg.opens::int),
    click_count  = greatest(q.click_count, agg.clicks::int)
from agg
where q.smtp_message_id = agg.email_id;

notify pgrst, 'reload schema';
