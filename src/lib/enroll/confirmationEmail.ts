import 'server-only';
import { confirmationOff } from '@/lib/enroll/noEmail';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sendTemplateEmail } from '@/lib/email/emailService';
import { loadSchool, viaLogin } from '@/lib/messaging/deliver';

/**
 * The enrollment confirmation: the email template chosen on the product
 * (Product → Emails, "Enrollment confirmation"; required there), sent the
 * moment the client finishes enrolling. It is a confirmation of what the
 * client just did, so it goes out right away, not in the sending hours of
 * the automatic messages. Sent once per enrollment (kept in
 * payment_metadata.confirmation_sent_at). Never throws: a failure is logged
 * and the enrollment stays complete.
 *
 * Pass the admin (service role) client.
 */
export async function sendEnrollmentConfirmation(
  db: SupabaseClient,
  input: { enrollmentId: string; origin: string },
): Promise<{ sent: boolean; reason?: string }> {
  try {
    const { data: e } = await db
      .from('enrollments')
      .select('id, tenant_id, user_id, total_amount, currency, payment_metadata, product:products!enrollments_product_id_fkey(title, type, metadata, enrollment_confirmation_template_key)')
      .eq('id', input.enrollmentId)
      .maybeSingle();
    if (!e?.user_id) return { sent: false, reason: 'no client' };
    const meta = (e.payment_metadata as Record<string, unknown> | null) ?? {};
    if (meta.confirmation_sent_at) return { sent: false, reason: 'already sent' };

    const product: any = Array.isArray(e.product) ? e.product[0] : e.product;
    // The product is set to send no confirmation email.
    if (confirmationOff(product)) return { sent: false, reason: 'product sends no confirmation' };
    const [{ data: client }, { data: tenant }] = await Promise.all([
      db.from('users').select('id, email, first_name, preferred_language').eq('id', e.user_id).maybeSingle(),
      db.from('tenants').select('name').eq('id', e.tenant_id).maybeSingle(),
    ]);
    if (!client?.email) return { sent: false, reason: 'no email' };

    // The client portal's address (the school's portal URL), through the
    // login page: a client who isn't logged in logs in and lands on their home.
    const base = ((await loadSchool(db, e.tenant_id)).portalBase || input.origin).replace(/\/$/, '');
    // The client portal is Hebrew; an English preference gets the English version.
    const language = client.preferred_language === 'en' ? 'en' : 'he';
    const result = await sendTemplateEmail({
      tenantId: e.tenant_id,
      templateKey: product?.enrollment_confirmation_template_key || 'enrollment.confirmation',
      to: client.email,
      language,
      variables: {
        userId: client.id,
        userName: client.first_name || '',
        productName: product?.title || '',
        productType: product?.type || 'course',
        enrollmentDate: new Date().toISOString(),
        totalAmount: Number(e.total_amount) || 0,
        currency: e.currency || 'USD',
        dashboardUrl: `${base}${viaLogin('/dashboard')}`,
        organizationName: tenant?.name || '',
      },
      priority: 'high',
    }, db);
    if (!result.success) {
      console.error('[enrollment confirmation] not sent:', input.enrollmentId, result.error);
      return { sent: false, reason: result.error };
    }
    await db
      .from('enrollments')
      .update({ payment_metadata: { ...meta, confirmation_sent_at: new Date().toISOString() } })
      .eq('id', e.id);
    return { sent: true };
  } catch (err: any) {
    console.error('[enrollment confirmation] failed:', input.enrollmentId, err?.message ?? err);
    return { sent: false, reason: err?.message };
  }
}
