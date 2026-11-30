import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { createAdminClient } from '@/lib/supabase/server';
import { sendEmail } from '@/lib/email/send';
import { NEW_CLIENT_ROLE } from '@/lib/auth/roles';

export const dynamic = 'force-dynamic';

/**
 * A directory expert's portal account, asked by IParentingSchool (where the
 * directory lives) when the school connects an expert to their contact.
 *
 *   POST /api/admin/persons/expert-account
 *   Authorization: Bearer <CRM_LOOKUP_SECRET>
 *   { action: 'status' | 'invite', person_id, email, first_name, last_name, phone }
 *
 *   status → { hasAccount, avatarUrl }
 *   invite → creates the account (client) and emails a link to choose a
 *            password. Already has one: { hasAccount: true, invited: false }.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRM_LOOKUP_SECRET;
  if (!secret) return NextResponse.json({ error: 'CRM_LOOKUP_SECRET is not configured' }, { status: 500 });
  if ((request.headers.get('authorization') ?? '') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    person_id?: string | null;
    email?: string;
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
  } | null;
  const email = body?.email?.trim().toLowerCase() ?? '';
  if (!body?.action || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'action and a valid email are required' }, { status: 400 });
  }

  const admin = createAdminClient();
  let existing: { id: string; avatar_url: string | null } | null = null;
  if (body.person_id) {
    const { data } = await admin.from('users').select('id, avatar_url').eq('person_id', body.person_id).limit(1).maybeSingle();
    existing = data;
  }
  if (!existing) {
    const { data } = await admin.from('users').select('id, avatar_url').ilike('email', email).limit(1).maybeSingle();
    existing = data;
  }

  if (body.action === 'status') {
    return NextResponse.json({ hasAccount: !!existing, avatarUrl: existing?.avatar_url ?? null });
  }
  if (body.action !== 'invite') return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  if (existing) return NextResponse.json({ hasAccount: true, invited: false, avatarUrl: existing.avatar_url ?? null });

  // The school's tenant: the default one, else the only one.
  const slug = process.env.NEXT_PUBLIC_DEFAULT_TENANT_SLUG || 'default';
  let { data: tenant } = await admin.from('tenants').select('id, name').eq('slug', slug).maybeSingle();
  if (!tenant) ({ data: tenant } = await admin.from('tenants').select('id, name').order('created_at').limit(1).maybeSingle());
  if (!tenant) return NextResponse.json({ error: 'No tenant found' }, { status: 500 });

  const firstName = body.first_name?.trim() || email.split('@')[0];
  const lastName = body.last_name?.trim() || '';
  // A random password nobody knows; they choose their own from the email.
  const { data: auth, error: authError } = await admin.auth.admin.createUser({
    email,
    password: randomBytes(24).toString('base64url'),
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: lastName, phone: body.phone || null },
  });
  if (authError || !auth.user) {
    return NextResponse.json({ error: authError?.message || 'The account could not be created' }, { status: 400 });
  }
  const userId = auth.user.id;
  const { error: userError } = await admin.from('users').insert({
    id: userId,
    email,
    first_name: firstName,
    last_name: lastName,
    phone: body.phone || null,
    tenant_id: tenant.id,
    role: NEW_CLIENT_ROLE,
    status: 'active',
    person_id: body.person_id || null,
  });
  if (userError) {
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json({ error: `The account could not be created: ${userError.message}` }, { status: 500 });
  }
  const { error: tuError } = await admin.from('tenant_users').insert({
    tenant_id: tenant.id,
    user_id: userId,
    role: NEW_CLIENT_ROLE,
    status: 'active',
    joined_at: new Date().toISOString(),
  });
  if (tuError) {
    await admin.from('users').delete().eq('id', userId);
    await admin.auth.admin.deleteUser(userId);
    return NextResponse.json({ error: `The account could not be created: ${tuError.message}` }, { status: 500 });
  }

  // A link to choose a password (same flow as "forgot password").
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '');
  const confirmUrl = `${siteUrl}/reset-password/confirm`;
  const { data: link } = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: confirmUrl } });
  const token = link?.properties?.hashed_token;
  const setPasswordUrl = token ? `${confirmUrl}?token_hash=${encodeURIComponent(token)}&type=recovery` : `${siteUrl}/login`;

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const subject = 'הזמנה לעדכן את הפרופיל שלכם במאגר המדריכות';
  const html = `<div dir="rtl" style="font-family:Rubik,Arial,sans-serif;color:#221a2e;max-width:560px;margin:0 auto">
<div style="background:#5b3a8e;color:#fff;padding:18px 24px;border-radius:16px 16px 0 0;font-size:18px;font-weight:700">הפרופיל שלכם במאגר המדריכות</div>
<div style="background:#fff;border:1px solid #e9e3f1;border-top:0;border-radius:0 0 16px 16px;padding:22px 24px;line-height:1.7">
<p style="margin:0 0 12px">היי ${esc(firstName)},</p>
<p style="margin:0 0 12px">הפרופיל שלכם מופיע במאגר המדריכות של ${esc(tenant.name || 'בית הספר')}. מעכשיו אפשר לעדכן אותו בעצמכם בפורטל: תמונה, טקסט, פרטי התקשרות ותחומי עיסוק. כל שינוי עובר אלינו לאישור לפני שהוא עולה לאתר.</p>
<p style="margin:0 0 18px">בפורטל תראו גם את הפניות שקיבלתם ואת מספר הצפיות בפרופיל.</p>
<p style="margin:0"><a href="${setPasswordUrl}" style="display:inline-block;background:#5b3a8e;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:12px">כניסה לפורטל ובחירת סיסמה</a></p>
<p style="margin:16px 0 0;color:#73698a;font-size:13px">הקישור אישי. אחרי בחירת הסיסמה נכנסים עם כתובת האימייל הזו.</p>
</div></div>`;
  const text = `היי ${firstName},

הפרופיל שלכם מופיע במאגר המדריכות. מעכשיו אפשר לעדכן אותו בעצמכם בפורטל; כל שינוי עובר אלינו לאישור לפני שהוא עולה לאתר.

כניסה לפורטל ובחירת סיסמה:
${setPasswordUrl}
`;
  const sent = await sendEmail({ to: email, subject, html, text, tenantId: tenant.id });
  try {
    const { logDirectEmail } = await import('@/lib/messaging/deliver');
    await logDirectEmail({ tenantId: tenant.id, userId, toEmail: email, title: subject, ok: !!sent.success, error: sent.error });
  } catch {
    // The log is a nice-to-have.
  }
  if (!sent.success) return NextResponse.json({ error: 'The account was created, but the email could not be sent.' }, { status: 502 });
  return NextResponse.json({ hasAccount: true, invited: true, avatarUrl: null });
}
