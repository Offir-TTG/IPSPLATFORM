-- Products "paid outside the portal" (e.g. Keap) and "Don't send" for the
-- enrollment invitation and confirmation emails. In he + en.
-- Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'products.payment_model.external', 'Paid outside the portal'),
  ('he', 'products.payment_model.external', 'התשלום מנוהל מחוץ לפורטל'),
  ('en', 'products.pricing.cards.externalText', 'Payment is handled elsewhere (e.g. Keap). No price here, nothing is charged.'),
  ('he', 'products.pricing.cards.externalText', 'התשלום מנוהל במקום אחר (למשל Keap). בלי מחיר כאן, ושום דבר לא נגבה.'),
  ('en', 'products.pricing.externalNote', 'Paid outside the portal: no price is needed. Clients are enrolled from the admin only, and are never asked to pay here.'),
  ('he', 'products.pricing.externalNote', 'התשלום מנוהל מחוץ לפורטל: אין צורך במחיר. לקוחות נרשמים רק דרך הניהול, ולא מתבקשים לשלם כאן.'),
  ('en', 'admin.enrollments.paymentPlan.external', 'Paid outside the portal'),
  ('he', 'admin.enrollments.paymentPlan.external', 'התשלום מנוהל מחוץ לפורטל'),
  ('en', 'admin.enrollments.wizard.paidElsewhere', 'This product is paid outside the portal (e.g. Keap). The client isn''t asked to pay here, and no charges are set up.'),
  ('he', 'admin.enrollments.wizard.paidElsewhere', 'התשלום על המוצר הזה מנוהל מחוץ לפורטל (למשל Keap). הלקוח לא מתבקש לשלם כאן, ולא נקבעים חיובים.'),
  ('en', 'products.email_templates.no_invitation', 'Don''t send an invitation email'),
  ('he', 'products.email_templates.no_invitation', 'לא לשלוח הזמנה במייל'),
  ('en', 'products.email_templates.no_confirmation', 'Don''t send a confirmation email'),
  ('he', 'products.email_templates.no_confirmation', 'לא לשלוח אישור הרשמה'),
  ('en', 'products.email_templates.no_invitation_help', 'No email is sent. After creating an enrollment, copy the client''s link from the enrollment and send it yourself (e.g. on WhatsApp).'),
  ('he', 'products.email_templates.no_invitation_help', 'לא נשלח מייל. אחרי יצירת ההרשמה, מעתיקים את הקישור של הלקוח מההרשמה ושולחים אותו בעצמכם (למשל בוואטסאפ).'),
  ('en', 'admin.enrollments.wizard.makeLink', 'Make the link now'),
  ('he', 'admin.enrollments.wizard.makeLink', 'ליצור את הקישור עכשיו'),
  ('en', 'admin.enrollments.wizard.makeLinkText', 'This product sends no invitation email. Copy the link from the enrollment and send it yourself. The enrollment becomes "waiting for the parent".'),
  ('he', 'admin.enrollments.wizard.makeLinkText', 'המוצר הזה לא שולח הזמנה במייל. מעתיקים את הקישור מההרשמה ושולחים אותו בעצמכם. ההרשמה עוברת ל"מחכה להורה".'),
  ('en', 'admin.enrollments.wizard.create', 'Create'),
  ('he', 'admin.enrollments.wizard.create', 'יצירה'),
  ('en', 'admin.enrollments.wizard.linkReady', 'The link is ready. Copy it from the enrollment and send it to the client.'),
  ('he', 'admin.enrollments.wizard.linkReady', 'הקישור מוכן. מעתיקים אותו מההרשמה ושולחים ללקוח.'),
  ('en', 'admin.enrollments.drawer.copyLink', 'Copy the client''s link'),
  ('he', 'admin.enrollments.drawer.copyLink', 'העתקת הקישור של הלקוח'),
  ('en', 'admin.enrollments.drawer.linkCopied', 'Link copied. Paste it in a WhatsApp or email to the client.'),
  ('he', 'admin.enrollments.drawer.linkCopied', 'הקישור הועתק. הדביקו אותו בוואטסאפ או במייל ללקוח.')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
