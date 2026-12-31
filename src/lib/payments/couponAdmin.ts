/**
 * Coupons in the admin: who may manage them, and reading a coupon from the
 * form. The coupons table has no policies, so the server reads and writes it
 * with the service role after checking the user is an admin.
 */
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { normalizeCode } from './discount';

export async function couponAdmin(): Promise<{ ok: true; tenantId: string; userId: string } | { ok: false; status: number; error: string }> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, status: 401, error: 'Unauthorized' };
  const { data: me } = await supabase.from('users').select('role, tenant_id').eq('id', user.id).single();
  if (!me || !['admin', 'super_admin'].includes(me.role)) return { ok: false, status: 403, error: 'Forbidden' };
  return { ok: true, tenantId: me.tenant_id, userId: user.id };
}

export const couponDb = () => createAdminClient();

export const COUPON_COLUMNS = 'id, code, discount_type, discount_value, expires_at, max_uses, product_ids, subscription_charges, is_active, created_at';

/** The coupon fields from the form, or a reason it can't be saved. */
export function readCouponForm(body: any): { ok: true; row: Record<string, unknown> } | { ok: false; field: string; error: string } {
  const code = normalizeCode(body?.code);
  if (!code) return { ok: false, field: 'code', error: 'code_required' };
  if (!/^[A-Z0-9_-]{2,40}$/.test(code)) return { ok: false, field: 'code', error: 'code_format' };
  const type = body?.discount_type === 'amount' ? 'amount' : body?.discount_type === 'percent' ? 'percent' : null;
  if (!type) return { ok: false, field: 'discount_value', error: 'type_required' };
  const value = Number(body?.discount_value);
  if (!Number.isFinite(value) || value <= 0) return { ok: false, field: 'discount_value', error: 'value_required' };
  if (type === 'percent' && value > 100) return { ok: false, field: 'discount_value', error: 'percent_max' };
  const expires = typeof body?.expires_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(body.expires_at) ? body.expires_at.slice(0, 10) : null;
  const maxUses = body?.max_uses === null || body?.max_uses === undefined || body?.max_uses === '' ? null : Math.floor(Number(body.max_uses));
  if (maxUses !== null && !(maxUses > 0)) return { ok: false, field: 'max_uses', error: 'max_uses' };
  const charges =
    body?.subscription_charges === null || body?.subscription_charges === undefined || body?.subscription_charges === ''
      ? null
      : Math.floor(Number(body.subscription_charges));
  if (charges !== null && !(charges > 0)) return { ok: false, field: 'subscription_charges', error: 'charges' };
  const products = Array.isArray(body?.product_ids)
    ? body.product_ids.filter((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))
    : [];
  return {
    ok: true,
    row: {
      code,
      discount_type: type,
      discount_value: type === 'amount' ? Math.round(value * 100) / 100 : value,
      expires_at: expires,
      max_uses: maxUses,
      subscription_charges: charges,
      product_ids: products.length ? products : null,
      is_active: body?.is_active !== false,
    },
  };
}
