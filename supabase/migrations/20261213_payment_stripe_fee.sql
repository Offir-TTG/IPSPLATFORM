-- Stripe's fee on each payment, so the money screens can show fee and net.
--
-- stripe_fee:          the fee Stripe took, in stripe_fee_currency (the
--                      account's payout currency, usually the same as the
--                      payment's). Empty until it's read from Stripe.
-- stripe_fee_currency: 'usd' etc. 'none' = the charge wasn't found in the
--                      Stripe account that looked (a sandbox payment read by
--                      the live portal), so it isn't looked up again.
--
-- Filled by the Stripe webhook when a charge succeeds, and by the hourly
-- fill-stripe-fees cron for anything missed. Safe to run twice.

alter table public.payments add column if not exists stripe_fee numeric(12, 2);
alter table public.payments add column if not exists stripe_fee_currency text;

create index if not exists payments_fee_missing_idx
  on public.payments (created_at)
  where stripe_fee is null and stripe_fee_currency is null;
