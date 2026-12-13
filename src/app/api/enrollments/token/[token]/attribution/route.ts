import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';

/**
 * POST /api/enrollments/token/:token/attribution
 *
 * Where the visitor came from (utm_*, first page, referrer), sent by the
 * enrollment page (components/enroll/RememberAttribution). Kept on the
 * enrollment as payment_metadata.attribution; the first answer stays. It goes
 * to the website's CRM with the purchase, as the contact's "Came from".
 */
const FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'landing_page', 'referrer_url', 'from_page'] as const;

export async function POST(request: NextRequest, { params }: { params: { token: string } }) {
  const body = await request.json().catch(() => null);
  const attribution: Record<string, string> = {};
  for (const k of FIELDS) {
    const v = body?.[k];
    if (typeof v === 'string' && v.trim()) attribution[k] = v.trim().slice(0, k.startsWith('utm_') ? 200 : 1024);
  }
  if (!Object.keys(attribution).length) return NextResponse.json({ ok: true, saved: false });

  const db = createAdminClient();
  const { data: enrollment } = await db
    .from('enrollments')
    .select('id, status, payment_metadata')
    .eq('enrollment_token', params.token)
    .maybeSingle();
  if (!enrollment) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const meta = (enrollment.payment_metadata ?? {}) as Record<string, unknown>;
  if (meta.attribution) return NextResponse.json({ ok: true, saved: false });
  const { error } = await db
    .from('enrollments')
    .update({ payment_metadata: { ...meta, attribution: { ...attribution, at: new Date().toISOString() } } })
    .eq('id', enrollment.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, saved: true });
}
