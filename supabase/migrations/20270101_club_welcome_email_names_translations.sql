-- Names of the two club welcome emails, shown in the product's Emails tab
-- and on the email templates screen. In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'email_template.enrollment_parents_club_welcome.name', 'ADHD parents club welcome'),
  ('he', 'email_template.enrollment_parents_club_welcome.name', 'ברוכים הבאים למועדון ההורים לילדי קשב'),
  ('en', 'email_template.enrollment_parents_club_welcome.description', 'Sent when a parent joins the kids or teens ADHD parents club'),
  ('he', 'email_template.enrollment_parents_club_welcome.description', 'נשלח כשהורה מצטרף למועדון ההורים לילדים או למתבגרים עם הפרעת קשב'),
  ('en', 'email_template.enrollment_experts_club_welcome.name', 'Experts club welcome'),
  ('he', 'email_template.enrollment_experts_club_welcome.name', 'ברוכים הבאים למועדון המומחים'),
  ('en', 'email_template.enrollment_experts_club_welcome.description', 'Sent when a professional joins an experts club'),
  ('he', 'email_template.enrollment_experts_club_welcome.description', 'נשלח כשאיש מקצוע מצטרף למועדון מומחים')
) AS v(lang, key, value)
WHERE NOT EXISTS (
  SELECT 1 FROM translations t WHERE t.tenant_id IS NULL AND t.language_code = v.lang AND t.translation_key = v.key
);
