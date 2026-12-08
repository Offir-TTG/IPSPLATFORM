import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { hashInviteToken } from '@/lib/users/portalInvite';

export const dynamic = 'force-dynamic';

/**
 * GET /welcome/<token>: the button in a portal invitation email.
 *
 * A valid, unexpired invitation for someone who hasn't signed in since it was
 * sent → a fresh password link → the portal's "choose a new password" page.
 * The password link is used only by that page's script, so a mail scanner
 * opening this address first doesn't spend it, and every click makes a new one.
 * Expired, unknown, or already signed in → a short page that points to sign-in.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const origin = request.nextUrl.origin;
  const admin = createAdminClient();

  const { data: invite } = await admin
    .from('portal_invitations')
    .select('id, user_id, expires_at, sent_at, used_at')
    .eq('token_hash', hashInviteToken(token || ''))
    .maybeSingle();
  if (!invite || new Date(invite.expires_at).getTime() < Date.now()) return page(origin, 'expired');

  const { data: authUser } = await admin.auth.admin.getUserById(invite.user_id);
  const account = authUser?.user;
  const email = account?.email;
  if (!account || !email) return page(origin, 'expired');
  // Already in since this invitation: the link no longer resets the password.
  const lastIn = account.last_sign_in_at;
  if (lastIn && new Date(lastIn).getTime() > new Date(invite.sent_at).getTime()) return page(origin, 'signed_in');

  const { data: link, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
  const hashed = link?.properties?.hashed_token;
  if (error || !hashed) {
    console.error('[welcome] could not make a password link:', error?.message);
    return page(origin, 'error');
  }
  if (!invite.used_at) await admin.from('portal_invitations').update({ used_at: new Date().toISOString() }).eq('id', invite.id);

  const target = new URL('/reset-password/confirm', origin);
  target.searchParams.set('token_hash', hashed);
  target.searchParams.set('type', 'recovery');
  return NextResponse.redirect(target, { status: 303 });
}

/** The portal is in Hebrew only. */
function page(origin: string, kind: 'expired' | 'signed_in' | 'error') {
  const text = {
    expired: ['הקישור כבר לא בתוקף', 'אפשר לבחור סיסמה חדשה דרך "שכחתי סיסמה", או לבקש מאיתנו הזמנה חדשה.'],
    signed_in: ['כבר נכנסת לפורטל', 'אפשר להיכנס עם האימייל והסיסמה. שכחת את הסיסמה? אפשר לבחור חדשה.'],
    error: ['משהו השתבש', 'כדאי לנסות שוב בעוד רגע, או לבחור סיסמה דרך "שכחתי סיסמה".'],
  }[kind];
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${text[0]}</title></head>
<body style="margin:0;font-family:system-ui,Arial,sans-serif;background:#f6f4f9;color:#1f1a24;display:grid;place-items:center;min-height:100vh">
<main style="max-width:420px;margin:24px;background:#fff;border-radius:16px;padding:28px;box-shadow:0 2px 12px rgba(0,0,0,.06)">
<h1 style="margin:0 0 8px;font-size:22px">${text[0]}</h1>
<p style="margin:0 0 20px;line-height:1.6;color:#4b4455">${text[1]}</p>
<p style="margin:0;display:flex;gap:16px;flex-wrap:wrap"><a href="${origin}/login" style="background:#6b3f8f;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">כניסה לפורטל</a>
<a href="${origin}/reset-password" style="color:#6b3f8f;padding:12px 0;font-weight:700">שכחתי סיסמה</a></p>
</main></body></html>`;
  return new NextResponse(html, { status: kind === 'error' ? 500 : 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
