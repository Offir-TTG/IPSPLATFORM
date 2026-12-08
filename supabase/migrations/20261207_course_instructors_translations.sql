-- Course editor: more than one lecturer.
-- In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.courses.instructors', 'Instructors'),
  ('he', 'admin.courses.instructors', 'מנחים'),
  ('en', 'admin.courses.form.instructorsHint', 'Pick one or more. The first one you pick is the main lecturer (the instructor link and Zoom).'),
  ('he', 'admin.courses.form.instructorsHint', 'אפשר לבחור מנחה אחד או יותר. הראשון שבוחרים הוא המנחה הראשי (קישור המנחה וזום).'),
  ('en', 'admin.courses.form.mainInstructor', 'Main'),
  ('he', 'admin.courses.form.mainInstructor', 'ראשי')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
