-- Settings → Integrations → Stripe: Production and Test tabs.
-- In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.integrations.stripe.tabLive', 'Production'),
  ('he', 'admin.integrations.stripe.tabLive', 'אמיתי (Production)'),
  ('en', 'admin.integrations.stripe.tabTest', 'Test'),
  ('he', 'admin.integrations.stripe.tabTest', 'בדיקות (Test)'),
  ('en', 'admin.integrations.stripe.liveTitle', 'Real money. Used by the live portal.'),
  ('he', 'admin.integrations.stripe.liveTitle', 'כסף אמיתי. בשימוש בפורטל החי.'),
  ('en', 'admin.integrations.stripe.liveBody', 'portal.iparentingschool.com charges clients with these keys.'),
  ('he', 'admin.integrations.stripe.liveBody', 'portal.iparentingschool.com מחייב לקוחות עם המפתחות האלה.'),
  ('en', 'admin.integrations.stripe.testTitle', 'Sandbox. No real money.'),
  ('he', 'admin.integrations.stripe.testTitle', 'סביבת בדיקות. בלי כסף אמיתי.'),
  ('en', 'admin.integrations.stripe.testBody', 'Used on your computer (localhost) and on uat. Pay with card 4242 4242 4242 4242.'),
  ('he', 'admin.integrations.stripe.testBody', 'בשימוש במחשב שלך (localhost) וב-uat. משלמים בכרטיס 4242 4242 4242 4242.'),
  ('en', 'admin.integrations.stripe.secretKeyHintLive', 'Starts with sk_live_ or rk_live_'),
  ('he', 'admin.integrations.stripe.secretKeyHintLive', 'מתחיל ב-sk_live_ או ב-rk_live_'),
  ('en', 'admin.integrations.stripe.secretKeyHintTest', 'Starts with sk_test_ or rk_test_'),
  ('he', 'admin.integrations.stripe.secretKeyHintTest', 'מתחיל ב-sk_test_ או ב-rk_test_'),
  ('en', 'admin.integrations.stripe.notLiveSecret', 'This is not a live key. Production needs a key starting with sk_live_ or rk_live_.'),
  ('he', 'admin.integrations.stripe.notLiveSecret', 'זה לא מפתח אמיתי. בלשונית האמיתית צריך מפתח שמתחיל ב-sk_live_ או ב-rk_live_.'),
  ('en', 'admin.integrations.stripe.notLivePublishable', 'This is not a live key. Production needs a key starting with pk_live_.'),
  ('he', 'admin.integrations.stripe.notLivePublishable', 'זה לא מפתח אמיתי. בלשונית האמיתית צריך מפתח שמתחיל ב-pk_live_.'),
  ('en', 'admin.integrations.stripe.notTestSecret', 'This is not a test key. Test needs a key starting with sk_test_ or rk_test_.'),
  ('he', 'admin.integrations.stripe.notTestSecret', 'זה לא מפתח בדיקות. בלשונית הבדיקות צריך מפתח שמתחיל ב-sk_test_ או ב-rk_test_.'),
  ('en', 'admin.integrations.stripe.notTestPublishable', 'This is not a test key. Test needs a key starting with pk_test_.'),
  ('he', 'admin.integrations.stripe.notTestPublishable', 'זה לא מפתח בדיקות. בלשונית הבדיקות צריך מפתח שמתחיל ב-pk_test_.'),
  ('en', 'admin.integrations.stripe.webhookLive', 'Webhook URL for Stripe (live mode)'),
  ('he', 'admin.integrations.stripe.webhookLive', 'כתובת Webhook ל-Stripe (מצב אמיתי)'),
  ('en', 'admin.integrations.stripe.webhookTest', 'Webhook URL for Stripe (test mode)'),
  ('he', 'admin.integrations.stripe.webhookTest', 'כתובת Webhook ל-Stripe (מצב בדיקות)'),
  ('en', 'admin.integrations.stripe.bothTabs', 'Both tabs'),
  ('he', 'admin.integrations.stripe.bothTabs', 'לשתי הלשוניות')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
