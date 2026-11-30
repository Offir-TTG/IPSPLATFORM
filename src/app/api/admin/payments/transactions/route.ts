import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { unlinkedRowId, unlinkedTitle } from '@/lib/payments/unlinkedPayments';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: userData } = await supabase
      .from('users')
      .select('role, tenant_id')
      .eq('id', user.id)
      .single();

    if (!userData || !['admin', 'super_admin'].includes(userData.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const tenantId = userData.tenant_id;
    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get('status');
    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    const search = searchParams.get('search');
    const productId = searchParams.get('productId');

    let query = supabase
      .from('payment_schedules')
      .select(`
        id,
        amount,
        currency,
        status,
        payment_type,
        stripe_payment_intent_id,
        paid_date,
        scheduled_date,
        created_at,
        payment_number,
        enrollment_id
      `)
      .eq('tenant_id', tenantId)
      .order('scheduled_date', { ascending: false });

    if (status === 'completed') query = query.eq('status', 'paid');
    else if (status === 'pending') query = query.eq('status', 'pending');
    else if (status === 'failed') query = query.eq('status', 'failed');
    else if (status === 'refunded') query = query.eq('status', 'refunded');

    if (dateFrom) query = query.gte('created_at', dateFrom);
    if (dateTo) {
      const endDate = new Date(dateTo);
      endDate.setHours(23, 59, 59, 999);
      query = query.lte('created_at', endDate.toISOString());
    }

    const { data: schedules, error } = await query;

    if (error) {
      console.error('Error fetching payment schedules:', error);
      return NextResponse.json({ error: 'Failed to fetch transactions' }, { status: 500 });
    }

    // Payments with no plan behind them (a card charged from "Charge a card" or
    // an off-schedule payment not linked to an enrollment) have no schedule
    // row, so they are read from payments and listed with the rest.
    const unlinked = productId ? [] : await unlinkedTransactions(supabase, tenantId, { status, dateFrom, dateTo });

    if (!schedules || schedules.length === 0) {
      return NextResponse.json({ transactions: applySearch(unlinked, search) });
    }

    // Get unique enrollment IDs
    const enrollmentIds = [...new Set(schedules.map((s: any) => s.enrollment_id).filter(Boolean))];

    // Fetch enrollments with user and product data
    const { data: enrollments, error: enrollmentError } = await supabase
      .from('enrollments')
      .select(`
        id,
        user_id,
        product_id
      `)
      .eq('tenant_id', tenantId)
      .in('id', enrollmentIds);

    if (enrollmentError) {
      console.error('Error fetching enrollments:', enrollmentError);
    }

    // Get unique user IDs and product IDs
    const userIds = [...new Set(enrollments?.map(e => e.user_id).filter(Boolean) || [])];
    const productIds = [...new Set(enrollments?.map(e => e.product_id).filter(Boolean) || [])];

    // Fetch users
    const { data: users, error: usersError } = await supabase
      .from('users')
      .select('id, first_name, last_name, email')
      .in('id', userIds);

    if (usersError) {
      console.error('Error fetching users:', usersError);
    }

    // Fetch products
    const { data: products, error: productsError } = await supabase
      .from('products')
      .select('id, title')
      .in('id', productIds);

    if (productsError) {
      console.error('Error fetching products:', productsError);
    }

    // Create lookup maps
    const userMap = new Map(users?.map(u => [u.id, u]) || []);
    const productMap = new Map(products?.map(p => [p.id, { title: p.title }]) || []);

    // Create a lookup map for enrollments
    const enrollmentMap = new Map(
      enrollments?.map((e: any) => [e.id, e]) || []
    );

    // Fetch payment records to get refund information
    const scheduleIds = schedules.map(s => s.id);
    const { data: payments } = await supabase
      .from('payments')
      .select('id, payment_schedule_id, status, refunded_amount, refunded_at')
      .in('payment_schedule_id', scheduleIds);

    // Create payment lookup map
    const paymentMap = new Map(
      payments?.map((p: any) => [p.payment_schedule_id, p]) || []
    );

    const transactions = schedules?.map((schedule: any) => {
      const enrollment = enrollmentMap.get(schedule.enrollment_id);
      const user = enrollment ? userMap.get(enrollment.user_id) : null;
      const product = enrollment ? productMap.get(enrollment.product_id) : null;
      const payment = paymentMap.get(schedule.id);

      let transactionStatus: 'completed' | 'pending' | 'failed' | 'refunded' | 'partially_refunded' = 'pending';
      let refundAmount: number | undefined = undefined;

      // Determine status - check schedule status first for refunded, then payment record
      if (schedule.status === 'refunded') {
        // If schedule is refunded, mark as refunded regardless of payment record
        transactionStatus = 'refunded';
        // If we have payment record with refund amount, use it; otherwise use full schedule amount
        refundAmount = payment?.refunded_amount
          ? parseFloat(payment.refunded_amount)
          : parseFloat(schedule.amount);
      } else if (payment) {
        // Use payment record status if schedule is not refunded
        if (payment.status === 'refunded') transactionStatus = 'refunded';
        else if (payment.status === 'partially_refunded') transactionStatus = 'partially_refunded';
        else if (['paid', 'succeeded', 'completed'].includes(payment.status)) transactionStatus = 'completed';
        else if (payment.status === 'failed') transactionStatus = 'failed';
        // A payment row with another status falls back to the schedule's own.
        else if (schedule.status === 'paid') transactionStatus = 'completed';
        else if (schedule.status === 'failed') transactionStatus = 'failed';

        refundAmount = payment.refunded_amount ? parseFloat(payment.refunded_amount) : undefined;
      } else {
        // Fallback to schedule status for non-refunded statuses
        if (schedule.status === 'paid') transactionStatus = 'completed';
        else if (schedule.status === 'failed') transactionStatus = 'failed';
      }

      return {
        id: schedule.id,
        user_id: user?.id || '',
        user_name: user ? `${user.first_name} ${user.last_name}` : 'Unknown User',
        user_email: user?.email || '',
        enrollment_id: enrollment?.id || '',
        product_name: product?.title || 'Unknown Product',
        amount: parseFloat(schedule.amount || 0),
        currency: schedule.currency || 'USD',
        payment_method: schedule.payment_type || 'unknown',
        transaction_id: schedule.stripe_payment_intent_id || schedule.id,
        stripe_payment_intent_id: schedule.stripe_payment_intent_id,
        status: transactionStatus,
        refund_amount: refundAmount,
        created_at: schedule.scheduled_date,
        metadata: {
          payment_number: schedule.payment_number,
          payment_type: schedule.payment_type,
          paid_date: schedule.paid_date,
        },
      };
    }) || [];

    let filteredTransactions = [...transactions, ...unlinked].sort(
      (a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );

    // Filter by product
    if (productId) {
      filteredTransactions = filteredTransactions.filter((t: any) => {
        const enrollment = enrollmentMap.get(t.enrollment_id);
        return enrollment?.product_id === productId;
      });
    }

    filteredTransactions = applySearch(filteredTransactions, search);

    return NextResponse.json({ transactions: filteredTransactions });

  } catch (error) {
    console.error('Error in GET /api/admin/payments/transactions:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

function applySearch<T extends { user_name: string; user_email: string; product_name: string; transaction_id: string }>(rows: T[], search: string | null): T[] {
  if (!search) return rows;
  const q = search.toLowerCase();
  return rows.filter(
    (t) =>
      t.user_name.toLowerCase().includes(q) ||
      t.user_email.toLowerCase().includes(q) ||
      t.product_name.toLowerCase().includes(q) ||
      t.transaction_id.toLowerCase().includes(q),
  );
}

async function unlinkedTransactions(
  supabase: Awaited<ReturnType<typeof createClient>>,
  tenantId: string,
  f: { status: string | null; dateFrom: string | null; dateTo: string | null },
) {
  let q = supabase
    .from('payments')
    .select('id, user_id, amount, currency, status, payment_method, transaction_id, stripe_payment_intent_id, refunded_amount, paid_at, created_at, metadata')
    .eq('tenant_id', tenantId)
    .is('payment_schedule_id', null)
    .is('enrollment_id', null);
  if (f.status === 'completed') q = q.eq('status', 'paid');
  else if (f.status === 'pending') q = q.eq('status', 'pending');
  else if (f.status === 'failed') q = q.eq('status', 'failed');
  else if (f.status === 'refunded') q = q.in('status', ['refunded', 'partially_refunded']);
  if (f.dateFrom) q = q.gte('created_at', f.dateFrom);
  if (f.dateTo) {
    const end = new Date(f.dateTo);
    end.setHours(23, 59, 59, 999);
    q = q.lte('created_at', end.toISOString());
  }
  const { data: rows, error } = await q;
  if (error) {
    console.error('Error fetching unlinked payments:', error);
    return [];
  }
  if (!rows?.length) return [];
  const { data: people } = await supabase
    .from('users')
    .select('id, first_name, last_name, email')
    .in('id', [...new Set(rows.map((p: any) => p.user_id).filter(Boolean))]);
  const byId = new Map((people ?? []).map((u: any) => [u.id, u]));
  return rows.map((p: any) => {
    const u: any = byId.get(p.user_id);
    const meta = p.metadata ?? {};
    const status =
      p.status === 'refunded' || p.status === 'partially_refunded' || p.status === 'failed' || p.status === 'pending'
        ? p.status
        : 'completed';
    return {
      id: unlinkedRowId(p.id),
      user_id: u?.id || '',
      user_name: u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email : 'Unknown User',
      user_email: u?.email || '',
      enrollment_id: '',
      product_name: unlinkedTitle(meta, 'Payment'),
      amount: parseFloat(p.amount || 0),
      currency: p.currency || 'USD',
      payment_method: meta.payment_type === 'admin_card_charge' ? 'card_charge' : 'manual',
      transaction_id: p.stripe_payment_intent_id || p.transaction_id || p.id,
      stripe_payment_intent_id: p.stripe_payment_intent_id,
      status: status as 'completed' | 'pending' | 'failed' | 'refunded' | 'partially_refunded',
      refund_amount: p.refunded_amount ? parseFloat(p.refunded_amount) : undefined,
      created_at: p.paid_at || meta.payment_date || p.created_at,
      metadata: { payment_type: meta.payment_type, paid_date: p.paid_at || meta.payment_date || p.created_at },
    };
  });
}
