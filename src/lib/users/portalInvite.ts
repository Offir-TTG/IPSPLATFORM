import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { renderEmailTemplate } from '@/lib/email/renderTemplate';
import { sendEmail } from '@/lib/email/send';

/**
 * Portal invitations: an email to a client who already has an account (and
 * usually an enrollment) but has never signed in, with a "choose a password
 * and sign in" button. Sent from Settings > Users, to one person or many.
 * Nothing about enrollments or payments changes.
 *
 * The email links to /welcome/<token> on the portal. That page stays valid for
 * 14 days (Supabase's own password links last a day at most) and makes a fresh
 * password link each time it is opened, so a mail scanner opening it first
 * does no harm.
 */

export const PORTAL_INVITE_TEMPLATE = 'system.portal_invitation';
export const PORTAL_INVITE_DAYS = 14;
/** At most this many people per send. */
export const PORTAL_INVITE_MAX = 300;

const LIVE_PORTAL = 'https://portal.iparentingschool.com';

/**
 * Where the email's link points. UAT is private (Vercel sign-in), and clients
 * can't open it, so a send from UAT links to the live portal. On the live
 * portal and on a computer: the site's own address.
 */
export function portalLinkBase(): string {
  const own = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/+$/, '');
  if (process.env.VERCEL_ENV === 'preview') return LIVE_PORTAL;
  return own || LIVE_PORTAL;
}

export const hashInviteToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

/** When each sign-in account last signed in (Supabase's own record; users has no such column). */
export async function lastSignIns(admin: SupabaseClient): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) {
      console.error('[portal-invite] listUsers failed:', error.message);
      break;
    }
    for (const u of data.users) out.set(u.id, u.last_sign_in_at ?? null);
    if (data.users.length < 1000) break;
  }
  return out;
}

/** The last invitation sent to each of these people. Empty before the table exists. */
export async function lastInvites(admin: SupabaseClient, tenantId: string, userIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 200) {
    const { data, error } = await admin
      .from('portal_invitations')
      .select('user_id, sent_at')
      .eq('tenant_id', tenantId)
      .in('user_id', userIds.slice(i, i + 200))
      .order('sent_at', { ascending: false });
    if (error) return out;
    for (const r of data ?? []) if (!out.has(r.user_id)) out.set(r.user_id, r.sent_at);
  }
  return out;
}

export type InvitePlan = {
  send: { id: string; email: string; first_name: string | null; language: 'he' | 'en' }[];
  skipped: { signed_in: number; inactive: number; no_email: number; not_found: number };
};

/** Who of these people would get an invitation, and why the others won't. */
export async function planPortalInvites(admin: SupabaseClient, tenantId: string, userIds: string[]): Promise<InvitePlan> {
  const ids = Array.from(new Set(userIds)).slice(0, PORTAL_INVITE_MAX);
  const plan: InvitePlan = { send: [], skipped: { signed_in: 0, inactive: 0, no_email: 0, not_found: 0 } };
  if (!ids.length) return plan;

  const [{ data: links }, { data: users }, signIns] = await Promise.all([
    admin.from('tenant_users').select('user_id, status').eq('tenant_id', tenantId).in('user_id', ids),
    admin.from('users').select('id, email, first_name, preferred_language').in('id', ids),
    lastSignIns(admin),
  ]);
  const status = new Map((links ?? []).map((l) => [l.user_id, l.status as string]));
  const byId = new Map((users ?? []).map((u) => [u.id, u]));

  for (const id of ids) {
    const u = byId.get(id);
    // Only people of this school.
    if (!u || !status.has(id)) plan.skipped.not_found++;
    else if (status.get(id) === 'inactive' || status.get(id) === 'suspended') plan.skipped.inactive++;
    else if (signIns.get(id)) plan.skipped.signed_in++;
    else if (!u.email) plan.skipped.no_email++;
    else plan.send.push({ id, email: u.email, first_name: u.first_name ?? null, language: u.preferred_language === 'en' ? 'en' : 'he' });
  }
  return plan;
}

async function renderInvite(tenantId: string, organizationName: string, person: { first_name: string | null; email: string; language: 'he' | 'en' }, inviteUrl: string) {
  return renderEmailTemplate({
    templateKey: PORTAL_INVITE_TEMPLATE,
    tenantId,
    languageCode: person.language,
    variables: {
      userName: person.first_name || person.email.split('@')[0],
      organizationName,
      inviteUrl,
      expiresInDays: PORTAL_INVITE_DAYS,
      portalUrl: portalLinkBase(),
    },
  });
}

/** The email as the first person would get it, with a link that goes nowhere. */
export async function previewPortalInvite(tenantId: string, organizationName: string, person: InvitePlan['send'][number] | undefined) {
  const sample = person ?? { first_name: 'Dana', email: 'dana@example.com', language: 'he' as const };
  return renderInvite(tenantId, organizationName, sample, `${portalLinkBase()}/welcome/preview`);
}

/** Sends the invitations. Each one gets its own link, saved as a hash. */
export async function sendPortalInvites(
  admin: SupabaseClient,
  args: { tenantId: string; organizationName: string; sentBy: string; plan: InvitePlan },
): Promise<{ sent: number; failed: number; error?: 'not_ready' | 'no_template' }> {
  const { tenantId, organizationName, sentBy, plan } = args;
  let sent = 0;
  let failed = 0;
  const { logDirectEmail } = await import('@/lib/messaging/deliver');

  for (const person of plan.send) {
    const token = crypto.randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + PORTAL_INVITE_DAYS * 86400000).toISOString();
    const { data: row, error: insertError } = await admin
      .from('portal_invitations')
      .insert({ tenant_id: tenantId, user_id: person.id, token_hash: hashInviteToken(token), expires_at: expires, sent_by: sentBy })
      .select('id')
      .single();
    if (insertError || !row) {
      console.error('[portal-invite] could not save the invitation:', insertError?.message);
      // The table isn't there yet: nothing can be sent.
      if (sent === 0 && failed === 0) return { sent: 0, failed: plan.send.length, error: 'not_ready' };
      failed++;
      continue;
    }

    const inviteUrl = `${portalLinkBase()}/welcome/${token}`;
    const rendered = await renderInvite(tenantId, organizationName, person, inviteUrl);
    if (!rendered) {
      await admin.from('portal_invitations').delete().eq('id', row.id);
      return { sent, failed: failed + (plan.send.length - sent - failed), error: 'no_template' };
    }
    // tenantId: the school's own mail settings (Resend / SMTP). Without it nothing
    // is found, and on a computer the email is only printed in the terminal.
    const result = await sendEmail({ tenantId, to: person.email, subject: rendered.subject, html: rendered.bodyHtml, text: rendered.bodyText });
    await admin.from('portal_invitations').update({ email_ok: !!result.success }).eq('id', row.id);
    // In Communications > Send log, as a system message.
    // The copy kept for the send log has the personal link taken out: opening
    // it from the admin must not sign anyone in as this person.
    const hide = (s: string) => s.split(inviteUrl).join(`${portalLinkBase()}/welcome/…`);
    await logDirectEmail({
      tenantId,
      userId: person.id,
      toEmail: person.email,
      title: rendered.subject,
      ok: !!result.success,
      error: result.error,
      email: { html: hide(rendered.bodyHtml), text: hide(rendered.bodyText ?? ''), toName: person.first_name, messageId: result.messageId },
    });
    if (result.success) sent++;
    else failed++;
  }
  return { sent, failed };
}
