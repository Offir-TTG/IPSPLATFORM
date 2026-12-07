-- Users drawer: "Delete user" for users with no activity.
-- In he + en. Adds only missing keys; safe to rerun.
INSERT INTO translations (tenant_id, language_code, translation_key, translation_value, context, created_at, updated_at)
SELECT NULL, v.lang, v.key, v.value, 'admin', NOW(), NOW() FROM (VALUES
  ('en', 'admin.users.delete.button', 'Delete user (no activity)'),
  ('he', 'admin.users.delete.button', 'מחיקת משתמש (אין פעילות)'),
  ('en', 'admin.users.delete.title', 'Delete {name}?'),
  ('he', 'admin.users.delete.title', 'למחוק את {name}?'),
  ('en', 'admin.users.delete.description', 'This user has no enrollments, payments or other activity. Their account and sign-in will be removed for good. This cannot be undone.'),
  ('he', 'admin.users.delete.description', 'למשתמש הזה אין הרשמות, תשלומים או פעילות אחרת. החשבון והכניסה שלו יימחקו לצמיתות. אי אפשר לבטל את הפעולה.'),
  ('en', 'admin.users.delete.confirm', 'Delete user'),
  ('he', 'admin.users.delete.confirm', 'מחיקת המשתמש'),
  ('en', 'admin.users.delete.success', 'User deleted'),
  ('he', 'admin.users.delete.success', 'המשתמש נמחק'),
  ('en', 'admin.users.delete.hasActivity', 'This user has activity, so they can only be deactivated.'),
  ('he', 'admin.users.delete.hasActivity', 'למשתמש הזה יש פעילות, ולכן אפשר רק להשבית אותו.'),
  ('en', 'admin.users.delete.error', 'The user could not be deleted'),
  ('he', 'admin.users.delete.error', 'לא הצלחנו למחוק את המשתמש')
) AS v(lang, key, value)
WHERE NOT EXISTS (SELECT 1 FROM translations t WHERE t.translation_key = v.key AND t.language_code = v.lang AND t.tenant_id IS NULL);
