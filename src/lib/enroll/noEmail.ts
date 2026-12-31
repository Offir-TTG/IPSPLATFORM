/**
 * "Don't send" for a product's enrollment invitation and confirmation emails
 * (the product's Email templates step).
 *
 * The template columns may only hold a real email template (a database rule),
 * so "don't send" is kept in the product's metadata: no_invitation_email /
 * no_confirmation_email. In the product form the choice shows as the template
 * key NO_EMAIL, turned into the metadata flag on save and back on load.
 */
export const NO_EMAIL = 'none';

type ProductEmails = {
  metadata?: Record<string, any> | null;
  enrollment_invitation_template_key?: string | null;
  enrollment_confirmation_template_key?: string | null;
};

/** The product sends no invitation email: the admin copies the link and sends it. */
export const invitationOff = (p?: ProductEmails | null) =>
  !!p && (p.metadata?.no_invitation_email === true || p.enrollment_invitation_template_key === NO_EMAIL);

/** The product sends no confirmation email when the client finishes enrolling. */
export const confirmationOff = (p?: ProductEmails | null) =>
  !!p && (p.metadata?.no_confirmation_email === true || p.enrollment_confirmation_template_key === NO_EMAIL);

/** Form → saved: NO_EMAIL becomes an empty template and a metadata flag. */
export function emailsForSave<T extends ProductEmails>(form: T): T {
  const metadata = { ...(form.metadata || {}) };
  const noInvitation = form.enrollment_invitation_template_key === NO_EMAIL;
  const noConfirmation = form.enrollment_confirmation_template_key === NO_EMAIL;
  if (noInvitation) metadata.no_invitation_email = true;
  else delete metadata.no_invitation_email;
  if (noConfirmation) metadata.no_confirmation_email = true;
  else delete metadata.no_confirmation_email;
  return {
    ...form,
    metadata,
    enrollment_invitation_template_key: noInvitation ? null : form.enrollment_invitation_template_key,
    enrollment_confirmation_template_key: noConfirmation ? null : form.enrollment_confirmation_template_key,
  };
}

/** Saved → form: a metadata flag shows as NO_EMAIL in the template list. */
export function emailsForForm<T extends ProductEmails>(product: T): T {
  return {
    ...product,
    enrollment_invitation_template_key: product.metadata?.no_invitation_email ? NO_EMAIL : product.enrollment_invitation_template_key,
    enrollment_confirmation_template_key: product.metadata?.no_confirmation_email ? NO_EMAIL : product.enrollment_confirmation_template_key,
  };
}
