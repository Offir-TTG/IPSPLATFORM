-- Lesson panel: choosing the session of a recurring Zoom meeting (one meeting ID,
-- several recorded sessions). In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.courses.builder.rec.whichSession', 'Which session?'),
  ('he', 'admin.courses.builder.rec.whichSession', 'איזה מפגש?'),
  ('en', 'admin.courses.builder.rec.manySessions', 'This is a recurring meeting with {count} recorded sessions. Choose this lesson’s session:'),
  ('he', 'admin.courses.builder.rec.manySessions', 'זו פגישה חוזרת עם {count} מפגשים מוקלטים. בחרו את המפגש של השיעור הזה:'),
  ('en', 'admin.courses.builder.rec.lessonDay', 'Lesson date'),
  ('he', 'admin.courses.builder.rec.lessonDay', 'תאריך השיעור'),
  ('en', 'admin.courses.builder.rec.pickSession', 'Choose which session this lesson’s recording is.'),
  ('he', 'admin.courses.builder.rec.pickSession', 'בחרו איזה מפגש הוא ההקלטה של השיעור הזה.'),
  ('en', 'admin.courses.builder.rec.pickSessionShort', 'This meeting has several recorded sessions and none on the lesson date. Open the lesson, press Find and choose the session.'),
  ('he', 'admin.courses.builder.rec.pickSessionShort', 'לפגישה הזו יש כמה מפגשים מוקלטים ואף אחד מהם לא בתאריך השיעור. פתחו את השיעור, לחצו על חיפוש ובחרו את המפגש.')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
