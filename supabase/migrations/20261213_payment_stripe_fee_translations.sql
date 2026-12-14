-- User page > Payments: the "Stripe fee" column. In he + en.
-- Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.users.activity.payments.col.stripeFee', 'Stripe fee'),
  ('he', 'admin.users.activity.payments.col.stripeFee', U&'\05E2\05DE\05DC\05EA Stripe')
) AS v(lang, key, value)
WHERE NOT EXISTS (
  SELECT 1 FROM translations t
  WHERE t.tenant_id IS NULL AND t.language_code = v.lang AND t.translation_key = v.key
);
