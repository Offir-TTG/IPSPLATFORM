import type Stripe from 'stripe';

/**
 * Stripe's fee on a payment, read from the charge's balance transaction.
 * Read-only: nothing in Stripe is changed.
 *
 * Saved on the payment as stripe_fee (+ stripe_fee_currency) so the money
 * screens can show fee and net. Filled by the webhook when a charge succeeds
 * and by the fill-stripe-fees cron for anything it missed.
 */

/** Currencies with no cents: Stripe counts them in whole units. */
const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);

export type FeeLookup =
  | { ok: true; fee: number; currency: string }
  /** The charge isn't in this Stripe account (a sandbox payment read by the live account, or the other way). */
  | { ok: false; missing: true }
  /** Not ready yet (no balance transaction) or Stripe didn't answer: try again later. */
  | { ok: false; missing: false; error: string };

type PaymentRef = {
  stripe_payment_intent_id?: string | null;
  stripe_invoice_id?: string | null;
  metadata?: Record<string, any> | null;
};

function fromCharge(charge: Stripe.Charge | string | null | undefined): FeeLookup {
  if (!charge || typeof charge === 'string') return { ok: false, missing: false, error: 'no charge' };
  const bt = charge.balance_transaction;
  if (!bt || typeof bt === 'string') return { ok: false, missing: false, error: 'balance transaction not ready' };
  const cur = String(bt.currency || '').toLowerCase();
  return { ok: true, fee: ZERO_DECIMAL.has(cur) ? bt.fee : bt.fee / 100, currency: cur };
}

export async function lookupStripeFee(stripe: Stripe, p: PaymentRef): Promise<FeeLookup> {
  try {
    const chargeId = p.metadata?.charge_id as string | undefined;
    if (chargeId) {
      return fromCharge(await stripe.charges.retrieve(chargeId, { expand: ['balance_transaction'] }));
    }
    if (p.stripe_payment_intent_id) {
      const pi = await stripe.paymentIntents.retrieve(p.stripe_payment_intent_id, { expand: ['latest_charge.balance_transaction'] });
      return fromCharge(pi.latest_charge as Stripe.Charge | null);
    }
    if (p.stripe_invoice_id) {
      const inv = await stripe.invoices.retrieve(p.stripe_invoice_id, { expand: ['charge.balance_transaction'] });
      return fromCharge(inv.charge as Stripe.Charge | null);
    }
    return { ok: false, missing: true };
  } catch (e: any) {
    if (e?.code === 'resource_missing' || e?.statusCode === 404) return { ok: false, missing: true };
    return { ok: false, missing: false, error: e?.message ?? String(e) };
  }
}

/**
 * Fills the fee on payments that don't have one yet. `match` narrows it to
 * one charge (the webhook); without it, the oldest-first batch of missing
 * ones (the cron). Never throws: a fee is extra information, not part of
 * taking the payment.
 */
export async function fillStripeFees(
  db: any,
  stripe: Stripe,
  opts: { tenantId?: string; intentId?: string; invoiceId?: string; limit?: number } = {},
): Promise<{ filled: number; notInAccount: number; pending: number }> {
  const out = { filled: 0, notInAccount: 0, pending: 0 };
  try {
    let q = db
      .from('payments')
      .select('id, stripe_payment_intent_id, stripe_invoice_id, metadata')
      .is('stripe_fee', null)
      .is('stripe_fee_currency', null)
      .in('status', ['paid', 'succeeded', 'completed', 'refunded', 'partially_refunded']);
    if (opts.tenantId) q = q.eq('tenant_id', opts.tenantId);
    if (opts.intentId) q = q.eq('stripe_payment_intent_id', opts.intentId);
    if (opts.invoiceId) q = q.eq('stripe_invoice_id', opts.invoiceId);
    const { data, error } = await q.order('created_at', { ascending: true }).limit(opts.limit ?? 50);
    if (error) {
      // Before the stripe_fee column exists this fails; nothing to do yet.
      console.warn('[stripe-fees] could not read payments:', error.message);
      return out;
    }
    for (const p of data ?? []) {
      // Paid by hand (bank transfer, cash): no Stripe fee.
      if (!p.stripe_payment_intent_id && !p.stripe_invoice_id && !p.metadata?.charge_id) {
        await db.from('payments').update({ stripe_fee: 0, stripe_fee_currency: 'none' }).eq('id', p.id);
        out.notInAccount++;
        continue;
      }
      const r = await lookupStripeFee(stripe, p);
      if (r.ok) {
        await db.from('payments').update({ stripe_fee: r.fee, stripe_fee_currency: r.currency }).eq('id', p.id);
        out.filled++;
      } else if (r.missing) {
        // Not in this account: don't ask again (the other account's lookup fills it).
        if (!opts.intentId && !opts.invoiceId) await db.from('payments').update({ stripe_fee_currency: 'none' }).eq('id', p.id);
        out.notInAccount++;
      } else {
        out.pending++;
      }
    }
  } catch (e: any) {
    console.error('[stripe-fees] failed:', e?.message ?? e);
  }
  return out;
}
