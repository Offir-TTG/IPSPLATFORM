-- Product wizard, Emails step: the enrollment confirmation email is required.
-- In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'products.email_templates.choose', 'Choose a template'),
  ('he', 'products.email_templates.choose', 'בחירת תבנית'),
  ('en', 'products.validation.confirmation_required', 'Choose the confirmation email the client gets when they finish enrolling.'),
  ('he', 'products.validation.confirmation_required', 'בחרו את מייל האישור שהלקוח מקבל כשהוא מסיים את ההרשמה.')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
