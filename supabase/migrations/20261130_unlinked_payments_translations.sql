-- Names for payments with no plan behind them, in the Payments "Done" list:
-- a card charged from "Charge a card", and an off-schedule payment.
-- In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.payments.paymentType.card_charge', 'Card charge'), ('he', 'admin.payments.paymentType.card_charge', 'חיוב כרטיס'),
  ('en', 'admin.payments.paymentType.manual', 'Off-schedule payment'), ('he', 'admin.payments.paymentType.manual', 'תשלום מחוץ לתוכנית')
) AS v(lang, key, value) WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
