/**
 * Building an enrollment's charges with its discount (see discount.ts).
 * Without a discount these give exactly what the callers did before.
 */
import { discountedTotal, type Discount } from './discount';
import { planSubscriptionAmount } from './paymentEngine';

/**
 * The total to build the charges from.
 * - A membership: today's product price (a scheduled change may have moved
 *   it), undiscounted: each charge is discounted on its own.
 * - Any other plan: the enrollment's total, after the discount.
 */
export function planTotal(planType: string | undefined, enrollmentTotal: number, currentPrice: number, discount: Discount | null): number {
  if (planType === 'subscription') {
    if (currentPrice > 0) return currentPrice;
    return discount && discount.original_amount > 0 ? discount.original_amount : enrollmentTotal;
  }
  return discount ? discountedTotal(enrollmentTotal, discount) : enrollmentTotal;
}

/**
 * After a discounted membership's first charge is made: its total is that
 * charge, and its own price is the full price, so renewals start from the full
 * price and are discounted only while the discount lasts. Nothing for other
 * plans or without a discount.
 */
export async function saveDiscountedMembership(
  db: any,
  enrollmentId: string,
  plan: { id?: string | null; plan_type?: string } | null,
  base: number,
  schedules: { amount: number }[],
  discount: Discount | null,
): Promise<void> {
  if (!discount || plan?.plan_type !== 'subscription' || !schedules.length) return;
  const full = planSubscriptionAmount(plan) ?? base;
  await db
    .from('enrollments')
    .update({
      total_amount: schedules[0].amount,
      subscription_price: { amount: full, plan_id: plan.id ?? null, set_at: new Date().toISOString().slice(0, 10) },
    })
    .eq('id', enrollmentId);
}
