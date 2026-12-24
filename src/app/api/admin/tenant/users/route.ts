import { NextRequest, NextResponse } from 'next/server';
import { createClient, createAdminClient } from '@/lib/supabase/server';
import { getCurrentTenant } from '@/lib/tenant/detection';
import { renderEmailTemplate } from '@/lib/email/renderTemplate';
import { sendEmail } from '@/lib/email/send';
import { CLIENT_ROLES, NEW_CLIENT_ROLE, isClientRole } from '@/lib/auth/roles';

export const dynamic = 'force-dynamic';

// GET - List all users in current tenant
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Who is asking, and which school: both at once (each is a round trip).
    const [
      {
        data: { user },
      },
      tenant,
    ] = await Promise.all([supabase.auth.getUser(), getCurrentTenant(request)]);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (!tenant) {
      return NextResponse.json({ success: false, error: 'Tenant not found' }, { status: 404 });
    }

    // Verify user is admin in this tenant
    const { data: tenantUser } = await supabase
      .from('tenant_users')
      .select('role')
      .eq('tenant_id', tenant.id)
      .eq('user_id', user.id)
      .single();

    if (!tenantUser || !['owner', 'admin'].includes(tenantUser.role)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    // Use the admin client for the listing reads below: when RLS on
    // `tenant_users` / `users` is self-scoped, the cookie client returns
    // only the calling admin's own row, so the list collapses to a single
    // user. Authorization for this list endpoint is already enforced via
    // the role check above, and every query is bounded to `tenant.id`.
    const adminClient = createAdminClient();

    // Get query parameters
    const searchParams = request.nextUrl.searchParams;
    const search = searchParams.get('search');
    const roleFilter = searchParams.get('role');
    const statusFilter = searchParams.get('status');
    const sortBy = searchParams.get('sortBy') || 'joined_at';
    const sortOrder = searchParams.get('sortOrder') || 'desc';
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');

    const statusValue = statusFilter === 'active' || statusFilter === 'inactive' || statusFilter === 'suspended' ? statusFilter : null;
    // "Enrolled in" (an active enrollment in this product) and "Never signed in to the portal".
    const productFilter = searchParams.get('product_id');
    const neverSignedIn = searchParams.get('portal') === 'never';
    // All matching ids instead of a page, for "select everyone in the filter".
    const idsOnly = searchParams.get('ids_only') === '1';

    // Build query for tenant_users. Normally without the status filter, so
    // each status can be counted from the same rows (filtered below).
    const buildQuery = (withStatus: boolean) => {
      let query = adminClient
        .from('tenant_users')
        .select('*', { count: 'exact' })
        .eq('tenant_id', tenant.id);
      // One role, or several separated by commas (e.g. "instructor,admin").
      const roles = roleFilter ? roleFilter.split(',').map((r) => r.trim()).filter(Boolean) : [];
      if (roles.length === 1) query = isClientRole(roles[0]) ? query.in('role', [...CLIENT_ROLES]) : query.eq('role', roles[0]);
      else if (roles.length > 1) query = query.in('role', roles.flatMap((r) => (isClientRole(r) ? [...CLIENT_ROLES] : [r])));
      if (withStatus && statusValue) query = query.eq('status', statusValue);
      const ascending = sortOrder === 'asc';
      return sortBy === 'role' ? query.order('role', { ascending }) : query.order('joined_at', { ascending });
    };

    // Fetch tenant_users
    let { data: tenantUsersData, error, count: totalCount } = await buildQuery(false);
    // Every row came back (the database returns at most 1,000 per request),
    // so counts made from these rows are exact.
    const complete = !error && (totalCount ?? tenantUsersData?.length ?? 0) <= (tenantUsersData?.length ?? 0);
    // Too many to read at once: filter by status in the database, as before.
    if (!error && !complete && statusValue) {
      ({ data: tenantUsersData, error, count: totalCount } = await buildQuery(true));
    }

    if (error) {
      console.error('Error fetching tenant users:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch users' },
        { status: 500 }
      );
    }

    if (!tenantUsersData || tenantUsersData.length === 0) {
      return NextResponse.json({
        success: true,
        data: {
          users: [],
          pagination: {
            total: 0,
            page,
            limit,
            totalPages: 0,
          },
          counts: { all: 0, active: 0, inactive: 0, suspended: 0 },
        },
      });
    }

    // Get user IDs
    const userIds = tenantUsersData.map((tu) => tu.user_id);

    // Fetch user details from users table (admin client — see note above).
    const { data: usersData, error: usersError } = await adminClient
      .from('users')
      .select('*')
      .in('id', userIds);

    if (usersError) {
      console.error('Error fetching users:', usersError);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch user details' },
        { status: 500 }
      );
    }

    // Create a map of user details
    const usersMap = new Map(usersData?.map((u) => [u.id, u]) || []);

    // Merge tenant_users with user details, dropping orphans where the
    // matching `users` row no longer exists. Surface them in the server
    // log so the data inconsistency can be cleaned up — the UI can't
    // render or act on a row that has no name / email / auth account.
    const orphanedUserIds: string[] = [];
    let tenantUsers = tenantUsersData
      .map((tu) => {
        const userRow = usersMap.get(tu.user_id);
        if (!userRow) {
          orphanedUserIds.push(tu.user_id);
          return null;
        }
        return { ...tu, users: userRow };
      })
      .filter((tu): tu is NonNullable<typeof tu> => tu !== null);

    if (orphanedUserIds.length > 0) {
      console.warn(
        `[tenant/users] Dropped ${orphanedUserIds.length} orphaned tenant_users row(s) for tenant ${tenant.id}: user_ids=${orphanedUserIds.join(',')}`
      );
    }

    // Apply search filter
    if (search) {
      const searchLower = search.toLowerCase();
      tenantUsers = tenantUsers.filter((tu) => {
        const firstName = tu.users?.first_name?.toLowerCase() || '';
        const lastName = tu.users?.last_name?.toLowerCase() || '';
        const email = tu.users?.email?.toLowerCase() || '';
        return (
          firstName.includes(searchLower) ||
          lastName.includes(searchLower) ||
          email.includes(searchLower)
        );
      });
    }

    // Enrolled in a product: an active enrollment in it.
    if (productFilter) {
      const enrolled = new Set<string>();
      const ids = tenantUsers.map((tu) => tu.user_id);
      for (let i = 0; i < ids.length; i += 200) {
        const { data: rows } = await adminClient
          .from('enrollments')
          .select('user_id')
          .eq('tenant_id', tenant.id)
          .eq('product_id', productFilter)
          .eq('status', 'active')
          .in('user_id', ids.slice(i, i + 200));
        for (const r of rows ?? []) if (r.user_id) enrolled.add(r.user_id);
      }
      tenantUsers = tenantUsers.filter((tu) => enrolled.has(tu.user_id));
    }

    // When each person last signed in (Supabase's own record: users has no such
    // column, so "Last active" read nothing) and when they were last invited.
    const { lastSignIns, lastInvites } = await import('@/lib/users/portalInvite');
    const [signIns, invites] = await Promise.all([
      lastSignIns(adminClient),
      lastInvites(adminClient, tenant.id, tenantUsers.map((tu) => tu.user_id)),
    ]);
    tenantUsers = tenantUsers.map((tu) => ({
      ...tu,
      users: { ...tu.users, last_sign_in_at: signIns.get(tu.user_id) ?? null },
      portal_invited_at: invites.get(tu.user_id) ?? null,
    }));
    const neverCount = tenantUsers.filter((tu) => !tu.users.last_sign_in_at).length;
    if (neverSignedIn) tenantUsers = tenantUsers.filter((tu) => !tu.users.last_sign_in_at);

    // Status counts for this search and role, then the status filter.
    const counts = complete
      ? {
          all: tenantUsers.length,
          active: tenantUsers.filter((tu) => tu.status === 'active').length,
          inactive: tenantUsers.filter((tu) => tu.status === 'inactive').length,
          suspended: tenantUsers.filter((tu) => tu.status === 'suspended').length,
          never: neverCount,
        }
      : undefined;
    if (statusValue && complete) {
      tenantUsers = tenantUsers.filter((tu) => tu.status === statusValue);
    }

    if (idsOnly) {
      return NextResponse.json({ success: true, data: { ids: tenantUsers.map((tu) => tu.user_id) } });
    }

    const count = search || productFilter || neverSignedIn || (statusValue && complete) ? tenantUsers.length : totalCount || 0;

    // Apply pagination
    const from = (page - 1) * limit;
    const to = from + limit;
    tenantUsers = tenantUsers.slice(from, to);

    // Calculate pagination info
    const totalPages = count ? Math.ceil(count / limit) : 0;

    return NextResponse.json({
      success: true,
      data: {
        users: tenantUsers || [],
        pagination: {
          total: count || 0,
          page,
          limit,
          totalPages,
        },
        // Left out when not every row could be read; the page then counts separately.
        ...(counts ? { counts } : {}),
      },
    });
  } catch (error) {
    console.error('Get tenant users error:', error);
    return NextResponse.json(
      { success: false, error: 'An error occurred while fetching users' },
      { status: 500 }
    );
  }
}

// POST - Create/invite a new user
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();

    // Check authentication
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    // Get current tenant
    const tenant = await getCurrentTenant(request);
    if (!tenant) {
      return NextResponse.json({ success: false, error: 'Tenant not found' }, { status: 404 });
    }

    // Verify user is admin in this tenant
    const { data: tenantUser } = await supabase
      .from('tenant_users')
      .select('role')
      .eq('tenant_id', tenant.id)
      .eq('user_id', user.id)
      .single();

    if (!tenantUser || !['owner', 'admin'].includes(tenantUser.role)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    // Get request body
    const body = await request.json();
    const { email, first_name, last_name, phone, role, password, language, send_email = true } = body;

    // Validate required fields
    if (!email || !first_name || !last_name || !password) {
      console.error('Missing required fields:', { email: !!email, first_name: !!first_name, last_name: !!last_name, password: !!password });
      return NextResponse.json(
        { success: false, error: 'Missing required fields' },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { success: false, error: 'Password must be at least 8 characters' },
        { status: 400 }
      );
    }

    // Check if email already exists in this tenant
    const { data: existingUsers } = await supabase
      .from('users')
      .select('id, email')
      .eq('email', email.toLowerCase())
      .eq('tenant_id', tenant.id);

    if (existingUsers && existingUsers.length > 0) {
      return NextResponse.json(
        { success: false, error: `A user with email ${email} already exists` },
        { status: 409 }
      );
    }

    // Create the user in Supabase Auth using admin client
    const adminClient = createAdminClient();
    const { data: authData, error: authError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true, // Auto-confirm email
      user_metadata: {
        first_name,
        last_name,
        phone: phone || null,
      },
    });

    if (authError || !authData.user) {
      console.error('Error creating auth user:', authError);
      return NextResponse.json(
        { success: false, error: authError?.message || 'Failed to create user' },
        { status: 400 }
      );
    }

    // Create user record in users table. The caller was checked as owner/admin
    // above; the record is written with the server client, as signup and
    // invitation accept do (the signed-in admin's own access is refused by RLS).
    const { error: userError } = await adminClient.from('users').insert({
      id: authData.user.id,
      email,
      first_name,
      last_name,
      phone: phone || null,
      tenant_id: tenant.id,
      role: role || NEW_CLIENT_ROLE,
      status: 'active',
    });

    if (userError) {
      console.error('Error creating user record:', userError);
      console.error('User record details:', { id: authData.user.id, email, first_name, last_name, tenant_id: tenant.id });
      // Try to delete the auth user if user record creation failed
      await adminClient.auth.admin.deleteUser(authData.user.id);
      return NextResponse.json(
        { success: false, error: `Failed to create user record: ${userError.message}` },
        { status: 500 }
      );
    }

    // Add user to tenant with specified role
    const { error: tenantUserError } = await adminClient.from('tenant_users').insert({
      tenant_id: tenant.id,
      user_id: authData.user.id,
      role: role || NEW_CLIENT_ROLE,
      status: 'active',
      joined_at: new Date().toISOString(),
    });

    if (tenantUserError) {
      console.error('Error adding user to tenant:', tenantUserError);
      // Cleanup: delete user and auth user
      await adminClient.from('users').delete().eq('id', authData.user.id);
      await adminClient.auth.admin.deleteUser(authData.user.id);
      return NextResponse.json(
        { success: false, error: `Failed to add user to tenant: ${tenantUserError.message}` },
        { status: 500 }
      );
    }

    // ─── Cross-platform person identity ─────────────────────────────
    // Admin-created user: resolve person_id via IParentingSchool's
    // get-or-create so the user gets linked to their existing
    // crm_contact (or creates one if the email is new). Best-effort —
    // a failed cross-app call queues an enrollment_pending event for
    // later resolution; never blocks the admin "create user" action.
    try {
      const { attachPersonIdentity } = await import('@/lib/persons/attach-identity');
      await attachPersonIdentity({
        supabase: adminClient,
        userId: authData.user.id,
        email,
        firstName: first_name ?? null,
        lastName: last_name ?? null,
        phone: phone ?? null,
        // Admin-created users are treated as enrolled the moment the
        // admin adds them — they have an account, role, and tenant
        // assignment already.
        emitEnrolledEvent: true,
      });
    } catch (identityError) {
      console.error('[admin/tenant/users] person-identity attach failed:', identityError);
    }

    // Send welcome email with login credentials (if requested)
    if (send_email) {
      try {
        // Get current user info for adminName
        const { data: currentUser } = await supabase
          .from('users')
          .select('first_name, last_name')
          .eq('id', user.id)
          .single();

        const adminName = currentUser
          ? `${currentUser.first_name} ${currentUser.last_name}`.trim()
          : undefined;

        // Render email template
        const renderedEmail = await renderEmailTemplate({
          templateKey: 'system.user_invitation',
          tenantId: tenant.id,
          languageCode: (language as 'en' | 'he') || 'en',
          variables: {
            userName: first_name,
            userEmail: email,
            temporaryPassword: password,
            role: role || NEW_CLIENT_ROLE,
            organizationName: tenant.name,
            loginUrl: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/login`,
            adminName,
          },
        });

        if (renderedEmail) {
          const sent = await sendEmail({
            to: email,
            subject: renderedEmail.subject,
            html: renderedEmail.bodyHtml,
            text: renderedEmail.bodyText,
            tenantId: tenant.id, // the email settings are saved per tenant
          });
          // In Communications > Send log, as a system message.
          const { logDirectEmail } = await import('@/lib/messaging/deliver');
          await logDirectEmail({ tenantId: tenant.id, userId: authData.user.id, toEmail: email, title: renderedEmail.subject, ok: !!sent.success, error: sent.error });
          console.log('✅ Welcome email sent to:', email);
        } else {
          console.warn('⚠️ Could not render welcome email template');
        }
      } catch (emailError) {
        // Don't fail user creation if email fails
        console.error('❌ Error sending welcome email:', emailError);
      }
    } else {
      console.log('📧 Email sending skipped by admin');
    }

    // Log audit event
    await supabase.from('audit_events').insert({
      user_id: user.id,
      event_type: 'CREATE',
      event_category: 'USER_MANAGEMENT',
      resource_type: 'users',
      resource_id: authData.user.id,
      action: 'Invited new user',
      description: `Invited user: ${email} with role: ${role || NEW_CLIENT_ROLE}`,
      risk_level: 'medium',
    });

    return NextResponse.json({
      success: true,
      message: 'User invited successfully',
      data: {
        id: authData.user.id,
        email,
        first_name,
        last_name,
        role: role || NEW_CLIENT_ROLE,
      },
    });
  } catch (error) {
    console.error('Error inviting user:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
