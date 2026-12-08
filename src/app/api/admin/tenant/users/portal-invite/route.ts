import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { getCurrentTenant } from '@/lib/tenant/detection';
import {
  PORTAL_INVITE_DAYS,
  PORTAL_INVITE_MAX,
  planPortalInvites,
  portalLinkBase,
  previewPortalInvite,
  sendPortalInvites,
} from '@/lib/users/portalInvite';

export const dynamic = 'force-dynamic';
// A big send takes a while (one email after another).
export const maxDuration = 300;

/**
 * POST /api/admin/tenant/users/portal-invite
 * Body: { user_ids: string[], dry_run?: boolean }
 *
 *   dry_run → who would get it and why the others won't, plus the email as the
 *             first person would see it. Sends nothing.
 *   else    → sends each person a "choose a password and sign in" email.
 *
 * Skips people who have signed in before, inactive or suspended people, and
 * people of another school. Enrollments and payments don't change.
 */
export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const [
      {
        data: { user },
      },
      tenant,
    ] = await Promise.all([supabase.auth.getUser(), getCurrentTenant(request)]);
    if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    if (!tenant) return NextResponse.json({ success: false, error: 'Tenant not found' }, { status: 404 });

    const { data: me } = await supabase.from('tenant_users').select('role').eq('tenant_id', tenant.id).eq('user_id', user.id).single();
    if (!me || !['owner', 'admin'].includes(me.role)) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const userIds: string[] = Array.isArray(body?.user_ids) ? body.user_ids.filter((x: unknown) => typeof x === 'string') : [];
    if (!userIds.length) return NextResponse.json({ success: false, error: 'No people chosen' }, { status: 400 });
    if (userIds.length > PORTAL_INVITE_MAX) {
      return NextResponse.json({ success: false, code: 'too_many', max: PORTAL_INVITE_MAX }, { status: 400 });
    }

    const admin = createAdminClient();
    const plan = await planPortalInvites(admin, tenant.id, userIds);
    const organizationName = tenant.name || 'IPS Platform';

    if (body?.dry_run) {
      const preview = await previewPortalInvite(tenant.id, organizationName, plan.send[0]);
      return NextResponse.json({
        success: true,
        data: {
          send: plan.send.length,
          skipped: plan.skipped,
          days: PORTAL_INVITE_DAYS,
          link_base: portalLinkBase(),
          preview: preview ? { subject: preview.subject, html: preview.bodyHtml } : null,
        },
      });
    }

    if (!plan.send.length) return NextResponse.json({ success: true, data: { sent: 0, failed: 0, skipped: plan.skipped } });

    const result = await sendPortalInvites(admin, { tenantId: tenant.id, organizationName, sentBy: user.id, plan });
    if (result.error === 'not_ready') {
      return NextResponse.json({ success: false, code: 'not_ready', error: 'The portal_invitations table is missing' }, { status: 500 });
    }
    if (result.error === 'no_template') {
      return NextResponse.json({ success: false, code: 'no_template', data: result }, { status: 500 });
    }

    await supabase.from('audit_events').insert({
      user_id: user.id,
      event_type: 'CREATE',
      event_category: 'USER_MANAGEMENT',
      resource_type: 'users',
      action: 'Sent portal invitations',
      description: `Portal invitation sent to ${result.sent} people (${result.failed} failed)`,
      risk_level: 'low',
      metadata: { sent: result.sent, failed: result.failed, skipped: plan.skipped },
    });

    return NextResponse.json({ success: true, data: { ...result, skipped: plan.skipped } });
  } catch (error) {
    console.error('[portal-invite] failed:', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
