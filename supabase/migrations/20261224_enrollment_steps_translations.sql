-- Enrollments drawer: where a waiting parent stopped in the enrollment
-- wizard (details, contract, payment, portal password). In he + en.
-- Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.enrollments.drawer.stoppedAt', 'Waiting for the parent: {step}'),
  ('he', 'admin.enrollments.drawer.stoppedAt', 'מחכה להורה: {step}'),
  ('en', 'admin.enrollments.drawer.steps', 'Enrollment steps'),
  ('he', 'admin.enrollments.drawer.steps', 'שלבי ההרשמה'),
  ('en', 'admin.enrollments.step.details', 'Personal details'),
  ('he', 'admin.enrollments.step.details', 'פרטים אישיים'),
  ('en', 'admin.enrollments.step.contract', 'Signing the contract'),
  ('he', 'admin.enrollments.step.contract', 'חתימה על החוזה'),
  ('en', 'admin.enrollments.step.payment', 'Payment'),
  ('he', 'admin.enrollments.step.payment', 'תשלום'),
  ('en', 'admin.enrollments.step.account', 'Creating a password for the portal'),
  ('he', 'admin.enrollments.step.account', 'יצירת סיסמה לפורטל'),
  ('en', 'admin.enrollments.step.current', 'Stopped here'),
  ('he', 'admin.enrollments.step.current', 'נעצר כאן'),
  ('en', 'admin.enrollments.step.done', 'Done'),
  ('he', 'admin.enrollments.step.done', 'הושלם'),
  ('en', 'admin.enrollments.step.notYet', 'Not yet'),
  ('he', 'admin.enrollments.step.notYet', 'עוד לא')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
