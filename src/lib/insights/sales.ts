import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getBusinessCurrency } from '@/lib/tenant/currency';

/**
 * The Sales tab: every sale ever, from Keap (the old system, its payments
 * kept in keap_payments) and from IPS (this portal's payments), added up by
 * source, month, product and how it was paid. The two sources stay apart:
 * each row belongs to one of them; the screen adds them up only for totals.
 *
 * Money is what actually came in: a refund lowers the month it went back.
 * Months are in the business's own time zone.
 */
export type SalesRow = [
  source: 0 | 1, // 0 Keap, 1 IPS
  month: number, // year * 12 + month index (0 = January)
  product: number, // index into products[source]
  kind: 0 | 1, // 0 card (online), 1 recorded by hand
  received: number,
  refunded: number,
  payments: number,
];

export interface SalesDataset {
  currency: string;
  /** Product names per source: [keap, ips]. */
  products: [string[], string[]];
  rows: SalesRow[];
  counts: { keapOrders: number; keapPayments: number; ipsPayments: number };
  /** The current month, as year * 12 + month index. */
  now: number;
}

const RECEIVED = ['paid', 'succeeded', 'completed', 'refunded', 'partially_refunded'];
const NO_PRODUCT = 'בלי מוצר';

async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

function monthIn(timezone: string | null | undefined) {
  let fmt: Intl.DateTimeFormat | null = null;
  try { if (timezone) fmt = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit' }); } catch { fmt = null; }
  return (iso: string | null | undefined): number | null => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    if (!fmt) return d.getUTCFullYear() * 12 + d.getUTCMonth();
    const parts = fmt.formatToParts(d);
    const y = Number(parts.find((p) => p.type === 'year')?.value);
    const m = Number(parts.find((p) => p.type === 'month')?.value);
    return y * 12 + (m - 1);
  };
}

export async function buildSalesDataset(db: SupabaseClient, tenantId: string): Promise<SalesDataset> {
  const [currency, tenant, keapOrders, keapPayments, payments, enrollments, products] = await Promise.all([
    getBusinessCurrency(tenantId),
    db.from('tenants').select('timezone').eq('id', tenantId).maybeSingle(),
    all<any>((a, b) => db.from('keap_orders').select('keap_order_id, title, items, product_names').eq('tenant_id', tenantId).order('id').range(a, b)).catch(() => []),
    all<any>((a, b) => db.from('keap_payments').select('keap_order_id, pay_date, amount, pay_status').eq('tenant_id', tenantId).order('id').range(a, b)).catch(() => []),
    all<any>((a, b) => db.from('payments').select('enrollment_id, product_id, amount, refunded_amount, refunded_at, status, paid_at, created_at, payment_method, metadata').eq('tenant_id', tenantId).order('id').range(a, b)),
    all<any>((a, b) => db.from('enrollments').select('id, product_id').eq('tenant_id', tenantId).order('id').range(a, b)),
    all<any>((a, b) => db.from('products').select('id, title').eq('tenant_id', tenantId).order('id').range(a, b)),
  ]);
  const monthOf = monthIn((tenant.data as any)?.timezone);

  const names: [string[], string[]] = [[], []];
  const nameIdx: [Map<string, number>, Map<string, number>] = [new Map(), new Map()];
  const productOf = (source: 0 | 1, name: string) => {
    const n = name.trim() || NO_PRODUCT;
    let i = nameIdx[source].get(n);
    if (i === undefined) { i = names[source].length; names[source].push(n); nameIdx[source].set(n, i); }
    return i;
  };

  const sums = new Map<string, SalesRow>();
  const add = (source: 0 | 1, month: number, product: number, kind: 0 | 1, received: number, refunded: number, count: number) => {
    const key = `${source}|${month}|${product}|${kind}`;
    const row = sums.get(key) ?? [source, month, product, kind, 0, 0, 0];
    row[4] += received; row[5] += refunded; row[6] += count;
    sums.set(key, row);
  };

  // Keap: each payment shared among the order's items by their prices
  // (an order of a program and a book splits its payments the same way).
  const orderShares = new Map<number, [number, number][]>();
  for (const o of keapOrders) {
    const items = (Array.isArray(o.items) ? o.items : []).filter((x: any) => x && x.name);
    const priced = items.map((x: any) => [productOf(0, String(x.name)), Math.max(0, Number(x.price) || 0) * (Number(x.qty) || 1)] as [number, number]);
    const total = priced.reduce((s: number, x: [number, number]) => s + x[1], 0);
    let shares: [number, number][];
    if (total > 0) shares = priced.filter((x: [number, number]) => x[1] > 0).map((x: [number, number]) => [x[0], x[1] / total]);
    else {
      const first = (o.product_names ?? [])[0] ?? items[0]?.name ?? o.title ?? '';
      shares = [[productOf(0, String(first)), 1]];
    }
    orderShares.set(Number(o.keap_order_id), shares);
  }
  for (const p of keapPayments) {
    const month = monthOf(p.pay_date); if (month === null) continue;
    const amount = Number(p.amount) || 0; if (!amount) continue;
    const kind: 0 | 1 = /manual/i.test(String(p.pay_status ?? '')) ? 1 : 0;
    const shares = orderShares.get(Number(p.keap_order_id)) ?? [[productOf(0, NO_PRODUCT), 1]];
    for (const [product, share] of shares) {
      // A refund is its own negative payment in Keap, on the day it went back.
      if (amount < 0) add(0, month, product, kind, 0, -amount * share, 0);
      else add(0, month, product, kind, amount * share, 0, share);
    }
  }

  // IPS: payments received; a refund lowers the month it went back.
  const productTitle = new Map(products.map((p) => [p.id, p.title as string]));
  const enrollmentProduct = new Map(enrollments.map((e) => [e.id, e.product_id as string]));
  let ipsCount = 0;
  for (const p of payments) {
    if (!RECEIVED.includes(p.status)) continue;
    const month = monthOf(p.paid_at || p.metadata?.payment_date || p.created_at); if (month === null) continue;
    const pid = p.product_id || (p.enrollment_id ? enrollmentProduct.get(p.enrollment_id) : null);
    const product = productOf(1, (pid && productTitle.get(pid)) || 'חיוב חד־פעמי');
    const kind: 0 | 1 = p.payment_method && p.payment_method !== 'card' ? 1 : 0;
    add(1, month, product, kind, Number(p.amount) || 0, 0, 1);
    ipsCount++;
    const refunded = Number(p.refunded_amount) || 0;
    if (refunded > 0) add(1, monthOf(p.refunded_at) ?? month, product, kind, 0, refunded, 0);
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  const rows = [...sums.values()].map((r) => [r[0], r[1], r[2], r[3], round(r[4]), round(r[5]), Math.round(r[6])] as SalesRow);
  return {
    currency,
    products: names,
    rows,
    counts: { keapOrders: keapOrders.length, keapPayments: keapPayments.filter((p) => Number(p.amount) > 0).length, ipsPayments: ipsCount },
    now: monthOf(new Date().toISOString()) ?? 0,
  };
}
