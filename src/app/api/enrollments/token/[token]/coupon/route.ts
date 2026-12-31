import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { hasPaymentStarted, type ScheduleRow } from '@/lib/payments/dueSchedules';
import { getStripeClient } from '@/lib/payments/getStripeClient';
import {
  checkCoupon,
  discountedAmount,
  normalizeCode,
  readDiscount,
  saleDiscount,
  type CouponRow,
  type Discount,
} from '@/lib/payments/discount';

export const dynamic = 'force-dynamic';

/**
 * POST   /api/enrollments/token/:token/coupon  { code }  apply a coupon code
 * DELETE /api/enrollments/token/:token/coupon            remove it
 *
 * Only before anything is paid. The enrollment keeps one discount: a coupon
 * replaces the sale price (when it is better), and a discount the team gave
 * can't be replaced. The unpaid charges are removed and made again with the
 * new price when the client opens the payment (or picks a plan).
 *
 * NO AUTHENTICATION REQUIRED - uses token validation, like select-plan.
 */

type Enrollment = {
  id: string;
  tenant_id: string;
  product_id: string;
  total_amount: number;
  paid_amount: number | null;
  status: string;
  token_expires_at: string | null;
  payment_waived: boolean | null;
  payment_plan_id: string | null;
  discount: unknown;
};

const fail = (reason: string, status = 400) => NextResponse.json({ error: reason, reason }, { status });

async function load(token: string) {
  const db = createAdminClient();
  const { data: enrollment } = await db
    .from('enrollments')
    .select('id, tenant_id, product_id, total_amount, paid_amount, status, token_expires_at, payment_waived, payment_plan_id, discount')
    .eq('enrollment_token', token)
    .maybeSingle<Enrollment>();
  if (!enrollment) return { error: fail('not_found', 404) };
  if (enrollment.token_expires_at && new Date(enrollment.token_expires_at) < new Date()) return { error: fail('expired_link', 410) };
  if (!['draft', 'pending'].includes(enrollment.status)) return { error: fail('closed') };
  if (enrollment.payment_waived || Number(enrollment.paid_amount || 0) > 0) return { error: fail('paid', 409) };
  if (readDiscount(enrollment.discount)?.source === 'admin') return { error: fail('team_discount', 409) };

  const { data: product } = await db
    .from('products')
    .select('id, price, payment_model, allow_coupons, sale_price, sale_ends_at, sale_label')
    .eq('id', enrollment.product_id)
    .maybeSingle();
  if (!product || ['free', 'external', 'per_session'].includes(product.payment_model) || !(Number(product.price) > 0)) {
    return { error: fail('not_allowed') };
  }
  // The payment page remakes the charges after a code. Without a chosen plan
  // it builds them from the product's own setting, which it can do for these.
  if (!enrollment.payment_plan_id && !['one_time', 'deposit_then_plan', 'subscription'].includes(product.payment_model)) {
    return { error: fail('not_allowed') };
  }
  return { db, enrollment, product };
}

/**
 * Saves the new discount and total, after removing the unpaid charges (and
 * stopping any card payment still open at Stripe). Refuses when a payment has
 * started.
 */
async function save(db: any, enrollment: Enrollment, price: number, discount: Discount | null) {
  const { data: rows, error } = await db.from('payment_schedules').select('*').eq('enrollment_id', enrollment.id);
  if (error) return fail('server', 500);
  const schedules = (rows ?? []) as ScheduleRow[];
  if (hasPaymentStarted(schedules)) return fail('paid', 409);

  const withIntent = schedules.filter((s) => s.stripe_payment_intent_id);
  const withInvoice = schedules.filter((s) => (s as any).stripe_invoice_id);
  if (withIntent.length || withInvoice.length) {
    const { stripe } = await getStripeClient(enrollment.tenant_id);
    for (const s of withIntent) {
      const intent = await stripe.paymentIntents.retrieve(s.stripe_payment_intent_id!);
      if (intent.status === 'succeeded' || intent.status === 'processing') return fail('paid', 409);
      if (intent.status !== 'canceled') await stripe.paymentIntents.cancel(intent.id);
    }
    for (const s of withInvoice) {
      const invoice = await stripe.invoices.retrieve((s as any).stripe_invoice_id).catch(() => null);
      if (invoice?.status === 'paid') return fail('paid', 409);
      if (invoice?.status === 'draft') await stripe.invoices.del(invoice.id).catch(() => null);
      else if (invoice?.status === 'open') await stripe.invoices.voidInvoice(invoice.id).catch(() => null);
    }
  }
  if (schedules.length) {
    const { error: deleteError } = await db.from('payment_schedules').delete().eq('enrollment_id', enrollment.id);
    if (deleteError) return fail('server', 500);
  }

  const total = discountedAmount(price, discount);
  const { error: updateError } = await db
    .from('enrollments')
    .update({
      discount,
      total_amount: total,
      // A 100% discount: nothing left to pay.
      payment_status: total === 0 ? 'paid' : 'pending',
      next_payment_date: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', enrollment.id);
  if (updateError) return fail('server', 500);
  return NextResponse.json({ ok: true, discount, total_amount: total });
}

export async function POST(request: NextRequest, { params }: { params: { token: string } }) {
  try {
    const body = await request.json().catch(() => ({}));
    const code = normalizeCode(body?.code);
    if (!code) return fail('not_found');

    const loaded = await load(params.token);
    if ('error' in loaded) return loaded.error;
    const { db, enrollment, product } = loaded;
    if (!product.allow_coupons) return fail('not_allowed');

    const { data: coupon } = await db
      .from('coupons')
      .select('id, code, discount_type, discount_value, expires_at, max_uses, product_ids, subscription_charges, is_active')
      .eq('tenant_id', enrollment.tenant_id)
      .eq('code', code)
      .maybeSingle<CouponRow>();

    // Uses: other open or finished enrollments with this code.
    let uses = 0;
    if (coupon?.max_uses) {
      const { count } = await db
        .from('enrollments')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', enrollment.tenant_id)
        .filter('discount->>coupon_id', 'eq', coupon.id)
        .neq('status', 'cancelled')
        .neq('id', enrollment.id);
      uses = count ?? 0;
    }

    const check = checkCoupon(coupon ?? null, product, uses);
    if (!check.ok) return fail(check.reason);

    // The sale price is already lower: keep it.
    const price = Number(product.price);
    const sale = saleDiscount(product);
    if (sale && discountedAmount(price, sale) <= discountedAmount(price, check.discount)) return fail('sale_better');
    // A membership free for its first months would never start charging
    // (nothing is set up at enrollment when the total is 0).
    if (check.discount.charges !== null && discountedAmount(price, check.discount) === 0) return fail('not_allowed');

    return await save(db, enrollment, price, check.discount);
  } catch (error: any) {
    console.error('[Coupon] apply failed:', error);
    return fail('server', 500);
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: { token: string } }) {
  try {
    const loaded = await load(params.token);
    if ('error' in loaded) return loaded.error;
    const { db, enrollment, product } = loaded;
    if (readDiscount(enrollment.discount)?.source !== 'coupon') return NextResponse.json({ ok: true, discount: readDiscount(enrollment.discount), total_amount: enrollment.total_amount });
    // Back to the sale price, if it is still on.
    return await save(db, enrollment, Number(product.price), saleDiscount(product));
  } catch (error: any) {
    console.error('[Coupon] remove failed:', error);
    return fail('server', 500);
  }
}
