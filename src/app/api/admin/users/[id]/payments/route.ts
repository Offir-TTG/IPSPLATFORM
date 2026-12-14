import { NextRequest, NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { unlinkedTitle } from '@/lib/payments/unlinkedPayments';

export const dynamic = 'force-dynamic';

// GET /api/admin/users/[id]/payments
//   ?up_page=1&up_per_page=20&hist_page=1&hist_per_page=20
//
// Two sections, each paginated independently:
//   upcoming: payment_schedules with non-terminal status (still owed),
//             newest scheduled date first; overdue flag for past-due rows.
//   history:  payments rows (actual settled transactions), most recent first.
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const supabase = await createClient();

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: callerRow } = await supabase
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single();

    if (!callerRow || !['admin', 'super_admin'].includes(callerRow.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const upPage = Math.max(1, parseInt(searchParams.get('up_page') || '1', 10));
    const upPer = Math.min(100, Math.max(1, parseInt(searchParams.get('up_per_page') || '20', 10)));
    const histPage = Math.max(1, parseInt(searchParams.get('hist_page') || '1', 10));
    const histPer = Math.min(100, Math.max(1, parseInt(searchParams.get('hist_per_page') || '20', 10)));

    const adminClient = createAdminClient();

    const { data: enrollments, error: enrErr } = await adminClient
      .from('enrollments')
      .select('id, product:products ( title )')
      .eq('user_id', params.id);

    if (enrErr) {
      console.error('enrollments lookup failed:', enrErr);
      return NextResponse.json({ error: 'Failed to load payments' }, { status: 500 });
    }

    const enrollmentIds = (enrollments ?? []).map((e: any) => e.id);
    const productTitleByEnrollment = new Map<string, string>(
      (enrollments ?? []).map((e: any) => [e.id, e.product?.title ?? '']),
    );

    const upFrom = (upPage - 1) * upPer;
    const upTo = upFrom + upPer - 1;
    const histFrom = (histPage - 1) * histPer;
    const histTo = histFrom + histPer - 1;

    // History also holds the client's payments with no enrollment behind them
    // (e.g. a card charged from "Charge a card" without linking it).
    const UUID_RE = /^[0-9a-f-]{36}$/i;
    if (!UUID_RE.test(params.id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const unlinked = `and(user_id.eq.${params.id},enrollment_id.is.null)`;
    const historyFilter = enrollmentIds.length ? `enrollment_id.in.(${enrollmentIds.join(',')}),${unlinked}` : unlinked;

    const [
      { data: upcomingRaw, count: upcomingTotal },
      { data: historyRaw, count: historyTotal },
    ] = await Promise.all([
      enrollmentIds.length === 0
        ? Promise.resolve({ data: [] as any[], count: 0 })
        : adminClient
        .from('payment_schedules')
        .select(
          'id, enrollment_id, amount, currency, scheduled_date, status, payment_type, payment_number, retry_count, next_retry_date',
          { count: 'exact' },
        )
        .in('enrollment_id', enrollmentIds)
        .in('status', ['pending', 'processing', 'failed', 'paused', 'adjusted'])
        .order('scheduled_date', { ascending: true })
        .range(upFrom, upTo),
      adminClient
        .from('payments')
        .select(
          'id, enrollment_id, amount, currency, status, payment_type, paid_at, created_at, refunded_amount, stripe_payment_intent_id, metadata',
          { count: 'exact' },
        )
        .or(historyFilter)
        .order('created_at', { ascending: false })
        .range(histFrom, histTo),
    ]);

    const now = Date.now();
    const upcomingRows = (upcomingRaw ?? []).map((p: any) => ({
      ...p,
      product_title: productTitleByEnrollment.get(p.enrollment_id) ?? '',
      is_overdue: p.status === 'pending' && new Date(p.scheduled_date).getTime() < now,
    }));

    // Stripe's fee per payment, read on its own so the list still loads
    // before the stripe_fee column exists.
    const feeById = new Map<string, number | null>();
    const histIds = (historyRaw ?? []).map((p: any) => p.id);
    if (histIds.length) {
      const { data: feeRows, error: feeError } = await adminClient.from('payments').select('id, stripe_fee').in('id', histIds);
      if (!feeError) for (const r of feeRows ?? []) feeById.set(r.id, r.stripe_fee == null ? null : Number(r.stripe_fee));
    }

    const historyRows = (historyRaw ?? []).map(({ metadata, ...p }: any) => ({
      ...p,
      stripe_fee: feeById.get(p.id) ?? null,
      product_title: p.enrollment_id ? productTitleByEnrollment.get(p.enrollment_id) ?? '' : unlinkedTitle(metadata, ''),
    }));

    return NextResponse.json({
      upcoming: { rows: upcomingRows, total: upcomingTotal ?? 0, page: upPage, per_page: upPer },
      history: { rows: historyRows, total: historyTotal ?? 0, page: histPage, per_page: histPer },
    });
  } catch (error) {
    console.error(`Error in GET /api/admin/users/${params.id}/payments:`, error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
