import { NextRequest, NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { randomUUID } from 'crypto';
import { appliedEnrollmentTags } from '@/lib/payments/enrollmentTags';
import { generatePaymentSchedules } from '@/lib/payments/paymentEngine';
import { adminDiscount, discountedTotal, readDiscount, saleDiscount, type Discount } from '@/lib/payments/discount';
import { planTotal, saveDiscountedMembership } from '@/lib/payments/discountSchedules';
import { attachPendingChild, markRequestHandled, prepareCoaching } from '@/lib/family/coachingEnrollment';
import { hasWorkingLink, isUniqueViolation, startOrContinue, type StartOrContinue } from '@/lib/payments/openEnrollment';

export const dynamic = 'force-dynamic';

// GET /api/admin/enrollments - List all enrollments (with filters)
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Verify admin access
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: userData } = await supabase
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single();

    if (!userData || !['admin', 'super_admin'].includes(userData.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Get query parameters for filtering
    const { searchParams } = new URL(request.url);
    const productId = searchParams.get('product_id');
    const programId = searchParams.get('program_id');
    const userId = searchParams.get('user_id');
    const status = searchParams.get('status');
    const paymentStatus = searchParams.get('paymentStatus');
    const search = searchParams.get('search');

    let query = supabase
      .from('enrollments')
      .select(`
        id,
        user_id,
        product_id,
        payment_plan_id,
        total_amount,
        paid_amount,
        discount,
        currency,
        status,
        payment_status,
        enrollment_type,
        is_parent,
        next_payment_date,
        payment_start_date,
        enrolled_at,
        created_at,
        expires_at,
        wizard_profile_data,
        invitation_sent_at,
        enrollment_token,
        token_expires_at,
        payment_metadata,
        signature_status,
        stripe_setup_intent_id,
        user:users!enrollments_user_id_fkey (
          id,
          first_name,
          last_name,
          email
        ),
        product:products!enrollments_product_id_fkey (
          id,
          title,
          type,
          payment_model,
          payment_plan,
          alternative_payment_plan_ids,
          default_payment_plan_id,
          crm_tag_slugs,
          requires_signature,
          program:programs!products_program_id_fkey (
            id,
            name
          ),
          course:courses!products_course_id_fkey (
            id,
            title
          )
        ),
        payment_plan:payment_plans!enrollments_payment_plan_id_fkey (
          id,
          plan_name,
          plan_type
        )
      `)
      .order('enrolled_at', { ascending: false });

    if (productId) query = query.eq('product_id', productId);
    if (userId) query = query.eq('user_id', userId);
    if (status) query = query.eq('status', status);
    if (paymentStatus) query = query.eq('payment_status', paymentStatus);

    const { data, error } = await query;

    if (error) {
      console.error('Error fetching enrollments:', error);
      return NextResponse.json(
        { error: 'Failed to fetch enrollments' },
        { status: 500 }
      );
    }

    // Each enrollment's CRM tags (enrollments.crm_tag_slugs, saved when it
    // was made). Read on its own so the list still works before that
    // column's SQL has run; then the product's current tags stand in.
    const enrollmentTags = new Map<string, string[]>();
    const ids = (data || []).map((e: any) => e.id);
    for (let i = 0; i < ids.length; i += 500) {
      const { data: tagRows, error: tagErr } = await supabase.from('enrollments').select('id, crm_tag_slugs').in('id', ids.slice(i, i + 500));
      if (tagErr) break;
      for (const r of tagRows ?? []) enrollmentTags.set((r as any).id, ((r as any).crm_tag_slugs ?? []) as string[]);
    }

    // Transform data to match frontend expectations
    let enrollments = (data || []).map((enrollment: any) => {
      // Use product title as the primary name
      // This allows differentiating between multiple products for the same program/course
      let productName = enrollment.product?.title || 'N/A';

      // Determine payment plan info (translation key + data) from either payment_plan template or product
      let paymentPlanKey = 'admin.enrollments.paymentPlan.notAvailable';
      let paymentPlanData: any = {};

      if (enrollment.payment_plan?.plan_name) {
        // If enrollment has a specific payment plan assigned, use it
        paymentPlanKey = 'custom';
        paymentPlanData = { name: enrollment.payment_plan.plan_name };
      } else if (enrollment.product?.payment_model) {
        // Check if product has payment_model set (OLD system or mixed system)
        const model = enrollment.product.payment_model;
        const plan = enrollment.product.payment_plan || {};

        // If product has BOTH payment_model AND alternative_payment_plan_ids:
        // - If product has multiple payment plans (>1) → NEW system with choices
        // - If product has single payment plan (=1) → OLD system that got a plan added later
        // - If payment_plan has data → OLD system with explicit config
        const hasPaymentPlanConfig = plan && Object.keys(plan).length > 0;
        const hasMultiplePlans = enrollment.product?.alternative_payment_plan_ids && enrollment.product.alternative_payment_plan_ids.length > 1;

        if (!hasPaymentPlanConfig && hasMultiplePlans) {
          // NEW SYSTEM: Product has multiple payment plan templates to choose from
          // Show "Multiple plans available" if enrollment doesn't have one selected yet
          paymentPlanKey = 'admin.enrollments.paymentPlan.multiplePlans';
          paymentPlanData = { count: enrollment.product.alternative_payment_plan_ids.length };
        } else if (model === 'one_time') {
          paymentPlanKey = 'admin.enrollments.paymentPlan.oneTime';
        } else if (model === 'deposit_then_plan') {
          paymentPlanKey = 'admin.enrollments.paymentPlan.deposit';
          paymentPlanData = {
            count: plan.installments || 'N',
            frequency: plan.frequency || 'monthly',
            deposit_type: plan.deposit_type,
            deposit_amount: plan.deposit_amount,
            deposit_percentage: plan.deposit_percentage,
            installments: plan.installments,
            installment_amount: plan.installment_amount
          };
        } else if (model === 'subscription') {
          paymentPlanKey = 'admin.enrollments.paymentPlan.subscription';
          paymentPlanData = {
            interval: plan.subscription_interval || 'monthly'
          };
        } else if (model === 'free') {
          paymentPlanKey = 'admin.enrollments.paymentPlan.free';
        } else if (model === 'external') {
          paymentPlanKey = 'admin.enrollments.paymentPlan.external';
        }
      } else if (enrollment.product?.alternative_payment_plan_ids && enrollment.product.alternative_payment_plan_ids.length > 0) {
        // NEW SYSTEM: Product uses payment plan templates (no payment_model)
        // Show "Multiple plans available" if enrollment doesn't have one selected yet
        paymentPlanKey = 'admin.enrollments.paymentPlan.multiplePlans';
        paymentPlanData = { count: enrollment.product.alternative_payment_plan_ids.length };
      } else if (enrollment.product?.default_payment_plan_id) {
        // Legacy: if product has a default payment plan
        paymentPlanKey = 'admin.enrollments.paymentPlan.defaultPlan';
      }

      // MEMORY-BASED WIZARD: Get user data from wizard_profile_data if user doesn't exist yet
      let userName: string;
      let userEmail: string;

      

      if (enrollment.user) {
        // User exists - use user table data
        userName = `${enrollment.user.first_name || ''} ${enrollment.user.last_name || ''}`.trim() || 'Unknown';
        userEmail = enrollment.user.email || '';

      } else if (enrollment.wizard_profile_data) {
        // User doesn't exist yet - use wizard_profile_data
        userName = `${enrollment.wizard_profile_data.first_name || ''} ${enrollment.wizard_profile_data.last_name || ''}`.trim() || 'Unknown';
        userEmail = enrollment.wizard_profile_data.email || '';

      } else {
        // No user data available
        userName = 'Unknown';
        userEmail = '';

      }

      return {
        id: enrollment.id,
        user_id: enrollment.user?.id || '',
        user_name: userName,
        user_email: userEmail,
        product_id: enrollment.product_id,
        product_name: productName,
        // Tags apply only once the client completed the enrollment.
        crm_tag_slugs: appliedEnrollmentTags(enrollment, (() => {
          const own = enrollmentTags.get(enrollment.id);
          if (own && own.length) return own;
          const fromProduct = enrollment.product?.crm_tag_slugs;
          return Array.isArray(fromProduct) ? (fromProduct as string[]) : [];
        })()),
        product_type: enrollment.product?.type || 'N/A',
        payment_plan_id: enrollment.payment_plan_id || '',
        payment_plan_key: paymentPlanKey,
        payment_plan_data: paymentPlanData,
        payment_model: enrollment.product?.payment_model,
        payment_plan: enrollment.product?.payment_plan,
        total_amount: enrollment.total_amount || 0,
        paid_amount: enrollment.paid_amount || 0,
        currency: enrollment.currency || 'USD',
        payment_status: enrollment.payment_status || 'pending',
        status: enrollment.status || 'active',
        enrollment_type: enrollment.enrollment_type || 'self_enrolled',
        next_payment_date: enrollment.next_payment_date,
        payment_start_date: enrollment.payment_start_date,
        enrolled_at: enrollment.enrolled_at,
        created_at: enrollment.created_at || enrollment.enrolled_at,
        expires_at: enrollment.expires_at || null,
        invitation_sent_at: enrollment.invitation_sent_at || null,
        // The client's link while it can still be used, so the admin can copy
        // it and send it themselves (e.g. a product that sends no invitation email).
        enroll_link:
          enrollment.status === 'pending' && enrollment.enrollment_token && (!enrollment.token_expires_at || new Date(enrollment.token_expires_at) > new Date())
            ? `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/enroll/${enrollment.enrollment_token}`
            : null,
        wizard_steps: wizardSteps(enrollment),
        // A sale price, coupon or the team's discount.
        discount: readDiscount(enrollment.discount),
        // The client cancelled it themselves in the portal ("Cancelled by client").
        cancelled_by_client: enrollment.status === 'cancelled' && !!enrollment.payment_metadata?.cancelled_by_client,
        cancellation_reason: enrollment.status === 'cancelled' ? enrollment.payment_metadata?.cancellation_reason || null : null,
      };
    });

    // Apply search filter if provided
    if (search) {
      const searchLower = search.toLowerCase();
      enrollments = enrollments.filter((e: any) =>
        (e.user_name || '').toLowerCase().includes(searchLower) ||
        (e.user_email || '').toLowerCase().includes(searchLower) ||
        (e.product_name || '').toLowerCase().includes(searchLower)
      );
    }

    // Apply program_id filter if provided (filter by program within product)
    if (programId) {
      enrollments = enrollments.filter((e: any) => {
        const enrollment: any = data?.find((d: any) => d.id === e.id);
        // Check if product has a program reference that matches the programId
        return enrollment?.product?.program?.id === programId;
      });
    }

    return NextResponse.json({ enrollments });

  } catch (error) {
    console.error('Error in GET /api/admin/enrollments:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// POST /api/admin/enrollments - Enroll user in product (program/course)
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Verify admin access
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { data: userData } = await supabase
      .from('users')
      .select('role')
      .eq('id', user.id)
      .single();

    if (!userData || !['admin', 'super_admin'].includes(userData.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json();
    const {
      user_id,
      create_new_user,
      new_user,
      product_id,
      payment_plan_id: chosenPlanId,
      status = 'draft',
      waive_payment = false, // Admin override to waive payment requirement
      is_parent = false, // Indicates if this is a parent enrollment (no dashboard access)
      expires_at = null, // Optional expiration date for the enrollment
      // Legacy fields (kept for backwards compatibility)
      email,
      first_name,
      last_name,
      phone,
    } = body;

    // Extract user fields from either new_user object or legacy fields
    const userEmail = new_user?.email || email;
    const userFirstName = new_user?.first_name || first_name;
    const userLastName = new_user?.last_name || last_name;
    const userPhone = new_user?.phone || phone;

    // Either user_id OR user details must be provided
    if (!user_id && (!userEmail || !userFirstName || !userLastName)) {
      return NextResponse.json(
        { error: 'Either user_id OR user details (email, first_name, last_name) are required' },
        { status: 400 }
      );
    }

    if (!product_id) {
      return NextResponse.json(
        { error: 'product_id is required' },
        { status: 400 }
      );
    }

    // Get tenant_id and verify admin user exists in users table
    const { data: adminData } = await supabase
      .from('users')
      .select('id, tenant_id')
      .eq('id', user.id)
      .single();

    if (!adminData) {
      return NextResponse.json(
        { error: 'Admin user not found' },
        { status: 404 }
      );
    }

    // Fetch the product to get pricing information FIRST (validate before creating user)
    const { data: product, error: productError } = await supabase
      .from('products')
      .select('id, title, type, price, currency, payment_model, payment_plan, payment_start_date, default_payment_plan_id, alternative_payment_plan_ids, sale_price, sale_ends_at, sale_label')
      .eq('id', product_id)
      .single();

    if (productError || !product) {
      return NextResponse.json(
        { error: 'Product not found' },
        { status: 404 }
      );
    }

    // The plan: the one the admin chose, else the product's own plan when it
    // has only one (a product with several lets the client choose in the
    // wizard). Without this a plan-template product fell back to its basic
    // payment setting, e.g. charging a pay-per-session package in full upfront.
    const productPlanIds = ((product as any).alternative_payment_plan_ids || []).filter(Boolean) as string[];
    const payment_plan_id: string | null =
      chosenPlanId || (productPlanIds.length <= 1 ? (product as any).default_payment_plan_id || productPlanIds[0] || null : null);

    // Determine total amount based on payment model and admin override
    let totalAmount = 0;
    let currency = product.currency || 'USD';
    let paymentStatus = 'pending';

    if (waive_payment) {
      // Admin override: waive payment requirement (scholarship, staff, etc.)
      totalAmount = 0;
      paymentStatus = 'paid';
    } else if (product.payment_model === 'external') {
      // Paid outside the portal (e.g. Keap): nothing to collect here.
      totalAmount = 0;
      paymentStatus = 'paid';
    } else if (product.payment_model !== 'free') {
      totalAmount = product.price || 0;
      paymentStatus = 'pending';
    } else {
      // Product is free
      totalAmount = 0;
      paymentStatus = 'paid';
    }

    // A discount: the one the team typed, else the product's sale price.
    // Not for free, waived or paid-outside enrollments.
    let discount: Discount | null = null;
    if (!waive_payment && product.payment_model !== 'external' && product.payment_model !== 'free' && totalAmount > 0) {
      const given = adminDiscount(body.discount, Number(product.price) || 0);
      if (given && 'error' in given) {
        return NextResponse.json({ error: given.error }, { status: 400 });
      }
      discount = given ?? saleDiscount(product as any);
      if (discount) {
        totalAmount = discountedTotal(totalAmount, discount);
        // A 100% discount: nothing to pay.
        if (totalAmount === 0) paymentStatus = 'paid';
      }
    }

    // MEMORY-BASED WIZARD APPROACH:
    // - If user_id provided: Use existing user
    // - If no user_id: DO NOT create user yet - store info in wizard_profile_data
    // - User will be created at END of wizard when they complete it
    let finalUserId: string | null = null;
    let wizardProfileData: any = null;

    if (user_id) {
      // Using existing user - verify they exist and fetch their profile
      const { data: existingUser } = await supabase
        .from('users')
        .select('id, email, first_name, last_name, phone, location')
        .eq('id', user_id)
        .eq('tenant_id', adminData.tenant_id)
        .single();

      if (!existingUser) {
        return NextResponse.json(
          { error: 'User not found' },
          { status: 404 }
        );
      }
      finalUserId = user_id;

      // Store existing user's profile in wizard_profile_data
      // This allows wizard to skip profile step if user profile is complete
      wizardProfileData = {
        email: existingUser.email,
        first_name: existingUser.first_name || '',
        last_name: existingUser.last_name || '',
        phone: existingUser.phone || '',
        address: existingUser.location || '', // Using location field from users table
      };

      console.log('[Admin Enrollment] Fetched existing user profile for wizard:', {
        email: existingUser.email,
        has_phone: !!existingUser.phone,
        has_location: !!existingUser.location,
      });
    } else {
      // NO USER_ID - Memory-based wizard approach
      // Check if email already exists first
      const { data: existingUsers } = await supabase
        .from('users')
        .select('id, email')
        .eq('email', userEmail.toLowerCase())
        .eq('tenant_id', adminData.tenant_id);

      if (existingUsers && existingUsers.length > 0) {
        return NextResponse.json(
          { error: `A user with email ${userEmail} already exists in this tenant` },
          { status: 409 }
        );
      }

      // DO NOT create user yet!
      // Store user info in wizard_profile_data for later use
      // User will be created when they complete the wizard
      wizardProfileData = {
        email: userEmail.toLowerCase(),
        first_name: userFirstName,
        last_name: userLastName,
        phone: userPhone || null,
      };

      console.log('[Admin Enrollment] Storing user info in wizard_profile_data for wizard completion:', wizardProfileData);

      // Leave finalUserId as null - enrollment will be linked to user later
      finalUserId = null;
    }

    // Child coaching: coach, the child (existing, or details kept until the
    // wizard creates a new parent's account) and the request it answers.
    const coachingInput = body.coach_id || body.child_id || body.child;
    const coaching = coachingInput
      // Server key: the children table is closed to logins, admins' too.
      ? await prepareCoaching(createAdminClient(), adminData.tenant_id, {
          coach_id: body.coach_id ?? null,
          child_id: body.child_id ?? null,
          child: body.child ?? null,
          parentUserId: finalUserId,
        })
      : null;
    if (coaching && !coaching.ok) {
      return NextResponse.json({ error: coaching.error }, { status: coaching.status });
    }

    // The one rule (lib/payments/openEnrollment): a client has at most one
    // open enrollment per product (per child, for coaching). Instead of a
    // second one, the admin is shown the existing enrollment and can send
    // its link. Cancelled and ended ones are history: a new one is fine. A
    // new person (no account yet) has nothing to compare, so as before. A
    // child whose details wait for the wizard is a new child, so a new
    // package.
    const checkChild = coaching?.ok ? coaching.child_id : null;
    const skipCheck = !finalUserId || (coaching?.ok && !!coaching.pending_child);
    const existingFor = async () =>
      skipCheck
        ? ({ kind: 'start' } as const)
        : startOrContinue(createAdminClient(), {
            tenantId: adminData.tenant_id,
            productId: product_id,
            userId: finalUserId,
            childId: checkChild,
            refreshLink: false,
          });
    const refuse = (found: Exclude<StartOrContinue, { kind: 'start' }>) =>
      found.kind === 'continue'
        ? NextResponse.json(
            {
              code: 'open_enrollment_exists',
              error: "There's already an open enrollment for this client in this product.",
              enrollment_id: found.enrollment.id,
              status: found.enrollment.status,
              has_link: hasWorkingLink(found.enrollment),
            },
            { status: 409 }
          )
        : NextResponse.json(
            {
              code: 'already_enrolled',
              error: 'This client is already enrolled in this product.',
              enrollment_id: found.enrollment.id,
              status: found.enrollment.status,
            },
            { status: 409 }
          );
    const existing = await existingFor();
    if (existing.kind !== 'start') return refuse(existing);

    // Create enrollment
    const enrollmentData: any = {
      tenant_id: adminData.tenant_id,
      user_id: finalUserId, // null if new user (wizard will link later)
      product_id,
      payment_plan_id: payment_plan_id || null,
      total_amount: totalAmount,
      paid_amount: waive_payment ? totalAmount : 0,
      currency,
      status,
      payment_status: paymentStatus,
      payment_waived: waive_payment,
      ...(discount ? { discount } : {}),
      is_parent: is_parent, // Parent enrollments don't grant dashboard access
      enrollment_type: 'admin_assigned',
      created_by: user.id,
      expires_at: expires_at || null,
      payment_start_date: body.payment_start_date || product.payment_start_date || null, // Admin override or copy from product
    };
    if (coaching?.ok) {
      if (coaching.coach_id) enrollmentData.coach_id = coaching.coach_id;
      if (coaching.child_id) enrollmentData.child_id = coaching.child_id;
      if (coaching.pending_child) {
        enrollmentData.payment_metadata = {
          pending_child: coaching.pending_child,
          ...(body.coaching_request_id ? { coaching_request_id: body.coaching_request_id } : {}),
        };
      }
    }

    // Save wizard profile data for both new and existing users
    // - For EXISTING users (finalUserId set): Store complete profile from users table
    //   If profile is complete (has phone, address) → wizard will skip profile step
    //   If profile is incomplete → wizard will show profile step
    // - For NEW users (!finalUserId): Store only email and name
    //   Wizard will always show profile step for phone and address
    if (wizardProfileData) {
      if (finalUserId) {
        // Existing user - store complete profile
        enrollmentData.wizard_profile_data = {
          email: wizardProfileData.email,
          first_name: wizardProfileData.first_name || '',
          last_name: wizardProfileData.last_name || '',
          phone: wizardProfileData.phone || '',
          address: wizardProfileData.address || ''
        };
        console.log('[Admin Enrollment] Saving existing user complete profile for wizard:', {
          email: wizardProfileData.email,
          has_phone: !!wizardProfileData.phone,
          has_address: !!wizardProfileData.address
        });
      } else {
        // New user - store only email and name (user fills phone/address in wizard)
        enrollmentData.wizard_profile_data = {
          email: wizardProfileData.email,
          first_name: wizardProfileData.first_name || '',
          last_name: wizardProfileData.last_name || ''
          // DO NOT include phone, address - user will fill these in wizard
        };
        console.log('[Admin Enrollment] Saving email and name for new user invitation:', {
          email: wizardProfileData.email,
          first_name: wizardProfileData.first_name,
          last_name: wizardProfileData.last_name
        });
      }
    }

    const { data, error } = await supabase
      .from('enrollments')
      .insert(enrollmentData)
      .select(`
        id,
        user_id,
        product_id,
        payment_plan_id,
        total_amount,
        paid_amount,
        currency,
        status,
        payment_status,
        enrolled_at,
        created_at,
        user:users!enrollments_user_id_fkey (
          id,
          first_name,
          last_name,
          email
        ),
        product:products!enrollments_product_id_fkey (
          id,
          title,
          type
        ),
        payment_plan:payment_plans!enrollments_payment_plan_id_fkey (
          id,
          plan_name
        )
      `)
      .single();

    if (error && isUniqueViolation(error)) {
      // An open enrollment for this client was made a moment ago.
      const again = await existingFor();
      if (again.kind !== 'start') return refuse(again);
    }
    if (error || !data) {
      console.error('Error creating enrollment:', error);
      return NextResponse.json(
        { error: error?.message || 'Failed to create enrollment' },
        { status: 500 }
      );
    }

    // Coaching: for a parent who already has an account the child is created
    // now; for a new parent it's created when the wizard makes the account.
    if (coaching?.ok && coaching.pending_child && finalUserId) {
      await attachPendingChild(data.id, finalUserId);
    }
    if (coaching?.ok && body.coaching_request_id) {
      await markRequestHandled(adminData.tenant_id, body.coaching_request_id, user.id);
    }

    // Generate payment schedules if payment is required and not waived
    if (!waive_payment && totalAmount > 0) {
      try {
        // Determine payment plan to use
        let paymentPlan = null;

        if (payment_plan_id) {
          // Fetch the payment plan template
          const { data: planData } = await supabase
            .from('payment_plans')
            .select('*')
            .eq('id', payment_plan_id)
            .eq('tenant_id', adminData.tenant_id)
            .single();

          if (planData) {
            paymentPlan = planData;
          }
        }

        // If no payment plan template, use product's payment model
        if (!paymentPlan && product.payment_model) {
          const paymentConfig = product.payment_plan || {};

          if (product.payment_model === 'one_time') {
            paymentPlan = {
              plan_type: 'one_time',
              currency: product.currency || 'USD',
            };
          } else if (product.payment_model === 'deposit_then_plan') {
            paymentPlan = {
              plan_type: 'deposit',
              deposit_type: paymentConfig.deposit_type || 'percentage',
              deposit_amount: paymentConfig.deposit_amount,
              deposit_percentage: paymentConfig.deposit_percentage,
              installment_count: paymentConfig.installments || 1,
              installment_frequency: paymentConfig.frequency || 'monthly',
              currency: product.currency || 'USD',
            };
          } else if (product.payment_model === 'per_session') {
            // Pay as you go: no schedules; each held session is charged then.
            paymentPlan = { plan_type: 'per_session', session_amount: paymentConfig.session_amount ?? null, currency: product.currency || 'USD' };
          } else if (product.payment_model === 'recurring') {
            paymentPlan = {
              plan_type: 'recurring',
              installment_count: paymentConfig.installments || 1,
              installment_frequency: paymentConfig.frequency || 'monthly',
              currency: product.currency || 'USD',
            };
          }
        }

        // Generate schedules if we have a payment plan
        if (paymentPlan) {
          // Determine start date with priority: enrollment.payment_start_date → product.payment_start_date → now
          // Parse date-only values as local midnight to avoid timezone shifts
          let startDate: Date;
          if (enrollmentData.payment_start_date) {
            const dateOnly = enrollmentData.payment_start_date.split('T')[0];
            startDate = new Date(dateOnly + 'T00:00:00');
          } else if (product.payment_start_date) {
            const dateOnly = product.payment_start_date.split('T')[0];
            startDate = new Date(dateOnly + 'T00:00:00');
          } else {
            startDate = new Date();
          }

          console.log(`[Admin Enrollment] Generating schedules with start date: ${startDate.toISOString()}`);

          // A membership is built from the full price and each charge is
          // discounted; other plans from the (discounted) total.
          const scheduleBase = planTotal((paymentPlan as any).plan_type, totalAmount, Number(product.price) || 0, discount);
          const schedules = generatePaymentSchedules(
            data.id,
            adminData.tenant_id,
            paymentPlan,
            scheduleBase,
            startDate,
            product.currency || 'USD',
            discount
          );

          // Insert schedules into database
          if (schedules && schedules.length > 0) {
            const { error: scheduleError } = await supabase
              .from('payment_schedules')
              .insert(schedules);

            if (scheduleError) {
              console.error('Error creating payment schedules:', scheduleError);
              // Don't fail enrollment creation if schedule generation fails
              // Admin can manually create schedules later
            } else {
              await saveDiscountedMembership(supabase, data.id, paymentPlan as any, scheduleBase, schedules, discount);
              console.log(`[Admin Enrollment] Created ${schedules.length} payment schedules for enrollment ${data.id}`);
            }
          }
        }
      } catch (scheduleError) {
        console.error('Error generating payment schedules:', scheduleError);
        // Don't fail enrollment creation if schedule generation fails
      }
    }

    return NextResponse.json(data, { status: 201 });

  } catch (error) {
    console.error('Error in POST /api/admin/enrollments:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * The enrollment wizard's steps and which are done, worked out the way the
 * wizard itself decides its next step (EnrollmentWizard determineStep), so
 * the drawer can say where a waiting parent stopped.
 */
function wizardSteps(e: any): { key: 'details' | 'contract' | 'payment' | 'account'; done: boolean }[] {
  let profile: any = e.wizard_profile_data || {};
  if (typeof profile === 'string') {
    try {
      profile = JSON.parse(profile);
    } catch {
      profile = {};
    }
  }
  const hasUser = !!e.user?.id;
  const steps: { key: 'details' | 'contract' | 'payment' | 'account'; done: boolean }[] = [
    { key: 'details', done: hasUser || ['first_name', 'last_name', 'email', 'phone', 'address'].every((f) => !!profile[f]) },
  ];
  if (e.product?.requires_signature) steps.push({ key: 'contract', done: e.signature_status === 'completed' });
  const total = Number(e.total_amount || 0);
  if (e.product?.payment_model !== 'free' && total > 0) {
    // Pay as you go: the step only saves a card.
    const perSession = e.product?.payment_model === 'per_session' || e.payment_plan?.plan_type === 'per_session';
    steps.push({ key: 'payment', done: perSession ? !!e.stripe_setup_intent_id : Number(e.paid_amount || 0) >= total });
  }
  steps.push({ key: 'account', done: hasUser });
  return steps;
}
