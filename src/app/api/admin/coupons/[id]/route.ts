import { NextRequest, NextResponse } from 'next/server';
import { COUPON_COLUMNS, couponAdmin, couponDb, readCouponForm } from '@/lib/payments/couponAdmin';

export const dynamic = 'force-dynamic';

/**
 * PUT    /api/admin/coupons/:id - change a coupon. Enrollments that already
 *        used it keep the discount they got.
 * DELETE /api/admin/coupons/:id - delete it. The same: given discounts stay.
 */
export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  const me = await couponAdmin();
  if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status });
  const form = readCouponForm(await request.json().catch(() => ({})));
  if (!form.ok) return NextResponse.json({ error: form.error, field: form.field }, { status: 400 });
  const { data, error } = await couponDb()
    .from('coupons')
    .update({ ...form.row, updated_at: new Date().toISOString() })
    .eq('id', params.id)
    .eq('tenant_id', me.tenantId)
    .select(COUPON_COLUMNS)
    .maybeSingle();
  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'code_taken', field: 'code' }, { status: 409 });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(data);
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const me = await couponAdmin();
  if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status });
  const { error } = await couponDb().from('coupons').delete().eq('id', params.id).eq('tenant_id', me.tenantId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
