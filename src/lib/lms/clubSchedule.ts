import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Upcoming meetings exactly as members see them, for the website's club
 * calendar (/api/admin/club-courses and /api/admin/club-schedule).
 *
 * A lesson shows when it is published, not cancelled, and not yet started,
 * and its module is published. A lesson with no module belongs to its own
 * course_id and counts as visible. Never selects Zoom, recording, content or
 * materials columns.
 */

export type UpcomingLesson = {
  id: string;
  course_id: string;
  title: string;
  start_time: string;
  duration_minutes: number;
  status: string | null;
};

const LESSON_COLUMNS = 'id, title, start_time, duration, status, module_id, course_id';

export async function loadUpcomingLessons(
  db: SupabaseClient,
  courseIds: string[],
  perCourseLimit?: number,
): Promise<UpcomingLesson[]> {
  if (!courseIds.length) return [];

  const { data: modules, error: moduleError } = await db
    .from('modules')
    .select('id, course_id')
    .in('course_id', courseIds)
    .eq('is_published', true);
  if (moduleError) throw moduleError;
  const courseOfModule = new Map((modules ?? []).map((m: any) => [m.id as string, m.course_id as string]));

  const now = new Date().toISOString();
  const query = (moduleIds: string[], ids: string[], limit?: number) => {
    // Status is checked in SQL too, so a cancelled meeting doesn't take one of the `limit` places.
    const notCancelled = 'or(status.is.null,status.neq.cancelled)';
    const scope = [`and(module_id.is.null,course_id.in.(${ids.join(',')}),${notCancelled})`];
    if (moduleIds.length) scope.unshift(`and(module_id.in.(${moduleIds.join(',')}),${notCancelled})`);
    let q = db
      .from('lessons')
      .select(LESSON_COLUMNS)
      .eq('is_published', true)
      .gte('start_time', now)
      .or(scope.join(','))
      .order('start_time', { ascending: true });
    if (limit) q = q.limit(limit);
    return q;
  };

  // A plain `status <> 'cancelled'` would also drop lessons with no status, so it is checked here as well.
  const toLesson = (l: any): UpcomingLesson | null => {
    if (l.status === 'cancelled') return null;
    const courseId = l.module_id ? courseOfModule.get(l.module_id) : l.course_id;
    if (!courseId || !l.start_time) return null;
    return {
      id: l.id,
      course_id: courseId,
      title: l.title ?? '',
      start_time: new Date(l.start_time).toISOString(),
      duration_minutes: Number(l.duration) || 60,
      status: l.status ?? null,
    };
  };

  const moduleIdsOf = (courseId: string) => [...courseOfModule].filter(([, c]) => c === courseId).map(([id]) => id);

  if (perCourseLimit) {
    // One query per course so each gets its own `limit` nearest meetings.
    const results = await Promise.all(courseIds.map((id) => query(moduleIdsOf(id), [id], perCourseLimit)));
    const rows = results.flatMap(({ data, error }) => {
      if (error) throw error;
      return data ?? [];
    });
    return rows
      .map(toLesson)
      .filter((l): l is UpcomingLesson => !!l)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));
  }

  // Many courses (the picker's counts): read every upcoming published lesson
  // once and keep those in a published module of a wanted course, instead
  // of sending every module id in the URL.
  const wanted = new Set(courseIds);
  const { data, error } = await db
    .from('lessons')
    .select(LESSON_COLUMNS)
    .eq('is_published', true)
    .gte('start_time', now)
    .order('start_time', { ascending: true })
    .range(0, 9999);
  if (error) throw error;
  return (data ?? [])
    .filter((l: any) => (l.module_id ? courseOfModule.has(l.module_id) : wanted.has(l.course_id)))
    .map(toLesson)
    .filter((l): l is UpcomingLesson => !!l);
}
