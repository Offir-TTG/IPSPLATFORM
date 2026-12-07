import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The records that make a user "active": anything that shows they took part
 * (enrollments, payments, attendance, grades, coaching) or that someone else
 * depends on (courses they teach, children they're the parent of). A user
 * with none of these can be deleted; anyone else is deactivated instead, so
 * their history stays.
 *
 * Notification settings, sign-in logs and similar housekeeping rows don't
 * count: the database removes or unlinks them with the user.
 */
const ACTIVITY_CHECKS: { key: string; label: string; table: string; column: string }[] = [
  { key: 'enrollments', label: 'Enrollments', table: 'enrollments', column: 'user_id' },
  { key: 'payments', label: 'Payments', table: 'payments', column: 'user_id' },
  { key: 'subscriptions', label: 'Subscriptions', table: 'subscriptions', column: 'user_id' },
  { key: 'disputes', label: 'Payment disputes', table: 'payment_disputes', column: 'user_id' },
  { key: 'programs', label: 'Programs', table: 'user_programs', column: 'user_id' },
  { key: 'progress', label: 'Lesson progress', table: 'user_progress', column: 'user_id' },
  { key: 'attendance', label: 'Attendance', table: 'attendance', column: 'student_id' },
  { key: 'lessonAttendance', label: 'Attendance', table: 'lesson_attendance', column: 'user_id' },
  { key: 'submissions', label: 'Assignments', table: 'assignment_submissions', column: 'user_id' },
  { key: 'grades', label: 'Grades', table: 'course_grades', column: 'user_id' },
  { key: 'certificates', label: 'Certificates', table: 'certificates', column: 'user_id' },
  { key: 'children', label: 'Children', table: 'children', column: 'parent_user_id' },
  { key: 'coachingRequests', label: 'Coaching requests', table: 'coaching_requests', column: 'parent_user_id' },
  { key: 'coachEnrollments', label: 'Clients they coach', table: 'enrollments', column: 'coach_id' },
  { key: 'coachSessions', label: 'Coaching sessions', table: 'coaching_sessions', column: 'coach_id' },
  { key: 'coachAvailability', label: 'Coaching hours', table: 'coach_availability', column: 'coach_id' },
  { key: 'courses', label: 'Courses they teach', table: 'courses', column: 'instructor_id' },
];

export type UserActivity = {
  /** True when nothing below was found, so the user can be deleted. */
  deletable: boolean;
  /** What was found, as translation key + English label, without repeats. */
  found: { key: string; label: string }[];
};

export async function getUserActivity(admin: SupabaseClient, userId: string): Promise<UserActivity> {
  const results = await Promise.all(
    ACTIVITY_CHECKS.map(async (check) => {
      const { count, error } = await admin
        .from(check.table)
        .select('*', { count: 'exact', head: true })
        .eq(check.column, userId);
      // A check that can't run counts as activity: better to keep a user than
      // to delete one whose records couldn't be read.
      return error || (count ?? 0) > 0 ? check : null;
    }),
  );
  const found: { key: string; label: string }[] = [];
  for (const check of results) {
    if (check && !found.some((f) => f.label === check.label)) found.push({ key: check.key, label: check.label });
  }
  return { deletable: found.length === 0, found };
}
