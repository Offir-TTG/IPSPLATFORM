-- Send log: what happened to an email after it left (delivered, opened, clicked).
-- In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.comms.log.eng.clicked', 'Clicked a link'),
  ('he', 'admin.comms.log.eng.clicked', 'לחץ על קישור'),
  ('en', 'admin.comms.log.eng.opened', 'Opened'),
  ('he', 'admin.comms.log.eng.opened', 'נפתח'),
  ('en', 'admin.comms.log.eng.delivered', 'Delivered'),
  ('he', 'admin.comms.log.eng.delivered', 'נמסר'),
  ('en', 'admin.comms.log.eng.sent', 'Sent'),
  ('he', 'admin.comms.log.eng.sent', 'נשלח'),
  ('en', 'admin.comms.log.eng.times', '{n} times'),
  ('he', 'admin.comms.log.eng.times', '{n} פעמים'),
  ('en', 'admin.comms.log.eng.title', 'What happened to the email'),
  ('he', 'admin.comms.log.eng.title', 'מה קרה עם המייל'),
  ('en', 'admin.comms.log.eng.notYet', 'Not yet'),
  ('he', 'admin.comms.log.eng.notYet', 'עדיין לא'),
  ('en', 'admin.comms.log.eng.note', 'Opens are approximate: some email apps open emails by themselves, and some block the tracking. Delivered and clicks are exact.'),
  ('he', 'admin.comms.log.eng.note', 'פתיחות הן הערכה: יש תוכנות מייל שפותחות מיילים לבד, ויש שחוסמות את המעקב. "נמסר" ולחיצות מדויקים.'),
  ('en', 'admin.comms.log.filter.opened', 'Opened'),
  ('he', 'admin.comms.log.filter.opened', 'נפתח'),
  ('en', 'admin.comms.log.filter.notOpened', 'Not opened'),
  ('he', 'admin.comms.log.filter.notOpened', 'לא נפתח')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
