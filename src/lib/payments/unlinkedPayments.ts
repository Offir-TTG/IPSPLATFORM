/**
 * Payments with no plan behind them (a card charged from "Charge a card", or
 * an off-schedule payment not linked to an enrollment) have no
 * payment_schedules row. Lists that are built from schedules show them with
 * this id prefix, so actions such as refund know to look in payments.
 */
export const UNLINKED_PREFIX = 'payment-';

export const unlinkedRowId = (paymentId: string) => `${UNLINKED_PREFIX}${paymentId}`;

/** The payment id behind a list row id, or null when the row is a schedule. */
export const unlinkedPaymentId = (rowId: string) => (rowId.startsWith(UNLINKED_PREFIX) ? rowId.slice(UNLINKED_PREFIX.length) : null);

/** What the client and admin see as the payment's name. */
export const unlinkedTitle = (metadata: any, fallback: string) => metadata?.description || metadata?.notes || fallback;

export type UnlinkedPaid = {
  id: string;
  user_id: string | null;
  amount: number;
  refunded: number;
  currency: string;
  status: string;
  /** When the money came in: charge time, else the date typed in, else when recorded. */
  at: string;
  title: string;
  /** 'card_charge' (Charge a card) or 'manual' (recorded by hand). */
  kind: 'card_charge' | 'manual';
};

/**
 * Money received with no plan behind it, for totals that are otherwise built
 * from schedules (which these payments don't have). Includes refunded ones,
 * like a paid schedule that was later refunded; refunds are in `refunded`.
 * Pass any client that may read payments for the tenant.
 */
export async function loadUnlinkedPaid(
  db: { from: (t: string) => any },
  tenantId: string,
  opts: { from?: Date; to?: Date; userIds?: string[] } = {},
): Promise<UnlinkedPaid[]> {
  let q = db
    .from('payments')
    .select('id, user_id, amount, refunded_amount, currency, status, paid_at, created_at, metadata')
    .eq('tenant_id', tenantId)
    .is('enrollment_id', null)
    .is('payment_schedule_id', null)
    .in('status', ['paid', 'succeeded', 'completed', 'refunded', 'partially_refunded']);
  if (opts.userIds) q = q.in('user_id', opts.userIds.length ? opts.userIds : ['00000000-0000-0000-0000-000000000000']);
  const { data, error } = await q;
  if (error) {
    console.error('[unlinked payments] load failed:', error.message);
    return [];
  }
  return (data ?? [])
    .map((p: any) => ({
      id: p.id,
      user_id: p.user_id ?? null,
      amount: Number(p.amount) || 0,
      refunded: Number(p.refunded_amount) || 0,
      currency: p.currency || 'USD',
      status: p.status,
      at: p.paid_at || p.metadata?.payment_date || p.created_at,
      title: unlinkedTitle(p.metadata, ''),
      kind: p.metadata?.payment_type === 'admin_card_charge' ? ('card_charge' as const) : ('manual' as const),
    }))
    .filter((p: UnlinkedPaid) => {
      const t = new Date(p.at).getTime();
      return (!opts.from || t >= opts.from.getTime()) && (!opts.to || t < opts.to.getTime());
    });
}
