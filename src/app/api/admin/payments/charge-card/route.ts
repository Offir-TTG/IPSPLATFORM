/**
 * POST /api/admin/payments/charge-card
 *
 * Charges a one-off amount to a client's saved card, after the client agreed
 * (by phone or in person). The admin ticks that they agreed; who charged and
 * when is kept with the payment and in the activity log.
 *
 * Body: { user_id, payment_method_id, amount, description, enrollment_id?,
 *         client_agreed: true, request_id }
 *
 * The Stripe payment carries no enrollment_id in its metadata, so the
 * webhook leaves it alone: it is recorded here, once, when Stripe says paid.
 */

import { NextRequest, NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { getStripeClient } from '@/lib/payments/getStripeClient';
import { clientCustomerIds, toMinorUnits } from '@/lib/payments/clientCards';
import { recordStandalonePayment } from '@/lib/payments/enrollmentService';
import { getBusinessCurrency } from '@/lib/tenant/currency';
import { logAuditEvent } from '@/lib/audit/logger';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { data: admin } = await supabase.from('users').select('role, tenant_id').eq('id', user.id).single();
    if (!admin || !['admin', 'super_admin'].includes(admin.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const tenantId = admin.tenant_id as string;

    const body = (await request.json().catch(() => ({}))) as {
      user_id?: string;
      payment_method_id?: string;
      amount?: number;
      description?: string;
      enrollment_id?: string | null;
      client_agreed?: boolean;
      request_id?: string;
    };
    const amount = Number(body.amount);
    const description = (body.description ?? '').trim().slice(0, 300);

    if (!body.user_id || !UUID_RE.test(body.user_id)) return NextResponse.json({ error: 'Choose a client.' }, { status: 400 });
    if (!body.payment_method_id) return NextResponse.json({ error: 'Choose a card.' }, { status: 400 });
    if (!(amount > 0) || amount > 100000) return NextResponse.json({ error: 'Type an amount above zero.' }, { status: 400 });
    if (!description) return NextResponse.json({ error: 'Say what the charge is for.' }, { status: 400 });
    if (body.client_agreed !== true) {
      return NextResponse.json({ error: 'Tick that the client agreed to this charge.' }, { status: 400 });
    }
    if (body.enrollment_id && !UUID_RE.test(body.enrollment_id)) {
      return NextResponse.json({ error: 'Enrollment not found' }, { status: 400 });
    }

    const db = createAdminClient();
    const { data: client } = await db
      .from('users')
      .select('id, email, first_name, last_name, tenant_id')
      .eq('id', body.user_id)
      .maybeSingle();
    if (!client || client.tenant_id !== tenantId) return NextResponse.json({ error: 'Client not found' }, { status: 404 });

    if (body.enrollment_id) {
      const { data: enrollment } = await db
        .from('enrollments')
        .select('id, user_id, tenant_id')
        .eq('id', body.enrollment_id)
        .maybeSingle();
      if (!enrollment || enrollment.tenant_id !== tenantId || enrollment.user_id !== client.id) {
        return NextResponse.json({ error: 'That enrollment is not this client’s.' }, { status: 400 });
      }
    }

    // The card must be one of this client's saved cards.
    const { stripe } = await getStripeClient(tenantId);
    const customers = await clientCustomerIds(tenantId, client.id);
    const card = await stripe.paymentMethods.retrieve(body.payment_method_id).catch(() => null);
    const customerId = typeof card?.customer === 'string' ? card.customer : card?.customer?.id;
    if (!card || !customerId || !customers.includes(customerId)) {
      return NextResponse.json({ error: 'That card is not saved for this client.' }, { status: 400 });
    }

    const currency = await getBusinessCurrency(tenantId);
    const agreedAt = new Date().toISOString();

    let intent: Stripe.PaymentIntent;
    try {
      intent = await stripe.paymentIntents.create(
        {
          amount: toMinorUnits(amount, currency),
          currency: currency.toLowerCase(),
          customer: customerId,
          payment_method: card.id,
          off_session: true,
          confirm: true,
          description,
          ...(client.email ? { receipt_email: client.email } : {}),
          metadata: {
            tenant_id: tenantId,
            kind: 'admin_card_charge',
            user_id: client.id,
            linked_enrollment_id: body.enrollment_id ?? '',
            charged_by: user.id,
            client_agreed_at: agreedAt,
          },
        },
        // One charge per window, however many times the button is pressed.
        body.request_id ? { idempotencyKey: `admin-charge-${tenantId}-${body.request_id}`.slice(0, 255) } : undefined,
      );
    } catch (err: any) {
      const declined = err?.type === 'StripeCardError' || err?.code === 'card_declined' || err?.code === 'authentication_required';
      const message = declined
        ? `The card was declined: ${err?.message ?? 'no reason given'}`
        : `The charge didn't go through: ${err?.message ?? 'unknown error'}`;
      await logAuditEvent({
        tenantId,
        userId: user.id,
        userEmail: user.email || 'unknown',
        action: 'payment.card_charge_failed',
        status: 'failure',
        details: { resourceType: 'user', resourceId: client.id, amount, currency, description, error: err?.message },
      });
      return NextResponse.json({ error: message }, { status: 402 });
    }

    if (intent.status !== 'succeeded') {
      // Not taken (e.g. the bank wants the client to confirm): cancel it so
      // nothing is left half done.
      await stripe.paymentIntents.cancel(intent.id).catch(() => null);
      return NextResponse.json(
        { error: 'The card needs the client to approve this charge, so it was not taken. Ask the client to pay from the portal instead.' },
        { status: 402 },
      );
    }

    // Already recorded (the same window pressed twice): say so, don't add it again.
    const { data: existing } = await db.from('payments').select('id').eq('stripe_payment_intent_id', intent.id).maybeSingle();
    if (existing) return NextResponse.json({ success: true, payment_id: existing.id, already: true });

    const brand = card.card?.brand ?? 'card';
    const last4 = card.card?.last4 ?? '';
    const recorded = await recordStandalonePayment(tenantId, user.id, {
      user_id: client.id,
      enrollment_id: body.enrollment_id ?? null,
      amount,
      currency,
      payment_method: 'card',
      transaction_reference: intent.id,
      notes: description,
      payment_date: agreedAt,
      stripe_payment_intent_id: intent.id,
      extra_metadata: {
        payment_type: 'admin_card_charge',
        description,
        card: `${brand} ${last4}`.trim(),
        charged_by: user.id,
        charged_by_email: user.email ?? null,
        client_agreed: true,
        client_agreed_at: agreedAt,
      },
    }).catch((err: any) => {
      // The money was taken: never let the admin think it wasn't.
      console.error('[Charge card] Charged but not recorded:', intent.id, err);
      return null;
    });
    if (!recorded) {
      return NextResponse.json(
        {
          error: `The card was charged, but the payment couldn't be saved here. Don't charge again. Stripe reference: ${intent.id}`,
        },
        { status: 500 },
      );
    }
    const { payment_id } = recorded;

    await logAuditEvent({
      tenantId,
      userId: user.id,
      userEmail: user.email || 'unknown',
      action: 'payment.card_charged',
      details: {
        resourceType: 'payment',
        resourceId: payment_id,
        clientId: client.id,
        enrollmentId: body.enrollment_id ?? null,
        amount,
        currency,
        description,
        card: `${brand} ${last4}`.trim(),
        clientAgreed: true,
        stripePaymentIntentId: intent.id,
      },
    });

    return NextResponse.json({ success: true, payment_id, card: { brand, last4 } });
  } catch (error: any) {
    console.error('[Charge card] Error:', error);
    return NextResponse.json({ error: error?.message || 'The charge failed' }, { status: 500 });
  }
}
