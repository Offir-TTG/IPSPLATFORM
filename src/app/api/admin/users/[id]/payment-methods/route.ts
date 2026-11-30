/**
 * GET /api/admin/users/[id]/payment-methods
 *
 * The client's saved cards and the business currency, for the admin's
 * "Charge a card" window.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getStripeClient } from '@/lib/payments/getStripeClient';
import { clientCustomerIds, listClientCards } from '@/lib/payments/clientCards';
import { getBusinessCurrency } from '@/lib/tenant/currency';

export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createClient();
    const { id: userId } = await params;

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: admin } = await supabase.from('users').select('role, tenant_id').eq('id', user.id).single();
    if (!admin || !['admin', 'super_admin'].includes(admin.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const currency = await getBusinessCurrency(admin.tenant_id);
    const customerIds = await clientCustomerIds(admin.tenant_id, userId);
    if (customerIds.length === 0) return NextResponse.json({ cards: [], currency });

    const { stripe } = await getStripeClient(admin.tenant_id);
    const cards = await listClientCards(stripe, customerIds);
    return NextResponse.json({
      cards: cards.map(({ customer_id: _c, ...card }) => card),
      currency,
    });
  } catch (error) {
    console.error('[Client cards] Error:', error);
    return NextResponse.json({ error: "The client's cards couldn't be loaded" }, { status: 500 });
  }
}
