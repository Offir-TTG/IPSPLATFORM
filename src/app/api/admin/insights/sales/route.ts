import { NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { buildSalesDataset } from '@/lib/insights/sales';

export const dynamic = 'force-dynamic';

/** GET /api/admin/insights/sales: all sales, Keap and IPS apart, for the Sales tab (admins only). */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { data: me } = await supabase.from('users').select('role, tenant_id').eq('id', user.id).single();
  if (!me || !['admin', 'super_admin'].includes(me.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  try {
    const data = await buildSalesDataset(createAdminClient(), me.tenant_id);
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: any) {
    console.error('[insights/sales] failed:', err?.message ?? err);
    return NextResponse.json({ error: 'The data could not be loaded' }, { status: 500 });
  }
}
