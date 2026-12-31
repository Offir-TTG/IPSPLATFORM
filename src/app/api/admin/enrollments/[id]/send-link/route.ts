import { productTypeName } from '@/lib/enroll/productTypeName';
import { invitationOff } from '@/lib/enroll/noEmail';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { sendTemplateEmail } from '@/lib/email/emailService';
import { isUserEligibleForCommunication } from '@/lib/users/communication-eligible';
import crypto from 'crypto';
import { reasonNotToRestart } from '@/lib/payments/enrollmentLink';

export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/enrollments/[id]/send-link
 *
 * Send enrollment invitation email with secure token
 *
 * Body:
 * - language: Email language code (e.g., 'en', 'he')
 *
 * Returns:
 * - success: true if email sent
 * - enrollment_url: The enrollment link sent to user
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const supabase = await createClient();
    const { language } = await request.json();

    // Verify admin access
    const { data: { user: authUser } } = await supabase.auth.getUser();
    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('role, tenant_id')
      .eq('id', authUser.id)
      .single();

    if (userError || !userData) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    if (!['admin', 'super_admin'].includes(userData.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Fetch enrollment with user and product details
    const { data: enrollment, error: fetchError } = await supabase
      .from('enrollments')
      .select(`
        id,
        user_id,
        product_id,
        payment_plan_id,
        status,
        signature_status,
        total_amount,
        currency,
        expires_at,
        wizard_profile_data,
        user:users!enrollments_user_id_fkey (
          id,
          email,
          first_name,
          last_name
        ),
        product:products!enrollments_product_id_fkey (
          id,
          title,
          type,
          payment_model,
          payment_plan,
          alternative_payment_plan_ids,
          enrollment_invitation_template_key,
          metadata
        ),
        payment_plan:payment_plans!enrollments_payment_plan_id_fkey (
          id,
          plan_name
        )
      `)
      .eq('id', params.id)
      .eq('tenant_id', userData.tenant_id)
      .single();

    if (fetchError || !enrollment) {
      console.error('Error fetching enrollment:', fetchError);
      return NextResponse.json({ error: 'Enrollment not found' }, { status: 404 });
    }

    // Sending a new link restarts the wizard. Never on an enrollment that's
    // done or where money was taken: it used to set the paid amount to 0
    // and clear a signed contract.
    const blocked = await reasonNotToRestart(supabase, enrollment.id, enrollment.status);
    if (blocked) {
      return NextResponse.json({ error: blocked }, { status: 409 });
    }
    const keepSignature = enrollment.signature_status === 'completed';

    // Generate secure token (32 bytes, base64url encoded)
    const token = crypto.randomBytes(32).toString('base64url');

    // Use enrollment's expires_at if set, otherwise default to 7 days from now
    const expiresAt = enrollment.expires_at
      ? new Date(enrollment.expires_at)
      : (() => {
          const date = new Date();
          date.setDate(date.getDate() + 7);
          return date;
        })();

    // Update enrollment with token and status
    // Reset enrollment progress but KEEP the email in wizard_profile_data for re-sending
    const updateData: any = {
      enrollment_token: token,
      token_expires_at: expiresAt.toISOString(),
      invitation_sent_at: new Date().toISOString(),
      invitation_sent_by: authUser.id,
      email_language: language || 'en',
      status: 'pending', // Change from draft to pending
      // A signed contract is kept; nothing has been paid (checked above).
      ...(keepSignature ? {} : { signature_status: null, docusign_envelope_id: null }),
      paid_amount: 0,
      // Paid outside the portal (e.g. Keap): nothing to collect, it stays paid.
      payment_status: productOf(enrollment)?.payment_model === 'external' ? 'paid' : 'pending'
    };

    // Reset wizard_profile_data to only email and name (clear any partial wizard progress)
    // Keep email and name for re-sending invitations
    if (enrollment.wizard_profile_data?.email) {
      updateData.wizard_profile_data = {
        email: enrollment.wizard_profile_data.email,
        first_name: enrollment.wizard_profile_data.first_name || '',
        last_name: enrollment.wizard_profile_data.last_name || ''
      };
    } else {
      updateData.wizard_profile_data = null;
    }

    const { error: updateError } = await supabase
      .from('enrollments')
      .update(updateData)
      .eq('id', params.id);

    if (updateError) {
      console.error('Error updating enrollment:', updateError);
      return NextResponse.json({ error: 'Failed to update enrollment' }, { status: 500 });
    }

    // Build enrollment URL
    const enrollmentUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/enroll/${token}`;

    // Get organization name from tenant
    const { data: tenant } = await supabase
      .from('tenants')
      .select('name')
      .eq('id', userData.tenant_id)
      .single();

    // Prepare email data
    const enrollmentUser = Array.isArray(enrollment.user) ? enrollment.user[0] : enrollment.user;
    const product = Array.isArray(enrollment.product) ? enrollment.product[0] : enrollment.product;
    const paymentPlan = enrollment.payment_plan
      ? (Array.isArray(enrollment.payment_plan) ? enrollment.payment_plan[0] : enrollment.payment_plan)
      : null;

    // MEMORY-BASED WIZARD: Get user data from wizard_profile_data if user doesn't exist yet
    let userEmail: string;
    let userFirstName: string;

    if (enrollmentUser) {
      // User exists - use user table data
      userEmail = enrollmentUser.email;
      userFirstName = enrollmentUser.first_name || enrollmentUser.email.split('@')[0];
    } else if (enrollment.wizard_profile_data) {
      // User doesn't exist yet - use wizard_profile_data
      userEmail = enrollment.wizard_profile_data.email;
      userFirstName = enrollment.wizard_profile_data.first_name || enrollment.wizard_profile_data.email.split('@')[0];
    } else {
      return NextResponse.json(
        { error: 'Enrollment has no user or profile data' },
        { status: 400 }
      );
    }

    // Calculate days until expiration
    const expiresIn = Math.ceil((expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24));

    // Determine payment plan name for email
    let paymentPlanName: string | undefined;
    const alternativePlanIds = product.alternative_payment_plan_ids || [];
    const hasMultiplePlans = alternativePlanIds.length > 1 && !enrollment.payment_plan_id;

    if (paymentPlan?.plan_name) {
      // Specific plan selected
      paymentPlanName = paymentPlan.plan_name;
    } else if (hasMultiplePlans) {
      // Multiple plans available - user will choose in wizard
      paymentPlanName = language === 'he'
        ? 'תוכניות תשלום מרובות זמינות'  // Multiple payment plans available
        : 'Multiple payment plans available';
    }
    // If no specific plan and not multi-plan, leave undefined (template will use payment_model)

    // Determine which email template to use
    // Priority: product-specific template > default template
    const templateKey = product.enrollment_invitation_template_key || 'enrollment.invitation';

    // Communication-eligibility gate. `invited` status is allowed
    // (the enrollment link IS the invitation); only inactive /
    // suspended users are blocked. Admin gets a clear 409.
    if (enrollmentUser?.id) {
      const eligible = await isUserEligibleForCommunication(
        supabase,
        enrollmentUser.id,
      );
      if (!eligible) {
        return NextResponse.json(
          {
            success: false,
            error:
              'Cannot send enrollment link — recipient is inactive or suspended. Reactivate the user first.',
          },
          { status: 409 },
        );
      }
    }

    // The product is set to send no invitation email: the link is ready,
    // and the admin copies it from the enrollment and sends it themselves.
    if (invitationOff(product)) {
      return NextResponse.json({
        success: true,
        email_skipped: true,
        message: 'Enrollment link created; no email sent (the product sends no invitation)',
        enrollment_url: enrollmentUrl
      });
    }

    // Send email using database template
    const emailResult = await sendTemplateEmail({
      tenantId: userData.tenant_id,
      templateKey,
      to: userEmail,
      language: (language || 'en') as 'en' | 'he',
      variables: {
        userName: userFirstName,
        productName: product.title,
        productType: productTypeName(product.type, language),
        organizationName: tenant?.name || 'IPS Platform',
        enrollmentUrl,
        expiresIn,
        totalAmount: enrollment.total_amount || 0,
        currency: enrollment.currency || 'USD',
        paymentPlanName,
      },
      priority: 'high'
    });

    if (!emailResult.success) {
      console.error('Error sending email:', emailResult.error);
      return NextResponse.json(
        { error: emailResult.error || 'Failed to send email' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Enrollment link sent successfully',
      enrollment_url: enrollmentUrl
    });

  } catch (error) {
    console.error('Error sending enrollment link:', error);
    return NextResponse.json(
      { error: 'Failed to send enrollment link' },
      { status: 500 }
    );
  }
}

/** The enrollment's product (a join can come back as one row or a list). */
function productOf(enrollment: any): { payment_model?: string } | null {
  return Array.isArray(enrollment?.product) ? enrollment.product[0] ?? null : enrollment?.product ?? null;
}
