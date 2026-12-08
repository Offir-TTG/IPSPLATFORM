import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { getUserActivity } from '@/lib/users/user-activity';

export const dynamic = 'force-dynamic';

// GET /api/admin/users/[id]/summary
// Returns the header + summary-chip payload for the per-user activity page.
// Backed by the get_user_summary(uuid) Postgres function so the page paints
// in a single round-trip.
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

    const { data, error } = await supabase
      .rpc('get_user_summary', { p_user_id: params.id });

    if (error) {
      console.error('get_user_summary RPC failed:', error);
      return NextResponse.json(
        { error: 'Failed to load user summary' },
        { status: 500 }
      );
    }

    if (!data || !data.user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // get_user_summary counts only payments tied to an enrollment. Money taken
    // with no enrollment ("Charge a card", an off-schedule payment) is added here.
    const admin = createAdminClient();
    const { data: loose } = await admin
      .from('payments')
      .select('amount, refunded_amount')
      .eq('user_id', params.id)
      .is('enrollment_id', null)
      .in('status', ['paid', 'partially_refunded']);
    const looseSpend = (loose ?? []).reduce((sum: number, p: any) => sum + Number(p.amount || 0) - Number(p.refunded_amount || 0), 0);
    if (looseSpend) data.lifetime_spend = Math.round((Number(data.lifetime_spend || 0) + looseSpend) * 100) / 100;

    // Whether the drawer offers "Delete user": only with no activity at all,
    // never for yourself or a platform super-admin.
    const activity = await getUserActivity(admin, params.id);
    data.deletable = activity.deletable && params.id !== user.id && data.user.role !== 'super_admin';

    // The portal card: never signed in, and the last invitation (if any).
    const [{ data: authUser }, { data: lastInvite }] = await Promise.all([
      admin.auth.admin.getUserById(params.id),
      admin
        .from('portal_invitations')
        .select('sent_at')
        .eq('user_id', params.id)
        .order('sent_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    data.portal = {
      signed_in_at: authUser?.user?.last_sign_in_at ?? null,
      invited_at: lastInvite?.sent_at ?? null,
    };

    return NextResponse.json(data);
  } catch (error) {
    console.error(`Error in GET /api/admin/users/${params.id}/summary:`, error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
