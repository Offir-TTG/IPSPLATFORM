-- Enrollment wizard: the payment step's title when there is no choice of
-- plans ("Payment summary"; the question "How would you like to pay?" stays
-- for a choice). In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, v.ctx, NOW(), NOW()
FROM (VALUES
  ('en', 'enrollment.wizard.compact.payment.titleSummary', 'Payment summary', 'both'),
  ('he', 'enrollment.wizard.compact.payment.titleSummary', 'סיכום התשלום', 'both')
) AS v(lang, key, value, ctx)
WHERE NOT EXISTS (
  SELECT 1 FROM translations t
  WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL
);
