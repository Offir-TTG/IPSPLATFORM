import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { getCurrentTenant } from '@/lib/tenant/detection';
import { upcomingForBuyers } from '@/lib/payments/subscriptionPrice';
import { discountedTotal, saleDiscount } from '@/lib/payments/discount';

export const dynamic = 'force-dynamic';

/**
 * GET /api/public/enroll/preview?product_id=…
 *
 * What the enrollment wizard needs to show a product before any enrollment
 * exists: a visitor on the product link sees the details step, and the
 * enrollment is created only when they press Continue (POST /api/public/enroll
 * with their details). Same shape as wizard-status, with no enrollment id.
 */
export async function GET(request: NextRequest) {
  const productId = request.nextUrl.searchParams.get('product_id');
  if (!productId || !/^[0-9a-f-]{36}$/i.test(productId)) {
    return NextResponse.json({ error: 'product_id is required' }, { status: 400 });
  }
  const tenant = await getCurrentTenant(request);
  if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });

  const db = createAdminClient();
  const { data: product } = await db
    .from('products')
    .select('id, title, type, price, currency, payment_model, payment_plan, requires_signature, signature_template_id, alternative_payment_plan_ids, metadata, sale_price, sale_ends_at, sale_label, allow_coupons')
    .eq('id', productId)
    .eq('tenant_id', tenant.id)
    .eq('is_active', true)
    .maybeSingle();
  // Paid outside the portal: no public enrollment, the admin enrolls these clients.
  if (!product || product.payment_model === 'external') return NextResponse.json({ error: 'Product not found or inactive' }, { status: 404 });

  const listPrice = product.payment_model === 'free' ? 0 : Number(product.price) || 0;
  // The sale price, while it is on (the enrollment gets the same).
  const discount = listPrice > 0 ? saleDiscount(product as any) : null;
  const total = discountedTotal(listPrice, discount);
  return NextResponse.json({
    preview: true,
    id: null,
    user_id: null,
    product_id: product.id,
    product_name: product.title,
    product_type: product.type,
    total_amount: total,
    discount,
    coupons_allowed: !!(product as any).allow_coupons && listPrice > 0,
    currency: product.currency || 'USD',
    requires_signature: product.requires_signature,
    signature_template_id: product.signature_template_id,
    signature_status: 'pending',
    docusign_envelope_id: null,
    user_profile_complete: false,
    payment_required: product.payment_model !== 'free' && total > 0,
    payment_complete: false,
    per_session: product.payment_model === 'per_session',
    enrollment_status: 'draft',
    payment_status: 'pending',
    wizard_profile_data: {},
    alternative_payment_plan_ids: product.alternative_payment_plan_ids || [],
    payment_plan_id: null,
    payment_start_date: null,
    upcoming_price: (await upcomingForBuyers(db, [product as any])).get(product.id) ?? null,
    product_image_url: (product as any).metadata?.image_url ?? null,
    installments: product.payment_model === 'deposit_then_plan',
  });
}
