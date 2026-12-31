import { NextRequest, NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { getCurrentTenant } from '@/lib/tenant/detection';
import { isUniqueViolation, newEnrollmentToken, OPEN_STATUSES, startOrContinue, type StartOrContinue } from '@/lib/payments/openEnrollment';
import { isClaimableAccount } from '@/lib/enroll/claimableAccount';
import { discountedTotal, saleDiscount } from '@/lib/payments/discount';

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const body = await request.json();
    const { product_id } = body;

    if (!product_id) {
      return NextResponse.json(
        { error: 'product_id is required' },
        { status: 400 }
      );
    }

    // Get current tenant
    const tenant = await getCurrentTenant(request);
    if (!tenant) {
      return NextResponse.json(
        { success: false, error: 'Tenant not found' },
        { status: 404 }
      );
    }

    // Check if user is authenticated (optional - not required for guest enrollment)
    let userId: string | null = null;
    let userProfile: any = null;
    let clientInPortal = false;

    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      userId = user.id;

      // Fetch user profile to pre-fill wizard. The verified user's own row,
      // read with the admin client (users RLS needs a tenant setting server
      // requests don't carry, as in the portal frame).
      const { data: profile } = await createAdminClient()
        .from('users')
        .select('id, email, first_name, last_name, phone, location, role')
        .eq('id', userId)
        .eq('tenant_id', tenant.id)
        .single();

      // A signed-in client continues in their portal ("להשלמה" on the
      // home page); staff testing a link stay in the wizard.
      clientInPortal = !!profile && profile.role !== 'admin' && profile.role !== 'super_admin';

      if (profile) {
        userProfile = {
          email: profile.email,
          first_name: profile.first_name || '',
          last_name: profile.last_name || '',
          phone: profile.phone || '',
          address: profile.location || '',
        };
      }
    }

    // Validate product exists and is active
    const { data: product, error: productError } = await supabase
      .from('products')
      .select('id, title, type, price, currency, payment_model, payment_plan, requires_signature, sale_price, sale_ends_at, sale_label')
      .eq('id', product_id)
      .eq('tenant_id', tenant.id)
      .eq('is_active', true)
      .single();

    if (productError || !product) {
      return NextResponse.json(
        { error: 'Product not found or inactive' },
        { status: 404 }
      );
    }
    // Paid outside the portal (e.g. Keap): no public enrollment, the admin enrolls these clients.
    if (product.payment_model === 'external') {
      return NextResponse.json({ error: 'Product not found or inactive' }, { status: 404 });
    }

    // A visitor who isn't logged in: the enrollment is made only once they
    // gave their details (Continue on the wizard's details step), so opening
    // the product link and leaving leaves nothing behind.
    let guestProfile: Record<string, string | null> | null = null;
    if (!userId) {
      const p = body?.profile ?? {};
      const clean = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 300) : '');
      guestProfile = {
        first_name: clean(p.first_name),
        last_name: clean(p.last_name),
        email: clean(p.email).toLowerCase(),
        phone: clean(p.phone),
        address: clean(p.address),
      };
      const required = Object.values(guestProfile);
      // The address's parts from the address search (street, city, region,
      // postal code, country), kept for the client record and CRM contact.
      for (const part of ['address_line1', 'city', 'region', 'postal_code', 'country']) guestProfile[part] = clean(p[part]) || null;
      if (required.some((v) => !v) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(guestProfile.email))) {
        return NextResponse.json({ error: 'Your details are required', code: 'details_required' }, { status: 400 });
      }
      // An account in use logs in instead (a never-used client account goes on).
      const { data: account } = await createAdminClient().from('users').select('id, role').eq('email', guestProfile.email).maybeSingle();
      if (account && !(await isClaimableAccount(createAdminClient(), account))) {
        return NextResponse.json({ error: 'An account with this email already exists. Please log in.', code: 'account_exists' }, { status: 409 });
      }
      // The same person coming back to the same product continues the same enrollment.
      const { data: open } = await createAdminClient()
        .from('enrollments')
        .select('id, enrollment_token, token_expires_at')
        .eq('tenant_id', tenant.id)
        .eq('product_id', product_id)
        .is('user_id', null)
        .is('child_id', null)
        .in('status', OPEN_STATUSES as unknown as string[])
        .eq('wizard_profile_data->>email', String(guestProfile.email))
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (open?.enrollment_token) {
        const fresh = new Date();
        fresh.setDate(fresh.getDate() + 7);
        await createAdminClient()
          .from('enrollments')
          .update({ wizard_profile_data: guestProfile, token_expires_at: fresh.toISOString(), updated_at: new Date().toISOString() })
          .eq('id', open.id);
        return NextResponse.json({
          success: true,
          enrollment_id: open.id,
          enrollment_token: open.enrollment_token,
          wizard_url: `/enroll/${open.enrollment_token}`,
          resumed: true,
          client_in_portal: false,
        });
      }
    }

    // The one rule (lib/payments/openEnrollment): a signed-in client
    // continues their open enrollment in this product, is sent to the portal
    // when already enrolled, or to Billing when on hold. A guest always gets
    // one guest enrollment, joined to their account if they log in.
    const adminClient = createAdminClient();
    const decide = () => startOrContinue(adminClient, { tenantId: tenant.id, productId: product_id, userId });
    const answer = (found: Exclude<StartOrContinue, { kind: 'start' }>) => {
      if (found.kind === 'already_enrolled') {
        return NextResponse.json(
          { error: 'Already enrolled', redirect: '/dashboard', enrollment_id: found.enrollment.id },
          { status: 409 }
        );
      }
      if (found.kind === 'suspended') {
        return NextResponse.json(
          {
            error: 'Membership suspended',
            code: 'suspended',
            message: 'Your membership is on hold. Update your payment to continue.',
            redirect: '/billing',
            enrollment_id: found.enrollment.id,
          },
          { status: 409 }
        );
      }
      const token = found.enrollment.enrollment_token;
      return NextResponse.json({
        success: true,
        enrollment_id: found.enrollment.id,
        enrollment_token: token,
        wizard_url: `/enroll/${token}`,
        resumed: true,
        client_in_portal: clientInPortal,
      });
    };

    const found = await decide();
    if (found.kind !== 'start') return answer(found);

    // Determine total amount and payment status
    let totalAmount = 0;
    let currency = product.currency || 'USD';
    let paymentStatus = 'pending';

    if (product.payment_model === 'free') {
      totalAmount = 0;
      paymentStatus = 'paid';
    } else {
      totalAmount = product.price || 0;
      paymentStatus = 'pending';
    }

    // The product's sale price, while it is on.
    const discount = totalAmount > 0 ? saleDiscount(product as any) : null;
    if (discount) totalAmount = discountedTotal(totalAmount, discount);

    // The enrollment link is the only thing protecting the client's details
    // and payment: 32 random bytes, like admin-sent links.
    const enrollmentToken = newEnrollmentToken();

    // Calculate token expiration (7 days from now)
    const tokenExpiresAt = new Date();
    tokenExpiresAt.setDate(tokenExpiresAt.getDate() + 7);

    // Create enrollment record
    const enrollmentData: any = {
      tenant_id: tenant.id,
      user_id: userId, // null for guest enrollment
      product_id,
      total_amount: totalAmount,
      paid_amount: 0,
      currency,
      status: 'draft',
      payment_status: paymentStatus,
      ...(discount ? { discount } : {}),
      enrollment_type: 'self_enrolled',
      enrollment_token: enrollmentToken,
      token_expires_at: tokenExpiresAt.toISOString(),
    };

    // Store user profile data if available (for wizard pre-fill): the
    // signed-in client's, or the details the visitor just gave.
    if (userProfile || guestProfile) {
      enrollmentData.wizard_profile_data = userProfile ?? guestProfile;
    }

    // Create enrollment using admin client
    const { data: enrollment, error: enrollmentError } = await adminClient
      .from('enrollments')
      .insert(enrollmentData)
      .select('id, enrollment_token')
      .single();

    if (enrollmentError && isUniqueViolation(enrollmentError)) {
      // Another tab or click created the open enrollment a moment ago: continue it.
      const again = await decide();
      if (again.kind !== 'start') return answer(again);
    }
    if (enrollmentError || !enrollment) {
      console.error('Error creating enrollment:', enrollmentError);
      return NextResponse.json(
        { error: 'Failed to create enrollment' },
        { status: 500 }
      );
    }

    // Generate payment schedules for paid products
    if (paymentStatus !== 'paid' && product.payment_model !== 'free') {
      try {
        // Fetch payment plan if specified
        // Only an old product that stored a plan id here. Today the field holds
        // settings (an object), and the real charges are made when the client
        // picks a plan in the wizard (select-plan) or opens the payment step.
        let paymentPlan = null;
        if (typeof product.payment_plan === 'string' && product.payment_plan) {
          const { data: plan } = await adminClient
            .from('payment_plans')
            .select('*')
            .eq('id', product.payment_plan)
            .eq('tenant_id', tenant.id)
            .single();
          paymentPlan = plan;
        }

        // Generate and insert payment schedules
        if (paymentPlan) {
          const { generatePaymentSchedules } = await import('@/lib/payments/paymentEngine');
          const schedules = generatePaymentSchedules(
            enrollment.id,
            tenant.id,
            paymentPlan,
            totalAmount,
            new Date(), // Start immediately for public enrollments
            product.currency,
            discount
          );

          const { error: schedulesError } = await adminClient
            .from('payment_schedules')
            .insert(schedules);

          if (schedulesError) {
            console.error('Failed to create payment schedules:', schedulesError);
            // Note: Enrollment exists but schedules failed
            // Log error but don't fail the enrollment
          }
        } else {
          console.warn('No payment plan found for product:', product_id);
        }
      } catch (scheduleError) {
        console.error('Error generating payment schedules:', scheduleError);
        // Continue - enrollment still valid even if schedules fail
      }
    }

    // Return enrollment token for wizard redirect
    return NextResponse.json({
      success: true,
      enrollment_id: enrollment.id,
      enrollment_token: enrollment.enrollment_token,
      wizard_url: `/enroll/${enrollment.enrollment_token}`,
      client_in_portal: clientInPortal,
    });

  } catch (error) {
    console.error('Error in public enroll API:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
