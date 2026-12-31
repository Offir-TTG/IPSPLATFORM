/**
 * Discounts. An enrollment keeps the one discount it got (enrollments.discount):
 *   - 'admin':  given by the team in the New enrollment wizard. It wins.
 *   - 'sale':   the product's sale price, for enrollments made before its end date.
 *   - 'coupon': a code the client typed in the payment step.
 * Discounts never stack. For a one-time, deposit or installments plan the
 * enrollment's total is the discounted price, and the charges are worked out
 * from it as before. For a membership each charge is discounted on its own:
 * every charge, or only the first N (`charges`).
 */

export type DiscountSource = 'admin' | 'sale' | 'coupon';
export type DiscountType = 'percent' | 'amount';

export interface Discount {
  source: DiscountSource;
  type: DiscountType;
  value: number;
  /** The price before the discount. */
  original_amount: number;
  /** Memberships: discount the first N charges; null = every charge. */
  charges: number | null;
  /** Shown to the client, e.g. the sale's name or the coupon code. */
  label?: string | null;
  /** Why the team gave it (admin only, not shown to the client). */
  reason?: string | null;
  coupon_id?: string | null;
  code?: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A stored discount, or null when there is none or it is broken. */
export function readDiscount(value: unknown): Discount | null {
  const v = value as Partial<Discount> | null;
  if (!v || typeof v !== 'object') return null;
  const amount = Number(v.value);
  if (!['admin', 'sale', 'coupon'].includes(String(v.source))) return null;
  if (v.type !== 'percent' && v.type !== 'amount') return null;
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const charges = v.charges === null || v.charges === undefined ? null : Math.floor(Number(v.charges));
  return {
    source: v.source as DiscountSource,
    type: v.type,
    value: v.type === 'percent' ? Math.min(100, amount) : round2(amount),
    original_amount: round2(Number(v.original_amount) || 0),
    charges: charges && charges > 0 ? charges : null,
    label: v.label ?? null,
    reason: v.reason ?? null,
    coupon_id: v.coupon_id ?? null,
    code: v.code ?? null,
  };
}

/** An amount after the discount (never below zero). */
export function discountedAmount(amount: number, discount: Discount | null): number {
  const base = Number(amount) || 0;
  if (!discount || base <= 0) return round2(base);
  const off = discount.type === 'percent' ? (base * discount.value) / 100 : discount.value;
  return Math.max(0, round2(base - off));
}

/** A membership charge: discounted when it is one of the charges the discount covers. */
export function chargeAmount(amount: number, discount: Discount | null, paymentNumber: number): number {
  if (!discount || (discount.charges !== null && paymentNumber > discount.charges)) return round2(Number(amount) || 0);
  return discountedAmount(amount, discount);
}

/** The total of a one-time, deposit or installments enrollment with this discount. */
export function discountedTotal(enrollmentTotal: number, discount: Discount | null): number {
  if (!discount || !(discount.original_amount > 0)) return round2(Number(enrollmentTotal) || 0);
  return discountedAmount(discount.original_amount, discount);
}

/** Today, YYYY-MM-DD. */
const today = () => new Date().toISOString().slice(0, 10);

export interface SaleFields {
  price?: number | null;
  sale_price?: number | null;
  sale_ends_at?: string | null;
  sale_label?: string | null;
}

/** The product's sale, when it is on today and lower than the price. */
export function activeSale(product: SaleFields | null | undefined): { price: number; endsAt: string | null; label: string | null } | null {
  if (!product) return null;
  const price = Number(product.price);
  const sale = Number(product.sale_price);
  if (!(price > 0) || !(sale > 0) || sale >= price) return null;
  const ends = product.sale_ends_at ? String(product.sale_ends_at).slice(0, 10) : null;
  if (ends && ends < today()) return null;
  return { price: round2(sale), endsAt: ends, label: product.sale_label?.trim() || null };
}

/** The sale as an enrollment's discount (every charge). */
export function saleDiscount(product: SaleFields | null | undefined): Discount | null {
  const sale = activeSale(product);
  if (!sale) return null;
  const price = round2(Number(product!.price));
  return { source: 'sale', type: 'amount', value: round2(price - sale.price), original_amount: price, charges: null, label: sale.label };
}

/** The discount the team typed in the New enrollment wizard, or null / an error. */
export function adminDiscount(input: unknown, price: number): Discount | null | { error: string } {
  const v = input as { type?: string; value?: unknown; reason?: unknown } | null;
  if (!v || v.value === undefined || v.value === null || v.value === '') return null;
  const value = Number(v.value);
  if (v.type !== 'percent' && v.type !== 'amount') return { error: 'Choose a percent or an amount' };
  if (!Number.isFinite(value) || value <= 0) return { error: 'The discount must be more than 0' };
  if (v.type === 'percent' && value > 100) return { error: 'A percent discount can be at most 100' };
  if (v.type === 'amount' && price > 0 && value > price) return { error: 'The discount is more than the price' };
  const reason = typeof v.reason === 'string' ? v.reason.trim().slice(0, 200) : '';
  return { source: 'admin', type: v.type, value: v.type === 'percent' ? value : round2(value), original_amount: round2(price), charges: null, reason: reason || null };
}

export interface CouponRow {
  id: string;
  code: string;
  discount_type: DiscountType;
  discount_value: number;
  expires_at: string | null;
  max_uses: number | null;
  product_ids: string[] | null;
  subscription_charges: number | null;
  is_active: boolean;
}

export type CouponCheck =
  | { ok: true; discount: Discount }
  | { ok: false; reason: 'not_found' | 'inactive' | 'expired' | 'used_up' | 'wrong_product' | 'not_allowed' };

/** Is this coupon good for this product now? `uses`: enrollments already using it. */
export function checkCoupon(
  coupon: CouponRow | null,
  product: { id: string; price?: number | null; allow_coupons?: boolean | null },
  uses: number,
): CouponCheck {
  if (!product.allow_coupons) return { ok: false, reason: 'not_allowed' };
  if (!coupon) return { ok: false, reason: 'not_found' };
  if (!coupon.is_active) return { ok: false, reason: 'inactive' };
  if (coupon.expires_at && String(coupon.expires_at).slice(0, 10) < today()) return { ok: false, reason: 'expired' };
  if (coupon.max_uses !== null && coupon.max_uses !== undefined && uses >= coupon.max_uses) return { ok: false, reason: 'used_up' };
  if (coupon.product_ids && coupon.product_ids.length > 0 && !coupon.product_ids.includes(product.id)) return { ok: false, reason: 'wrong_product' };
  return {
    ok: true,
    discount: {
      source: 'coupon',
      type: coupon.discount_type,
      value: Number(coupon.discount_value),
      original_amount: round2(Number(product.price) || 0),
      charges: coupon.subscription_charges ?? null,
      label: coupon.code,
      coupon_id: coupon.id,
      code: coupon.code,
    },
  };
}

/** A coupon code as stored and compared: trimmed, upper case. */
export function normalizeCode(code: unknown): string {
  return String(code ?? '').trim().toUpperCase().slice(0, 40);
}

/**
 * A product's sale and coupon settings as saved from the product wizard. Only
 * the fields sent are returned, so a save that doesn't send them keeps them.
 * Free, paid-outside and pay-per-session products never get them.
 */
export function productDiscountColumns(body: Record<string, any>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const none = ['free', 'external', 'per_session'].includes(body.payment_model);
  if ('sale_price' in body) {
    const sale = Number(body.sale_price);
    const price = Number(body.price);
    out.sale_price = !none && sale > 0 && (!(price > 0) || sale < price) ? round2(sale) : null;
  }
  if ('sale_ends_at' in body) {
    const ends = typeof body.sale_ends_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.sale_ends_at) ? body.sale_ends_at.slice(0, 10) : null;
    out.sale_ends_at = none ? null : ends;
  }
  if ('sale_label' in body) {
    const label = typeof body.sale_label === 'string' ? body.sale_label.trim().slice(0, 60) : '';
    out.sale_label = none || !label ? null : label;
  }
  if ('allow_coupons' in body) out.allow_coupons = !none && !!body.allow_coupons;
  // No sale price: no end date or name either.
  if (out.sale_price === null) {
    out.sale_ends_at = null;
    out.sale_label = null;
  }
  return out;
}
