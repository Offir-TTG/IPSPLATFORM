-- Enrollments list and drawer for products paid outside the portal. In he + en.
-- Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.enrollments.table.paidElsewhere', 'Outside the portal'),
  ('he', 'admin.enrollments.table.paidElsewhere', 'מחוץ לפורטל'),
  ('en', 'admin.enrollments.drawer.externalNote', 'Payments for this enrollment are handled outside the portal (e.g. Keap). Nothing is charged here.'),
  ('he', 'admin.enrollments.drawer.externalNote', 'התשלומים על ההרשמה הזו מנוהלים מחוץ לפורטל (למשל Keap). שום דבר לא נגבה כאן.')
) AS v(lang, key, value)
WHERE NOT EXISTS (
  SELECT 1 FROM translations t WHERE t.tenant_id IS NULL AND t.language_code = v.lang AND t.translation_key = v.key
);
