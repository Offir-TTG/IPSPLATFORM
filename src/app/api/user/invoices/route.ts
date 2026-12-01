import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getStripeClient } from '@/lib/payments/getStripeClient';
import { createAdminClient } from '@/lib/supabase/server';
import { unlinkedRowId, unlinkedTitle } from '@/lib/payments/unlinkedPayments';
export const dynamic = 'force-dynamic';

/**
 * GET /api/user/invoices
 * Fetch all Stripe invoices for the current user
 *
 * Query params:
 * - status: Filter by status (paid, open, draft, void, uncollectible)
 * - enrollment_id: Filter by enrollment ID (from metadata)
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Get current user
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Get user's stripe_customer_id and tenant_id
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('stripe_customer_id, tenant_id')
      .eq('id', user.id)
      .single();

    if (userError) {
      console.error('Error fetching user data:', userError);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch user data' },
        { status: 500 }
      );
    }

    // Get all unique stripe_customer_id values from user's enrollments
    const { data: enrollments, error: enrollmentError } = await supabase
      .from('enrollments')
      .select('stripe_customer_id')
      .eq('user_id', user.id)
      .not('stripe_customer_id', 'is', null);

    if (enrollmentError) {
      console.error('Error fetching enrollment data:', enrollmentError);
    }

    // Collect all unique customer IDs (from user record and enrollments)
    const customerIds = new Set<string>();
    if (userData?.stripe_customer_id) {
      customerIds.add(userData.stripe_customer_id);
    }
    if (enrollments) {
      enrollments.forEach(e => {
        if (e.stripe_customer_id) {
          customerIds.add(e.stripe_customer_id);
        }
      });
    }

    console.log(`[User Invoices] Found ${customerIds.size} unique Stripe customer IDs for user ${user.id}`);

    // Get query parameters
    const searchParams = request.nextUrl.searchParams;
    const statusFilter = searchParams.get('status');
    const enrollmentIdFilter = searchParams.get('enrollment_id');

    // Payments with no invoice and no enrollment (e.g. a session the admin
    // charged to the card after the client agreed) are listed too.
    const loose = enrollmentIdFilter ? [] : await loosePayments(user.id);
    const only = (rows: any[]) => (statusFilter ? rows.filter((r) => r.status === statusFilter) : rows);

    // If user doesn't have any Stripe customer IDs, there are no invoices
    if (customerIds.size === 0) {
      return NextResponse.json({
        success: true,
        invoices: only(loose),
      });
    }

    // Get Stripe client from database
    let stripe;
    try {
      const stripeConfig = await getStripeClient(userData.tenant_id);
      stripe = stripeConfig.stripe;
    } catch (error) {
      console.error('Error getting Stripe client:', error);
      // If Stripe is not configured, there are no invoices
      return NextResponse.json({
        success: true,
        invoices: only(loose),
      });
    }

    // Fetch invoices from Stripe for all customer IDs
    const allStripeInvoices: any[] = [];
    for (const customerId of customerIds) {
      try {
        console.log(`[User Invoices] Fetching invoices for customer ${customerId}`);
        const customerInvoices = await stripe.invoices.list({
          customer: customerId,
          limit: 100,
        });
        allStripeInvoices.push(...customerInvoices.data);
        console.log(`[User Invoices] Found ${customerInvoices.data.length} invoices for customer ${customerId}`);
      } catch (stripeError: any) {
        console.error(`[User Invoices] Stripe API error for customer ${customerId}:`, stripeError.message);
        // If customer doesn't exist in Stripe, skip it
        if (stripeError.type === 'StripeInvalidRequestError' || stripeError.statusCode === 404) {
          console.log(`[User Invoices] Customer ${customerId} not found in Stripe, skipping`);
          continue;
        }
        throw stripeError;
      }
    }

    console.log(`[User Invoices] Total invoices found across all customers: ${allStripeInvoices.length}`);

    // Fetch payment intents to check for refunds
    const paymentIntentIds = allStripeInvoices
      // A receipt invoice's money came through the card charge it names.
      .map(inv => (inv.paid_out_of_band ? inv.metadata?.payment_intent_id : inv.payment_intent))
      .filter(Boolean) as string[];

    const paymentIntentsWithRefunds = new Map<string, { amount_refunded: number; refunds: any[] }>();

    for (const piId of paymentIntentIds) {
      try {
        // On this API version a payment intent has no `charges` list; the
        // refunds live on its latest charge.
        const pi = await stripe.paymentIntents.retrieve(piId, {
          expand: ['latest_charge.refunds'],
        }) as any; // Use any to access expanded properties
        const charge = pi.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;

        if (charge?.amount_refunded && charge.amount_refunded > 0) {
          paymentIntentsWithRefunds.set(piId, {
            amount_refunded: charge.amount_refunded / 100,
            refunds: charge.refunds?.data || [],
          });
        }
      } catch (error) {
        console.error(`[User Invoices] Error fetching payment intent ${piId}:`, error);
      }
    }

    // Transform Stripe invoices to our format
    let invoices = allStripeInvoices.map((inv) => {
      // Calculate if invoice is overdue
      const isOverdue =
        inv.status === 'open' &&
        inv.due_date &&
        inv.due_date * 1000 < Date.now();

      // Check for refunds on the payment intent
      const piId = (inv.paid_out_of_band ? inv.metadata?.payment_intent_id : inv.payment_intent) as string;
      const refundInfo = piId ? paymentIntentsWithRefunds.get(piId) : null;

      // Determine status including refund states
      let status = isOverdue ? 'overdue' : inv.status;
      if (refundInfo) {
        const totalAmount = (inv.paid_out_of_band ? inv.total : inv.amount_paid) / 100;
        const refundedAmount = refundInfo.amount_refunded;

        if (refundedAmount >= totalAmount) {
          status = 'refunded';
        } else if (refundedAmount > 0) {
          status = 'partially_refunded';
        }
      }

      return {
        id: inv.id,
        number: inv.number || inv.id,
        status,
        amount_due: inv.amount_due / 100,
        // A receipt invoice (made after a card charge and marked paid out of
        // band, before that was stopped) reports $0 paid: the money came in
        // through the charge. Its total is what the client paid.
        amount_paid: (inv.paid_out_of_band ? inv.total : inv.amount_paid) / 100,
        refund_amount: refundInfo?.amount_refunded || 0,
        currency: inv.currency.toUpperCase(),
        created: inv.created * 1000, // Convert to milliseconds
        due_date: inv.due_date ? inv.due_date * 1000 : null,
        paid_at: inv.status_transitions?.paid_at
          ? inv.status_transitions.paid_at * 1000
          : null,
        invoice_pdf: inv.invoice_pdf,
        hosted_invoice_url: inv.hosted_invoice_url,
        description: inv.lines.data[0]?.description || 'Invoice',
        metadata: inv.metadata || {},
      };
    });

    // Apply status filter
    if (statusFilter) {
      invoices = invoices.filter((inv) => inv.status === statusFilter);
    }

    // Apply enrollment_id filter
    if (enrollmentIdFilter) {
      invoices = invoices.filter(
        (inv) => inv.metadata.enrollment_id === enrollmentIdFilter
      );
    }

    // A payment that already has an older "receipt invoice" is shown by that
    // invoice; don't list it twice.
    const receipted = new Set(allStripeInvoices.map((inv) => inv.metadata?.payment_intent_id).filter(Boolean));
    const unreceipted = loose.filter((p) => !p.payment_intent || !receipted.has(p.payment_intent));

    // The card receipt (and the card) for each of them, when Stripe has one.
    for (const p of unreceipted) {
      if (!p.payment_intent) continue;
      try {
        const pi: any = await stripe.paymentIntents.retrieve(p.payment_intent, { expand: ['latest_charge'] });
        const charge = pi.latest_charge && typeof pi.latest_charge === 'object' ? pi.latest_charge : null;
        if (charge?.receipt_url) p.hosted_invoice_url = charge.receipt_url;
        const card = charge?.payment_method_details?.card;
        if (card?.last4) p.method = `${BRANDS[card.brand] ?? card.brand} •••• ${card.last4}`;
      } catch {
        // No receipt link; the payment is still listed.
      }
    }
    invoices = [...invoices, ...only(unreceipted)];

    // Sort by created date (newest first)
    invoices.sort((a, b) => b.created - a.created);
return NextResponse.json({
      success: true,
      invoices,
    });
  } catch (error) {
    console.error('Error fetching invoices:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to fetch invoices'
      },
      { status: 500 }
    );
  }
}

/**
 * The client's paid payments that have no Stripe invoice, shaped like an
 * invoice row: a card charged in the enrollment wizard or the portal (the
 * charge is its own receipt), and payments with no enrollment ("Charge a
 * card", off-schedule payments).
 */
async function loosePayments(userId: string) {
  const db = createAdminClient();
  const { data: own } = await db.from('enrollments').select('id, is_parent, product:products!enrollments_product_id_fkey(title)').eq('user_id', userId);
  // A "parent" enrollment is paid by another account; it isn't this client's bill.
  const mine = (own ?? []).filter((e: any) => !e.is_parent);
  const titleOf = new Map(mine.map((e: any) => [e.id, (Array.isArray(e.product) ? e.product[0] : e.product)?.title ?? '']));
  const ids = mine.map((e: any) => e.id);
  const { data } = await db
    .from('payments')
    .select('id, enrollment_id, amount, currency, status, paid_at, created_at, refunded_amount, stripe_payment_intent_id, payment_method, metadata')
    .or(ids.length ? `and(user_id.eq.${userId},enrollment_id.is.null),enrollment_id.in.(${ids.join(',')})` : `and(user_id.eq.${userId},enrollment_id.is.null)`)
    .is('stripe_invoice_id', null)
    .in('status', ['paid', 'succeeded', 'completed', 'refunded', 'partially_refunded']);
  return (data ?? []).map((p: any) => {
    const at = new Date(p.paid_at || p.metadata?.payment_date || p.created_at).getTime();
    const status = p.status === 'refunded' || p.status === 'partially_refunded' ? p.status : 'paid';
    return {
      id: unlinkedRowId(p.id),
      number: '',
      status,
      amount_due: 0,
      amount_paid: Number(p.amount),
      refund_amount: Number(p.refunded_amount || 0),
      currency: String(p.currency || 'USD').toUpperCase(),
      created: at,
      due_date: null,
      paid_at: at,
      invoice_pdf: null,
      hosted_invoice_url: null as string | null,
      description: p.enrollment_id ? titleOf.get(p.enrollment_id) || 'תשלום' : unlinkedTitle(p.metadata, 'תשלום'),
      metadata: {} as Record<string, string>,
      payment_intent: (p.stripe_payment_intent_id as string | null) ?? null,
      method: paidWith(p),
    };
  });
}

const BRANDS: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'American Express', discover: 'Discover', diners: 'Diners Club', jcb: 'JCB', unionpay: 'UnionPay' };
const METHODS: Record<string, string> = { cash: 'מזומן', bank_transfer: 'העברה בנקאית', check: 'צ׳ק', other: 'תשלום ידני' };

/** How the client paid, in Hebrew: "Visa •••• 4242", "מזומן", "העברה בנקאית"… */
function paidWith(p: any): string | null {
  const card = typeof p.metadata?.card === 'string' ? p.metadata.card.trim() : '';
  if (card) {
    const [brand, last4] = card.split(/\s+/);
    const name = BRANDS[brand?.toLowerCase()] ?? (brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : 'כרטיס');
    return last4 ? `${name} •••• ${last4}` : name;
  }
  if (p.payment_method === 'card' || p.stripe_payment_intent_id) return 'כרטיס אשראי';
  return METHODS[p.payment_method] ?? (p.payment_method ? 'תשלום ידני' : null);
}
