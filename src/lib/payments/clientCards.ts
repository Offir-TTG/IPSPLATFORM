import type Stripe from 'stripe';
import { createAdminClient } from '@/lib/supabase/server';

/** One saved card of a client, as the admin's charge windows show it. */
export type ClientCard = {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  is_default: boolean;
  customer_id: string;
};

/**
 * The Stripe customers that hold a client's saved cards: the one on the
 * client, plus any an enrollment was given at checkout (older enrollments
 * kept their own).
 */
export async function clientCustomerIds(tenantId: string, userId: string): Promise<string[]> {
  const db = createAdminClient();
  const [{ data: user }, { data: enrollments }] = await Promise.all([
    db.from('users').select('stripe_customer_id').eq('id', userId).eq('tenant_id', tenantId).maybeSingle(),
    db.from('enrollments').select('stripe_customer_id').eq('user_id', userId).eq('tenant_id', tenantId).not('stripe_customer_id', 'is', null),
  ]);
  const ids = new Set<string>();
  if (user?.stripe_customer_id) ids.add(user.stripe_customer_id);
  for (const e of enrollments ?? []) if (e.stripe_customer_id) ids.add(e.stripe_customer_id);
  return [...ids];
}

/** Every saved card of the client, the default one first. */
export async function listClientCards(stripe: Stripe, customerIds: string[]): Promise<ClientCard[]> {
  const cards: ClientCard[] = [];
  const seen = new Set<string>();
  for (const customerId of customerIds) {
    const customer = await stripe.customers.retrieve(customerId).catch(() => null);
    if (!customer || customer.deleted) continue;
    const fromSettings = customer.invoice_settings?.default_payment_method;
    const defaultId = typeof fromSettings === 'string' ? fromSettings : fromSettings?.id ?? null;
    const list = await stripe.paymentMethods.list({ customer: customerId, type: 'card' }).catch(() => null);
    for (const pm of list?.data ?? []) {
      // The same card saved twice (same fingerprint) shows once.
      const key = pm.card?.fingerprint ?? pm.id;
      if (seen.has(key)) continue;
      seen.add(key);
      cards.push({
        id: pm.id,
        brand: pm.card?.brand ?? 'card',
        last4: pm.card?.last4 ?? '••••',
        exp_month: pm.card?.exp_month ?? 0,
        exp_year: pm.card?.exp_year ?? 0,
        is_default: pm.id === defaultId,
        customer_id: customerId,
      });
    }
  }
  // Exactly one default: the first customer's default, else the first card.
  let found = false;
  for (const c of cards) {
    if (c.is_default && !found) found = true;
    else c.is_default = false;
  }
  if (!found && cards[0]) cards[0].is_default = true;
  return cards.sort((a, b) => Number(b.is_default) - Number(a.is_default));
}

/** Currencies Stripe takes in whole units (no cents). */
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

/** An amount in the currency's smallest unit, as Stripe expects it. */
export function toMinorUnits(amount: number, currency: string): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? Math.round(amount) : Math.round(amount * 100);
}
