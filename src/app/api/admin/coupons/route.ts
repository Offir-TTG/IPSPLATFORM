import { NextRequest, NextResponse } from 'next/server';
import { COUPON_COLUMNS, couponAdmin, couponDb, readCouponForm } from '@/lib/payments/couponAdmin';

export const dynamic = 'force-dynamic';

/** GET /api/admin/coupons - every coupon, newest first, with how many enrollments used each. */
export async function GET() {
  const me = await couponAdmin();
  if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status });
  const db = couponDb();
  const { data: coupons, error } = await db.from('coupons').select(COUPON_COLUMNS).eq('tenant_id', me.tenantId).order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Uses: enrollments (not cancelled) that got each coupon.
  const uses = new Map<string, number>();
  if (coupons?.length) {
    const { data: rows } = await db
      .from('enrollments')
      .select('discount')
      .eq('tenant_id', me.tenantId)
      .neq('status', 'cancelled')
      .not('discount', 'is', null)
      .filter('discount->>source', 'eq', 'coupon');
    for (const r of rows ?? []) {
      const id = (r as any).discount?.coupon_id;
      if (id) uses.set(id, (uses.get(id) ?? 0) + 1);
    }
  }
  return NextResponse.json((coupons ?? []).map((c: any) => ({ ...c, uses: uses.get(c.id) ?? 0 })));
}

/** POST /api/admin/coupons - a new coupon. */
export async function POST(request: NextRequest) {
  const me = await couponAdmin();
  if (!me.ok) return NextResponse.json({ error: me.error }, { status: me.status });
  const form = readCouponForm(await request.json().catch(() => ({})));
  if (!form.ok) return NextResponse.json({ error: form.error, field: form.field }, { status: 400 });
  const { data, error } = await couponDb()
    .from('coupons')
    .insert({ ...form.row, tenant_id: me.tenantId, created_by: me.userId })
    .select(COUPON_COLUMNS)
    .single();
  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'code_taken', field: 'code' }, { status: 409 });
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ...data, uses: 0 }, { status: 201 });
}
