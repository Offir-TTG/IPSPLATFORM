-- Series wizard: the Zoom name of a recurring meeting (one name for every
-- session), the per-lesson link wording, and "also delete the Zoom meeting"
-- when deleting a lesson, and skipping dates of a series. In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.courses.builder.zoomSeriesName', 'Zoom meeting name'),
  ('he', 'admin.courses.builder.zoomSeriesName', 'שם פגישת ה-Zoom'),
  ('en', 'admin.courses.builder.zoomSeriesNameHelp', 'A recurring meeting has one name in Zoom for all its sessions, so the lesson number and date aren''t part of it.'),
  ('he', 'admin.courses.builder.zoomSeriesNameHelp', 'לפגישה חוזרת יש ב-Zoom שם אחד לכל המפגשים, לכן מספר השיעור והתאריך לא נכללים בו.'),
  ('en', 'admin.courses.builder.zoomSeriesNoSessionCodes', 'Take the lesson number and date out of the name: a recurring meeting has one name for every session.'),
  ('he', 'admin.courses.builder.zoomSeriesNoSessionCodes', 'הוציאו את מספר השיעור והתאריך מהשם: לפגישה חוזרת יש שם אחד לכל המפגשים.'),
  ('en', 'admin.courses.builder.zoomLinkPerLesson', 'Off: each lesson gets its own Zoom link'),
  ('he', 'admin.courses.builder.zoomLinkPerLesson', 'כבוי: כל שיעור מקבל קישור Zoom משלו'),
  ('en', 'admin.courses.builder.skipDay', 'Skip'),
  ('he', 'admin.courses.builder.skipDay', 'דילוג'),
  ('en', 'admin.courses.builder.restoreDay', 'Restore'),
  ('he', 'admin.courses.builder.restoreDay', 'החזרה'),
  ('en', 'admin.courses.builder.skippedDay', 'No lesson this day'),
  ('he', 'admin.courses.builder.skippedDay', 'אין שיעור ביום הזה'),
  ('en', 'admin.courses.builder.skippedCount', '{n} skipped'),
  ('he', 'admin.courses.builder.skippedCount', '{n} בדילוג'),
  ('en', 'admin.courses.builder.allSkipped', 'Every date is skipped. Restore at least one.'),
  ('he', 'admin.courses.builder.allSkipped', 'כל התאריכים בדילוג. החזירו לפחות אחד.'),
  ('en', 'admin.courses.builder.patternExample', 'First lesson: {name}'),
  ('he', 'admin.courses.builder.patternExample', 'השיעור הראשון: {name}'),
  ('en', 'admin.courses.builder.deleteZoomMeeting', 'Also delete the Zoom meeting'),
  ('he', 'admin.courses.builder.deleteZoomMeeting', 'למחוק גם את פגישת ה-Zoom'),
  ('en', 'admin.courses.builder.deleteZoomSession', 'Also delete this session in Zoom (the rest of the series stays)'),
  ('he', 'admin.courses.builder.deleteZoomSession', 'למחוק גם את המפגש הזה ב-Zoom (שאר מפגשי הסדרה נשארים)')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
