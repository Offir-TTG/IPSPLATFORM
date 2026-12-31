import 'server-only';
import { createAdminClient } from '@/lib/supabase/server';

/**
 * What a person does in each of their enrollments, for the CRM contact's
 * "Enrollments" card (IParentingSchool): lessons done, attendance, the next
 * session, a program's courses, club meetings, coaching sessions, the child
 * and coach, certificates. Read in bulk for all their enrollments at once.
 *
 * Best-effort: any failure gives an empty answer, so the customer lookup
 * (which also feeds Payments) never breaks because of it.
 */

type Db = ReturnType<typeof createAdminClient>;

export type SessionOut = { date: string; title: string | null; status: 'attended' | 'missed' | 'booked' | 'held' | 'cancelled'; with?: string | null };
export type ParticipationOut = {
  lessons?: { done: number; total: number } | null;
  courses?: Array<{ title: string; status: 'completed' | 'in_progress' | 'not_started'; done: number; total: number; opens_at: string | null; certificate: boolean }>;
  attendance?: { attended: number; held: number } | null;
  meetings_held?: number;
  next?: { date: string; label: string | null } | null;
  sessions?: SessionOut[];
  sessions_held?: number;
  sessions_booked?: number;
  child?: { name: string; age: number | null } | null;
  coach?: string | null;
  certificates?: number;
  last_active_at?: string | null;
  completed_at?: string | null;
  self_paced?: boolean;
};
export type ChildOut = { name: string; age: number | null };

const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);
const nameOf = (u: any) => (u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.email || '' : '');
const ageOf = (birthYear: number | null | undefined) => (birthYear ? new Date().getFullYear() - Number(birthYear) : null);
const childName = (c: any) => `${c?.first_name ?? ''} ${c?.last_name ?? ''}`.trim();
const maxIso = (a: string | null, b: string | null | undefined) => (!b ? a : !a || b > a ? b : a);
const ATTENDED = new Set(['present', 'late']);

/**
 * @param serviceTypeOf each enrollment's type as the CRM card shows it
 *   (club / lecture / course / program / bundle / personal_guidance).
 */
export async function loadParticipation(
  db: Db,
  userIds: string[],
  enrollmentIds: string[],
  serviceTypeOf: Map<string, string>,
): Promise<{ byEnrollment: Map<string, ParticipationOut>; children: ChildOut[] }> {
  const byEnrollment = new Map<string, ParticipationOut>();
  try {
    const { data: childRows } = await db
      .from('children')
      .select('id, first_name, last_name, birth_year')
      .in('parent_user_id', userIds)
      .is('archived_at', null)
      .order('birth_year', { ascending: true });
    const children = (childRows ?? []).map((c: any) => ({ name: childName(c), age: ageOf(c.birth_year) })).filter((c) => c.name);
    if (!enrollmentIds.length) return { byEnrollment, children };

    const { data: rows } = await db
      .from('enrollments')
      .select('id, status, updated_at, child_id, coach_id, product:products!enrollments_product_id_fkey(id, type, title, program_id, course_id, contains_courses)')
      .in('id', enrollmentIds);
    const enr = (rows ?? []).map((r: any) => ({ ...r, product: one<any>(r.product) }));

    // Programs → their courses, in order.
    const programIds = [...new Set(enr.map((e) => e.product?.program_id).filter(Boolean))] as string[];
    const { data: pcRows } = programIds.length
      ? await db.from('program_courses').select('program_id, course_id, order').in('program_id', programIds)
      : { data: [] as any[] };
    const coursesOfProgram = (programId: string) =>
      (pcRows ?? [])
        .filter((pc: any) => pc.program_id === programId)
        .sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0))
        .map((pc: any) => pc.course_id as string);

    // Which courses each enrollment covers.
    const coursesOf = new Map<string, string[]>();
    for (const e of enr) {
      const p = e.product;
      if (!p) continue;
      const type = serviceTypeOf.get(e.id);
      let list: string[] = [];
      if (p.type === 'session_pack') list = [];
      else if (p.type === 'bundle') list = (p.contains_courses ?? []).filter(Boolean);
      else if (p.type === 'program' && p.program_id) {
        const all = coursesOfProgram(p.program_id);
        // A program sold as a club: its first course is the club's space.
        list = type === 'club' ? all.slice(0, 1) : all;
      } else if (p.course_id) list = [p.course_id];
      coursesOf.set(e.id, list);
    }
    const courseIds = [...new Set([...coursesOf.values()].flat())];

    const [{ data: courseRows }, { data: moduleRows }] = courseIds.length
      ? await Promise.all([
          db.from('courses').select('id, title, start_date').in('id', courseIds),
          db.from('modules').select('id, course_id, order').in('course_id', courseIds).eq('is_published', true),
        ])
      : [{ data: [] as any[] }, { data: [] as any[] }];
    const courseById = new Map<string, any>((courseRows ?? []).map((c: any) => [c.id, c]));
    const moduleById = new Map<string, any>((moduleRows ?? []).map((m: any) => [m.id, m]));
    const moduleIds = [...moduleById.keys()];
    const lessonCols = 'id, title, module_id, course_id, order, start_time, status';
    const [{ data: inModules }, { data: loose }] = await Promise.all([
      moduleIds.length ? db.from('lessons').select(lessonCols).in('module_id', moduleIds).eq('is_published', true) : Promise.resolve({ data: [] as any[] }),
      courseIds.length ? db.from('lessons').select(lessonCols).in('course_id', courseIds).is('module_id', null).eq('is_published', true) : Promise.resolve({ data: [] as any[] }),
    ]);
    const lessonsOfCourse = new Map<string, any[]>();
    for (const l of [...(inModules ?? []), ...(loose ?? [])]) {
      if (l.status === 'cancelled') continue;
      const courseId = l.module_id ? moduleById.get(l.module_id)?.course_id : l.course_id;
      if (!courseId) continue;
      lessonsOfCourse.set(courseId, [...(lessonsOfCourse.get(courseId) ?? []), l]);
    }
    const lessonIds = [...lessonsOfCourse.values()].flat().map((l) => l.id as string);

    const childIds = [...new Set(enr.map((e) => e.child_id).filter(Boolean))] as string[];
    const packIds = enr.filter((e) => e.product?.type === 'session_pack').map((e) => e.id as string);

    const [{ data: progress }, { data: attendance }, { data: certs }, { data: sessions }, { data: kids }] = await Promise.all([
      lessonIds.length
        ? db.from('user_progress').select('lesson_id, status, completed_at, last_accessed_at').in('user_id', userIds).in('lesson_id', lessonIds)
        : Promise.resolve({ data: [] as any[] }),
      courseIds.length
        ? db.from('attendance').select('course_id, lesson_id, attendance_date, status').in('student_id', userIds).in('course_id', courseIds)
        : Promise.resolve({ data: [] as any[] }),
      db.from('certificates').select('course_id, program_id, issued_at').in('user_id', userIds),
      packIds.length
        ? db.from('coaching_sessions').select('enrollment_id, coach_id, starts_at, status').in('enrollment_id', packIds).order('starts_at', { ascending: false })
        : Promise.resolve({ data: [] as any[] }),
      childIds.length ? db.from('children').select('id, first_name, last_name, birth_year').in('id', childIds) : Promise.resolve({ data: [] as any[] }),
    ]);
    const sessionCoachIds = (sessions ?? []).map((s: any) => s.coach_id).filter(Boolean) as string[];
    const allCoachIds = [...new Set([...enr.map((e) => e.coach_id).filter(Boolean), ...sessionCoachIds])] as string[];
    const { data: coachRows } = allCoachIds.length
      ? await db.from('users').select('id, first_name, last_name, email').in('id', allCoachIds)
      : { data: [] as any[] };
    const coachName = (id: string | null) => (id ? nameOf((coachRows ?? []).find((c: any) => c.id === id)) || null : null);

    const done = new Set<string>();
    const lastSeen = new Map<string, string>();
    for (const p of progress ?? []) {
      if (p.status === 'completed') done.add(p.lesson_id);
      const at = maxIso(p.last_accessed_at ?? null, p.completed_at);
      if (at) lastSeen.set(p.lesson_id, maxIso(lastSeen.get(p.lesson_id) ?? null, at)!);
    }
    const now = new Date().toISOString();

    for (const e of enr) {
      const p = e.product;
      if (!p) continue;
      const type = serviceTypeOf.get(e.id) ?? 'course';
      const courses = coursesOf.get(e.id) ?? [];
      const out: ParticipationOut = {};

      // Coaching: sessions, coach, child.
      if (p.type === 'session_pack') {
        const mine = (sessions ?? []).filter((s: any) => s.enrollment_id === e.id);
        const upcoming = mine.filter((s: any) => s.status === 'booked' && s.starts_at >= now).sort((a: any, b: any) => a.starts_at.localeCompare(b.starts_at));
        const past = mine.filter((s: any) => !(s.status === 'booked' && s.starts_at >= now));
        const coach = coachName(e.coach_id) ?? coachName(mine[0]?.coach_id ?? null);
        out.sessions_held = mine.filter((s: any) => s.status === 'done').length;
        out.sessions_booked = upcoming.length;
        out.sessions = [...upcoming, ...past].slice(0, 5).map((s: any) => ({
          date: s.starts_at,
          title: null,
          with: coachName(s.coach_id) ?? coach,
          status: s.status === 'done' ? 'held' : s.status === 'no_show' ? 'missed' : s.status === 'booked' ? 'booked' : 'cancelled',
        }));
        out.next = upcoming[0] ? { date: upcoming[0].starts_at, label: coach ? `with ${coach}` : 'Coaching session' } : null;
        out.coach = coach;
        const kid = (kids ?? []).find((k: any) => k.id === e.child_id);
        out.child = kid ? { name: childName(kid), age: ageOf(kid.birth_year) } : null;
        byEnrollment.set(e.id, out);
        continue;
      }

      const lessonsOf = (courseId: string) => lessonsOfCourse.get(courseId) ?? [];
      const all = courses.flatMap(lessonsOf);
      const doneIn = (list: any[]) => list.filter((l) => done.has(l.id)).length;
      const certOf = (courseId: string) => (certs ?? []).find((c: any) => c.course_id === courseId);
      const myCerts = (certs ?? []).filter((c: any) => (c.course_id && courses.includes(c.course_id)) || (p.program_id && c.program_id === p.program_id));

      // Attendance recorded by the instructor in these courses.
      const att = (attendance ?? []).filter((a: any) => courses.includes(a.course_id));
      out.attendance = att.length ? { attended: att.filter((a: any) => ATTENDED.has(a.status)).length, held: att.length } : null;

      // The next live session in these courses.
      const nextLesson = all.filter((l) => l.start_time && l.start_time >= now).sort((a, b) => a.start_time.localeCompare(b.start_time))[0];
      const courseTitle = (id: string | undefined) => (id ? courseById.get(id)?.title ?? null : null);
      const nextCourse = nextLesson ? (nextLesson.module_id ? moduleById.get(nextLesson.module_id)?.course_id : nextLesson.course_id) : undefined;
      out.next = nextLesson
        ? {
            date: nextLesson.start_time,
            label: type === 'club' ? 'Next meeting' : type === 'lecture' ? 'Lecture date' : type === 'program' ? courseTitle(nextCourse) ?? 'Live session' : 'Live session',
          }
        : null;

      out.certificates = myCerts.length;
      out.last_active_at = all.reduce<string | null>((at, l) => maxIso(at, lastSeen.get(l.id)), null);
      out.completed_at = e.status === 'completed' ? myCerts.reduce<string | null>((at, c: any) => maxIso(at, c.issued_at), null) ?? e.updated_at ?? null : null;

      if (type === 'club') {
        // Meetings are the club course's dated lessons.
        const meetings = all.filter((l) => l.start_time && l.start_time < now).sort((a, b) => b.start_time.localeCompare(a.start_time));
        out.meetings_held = meetings.length;
        out.sessions = meetings.slice(0, 3).map((l) => {
          const day = l.start_time.slice(0, 10);
          const rec = att.find((a: any) => a.lesson_id === l.id) ?? att.find((a: any) => !a.lesson_id && a.attendance_date === day);
          return { date: l.start_time, title: l.title ?? null, status: rec ? (ATTENDED.has(rec.status) ? 'attended' : 'missed') : 'held' };
        });
      } else if (type === 'program') {
        out.courses = courses.map((id) => {
          const list = lessonsOf(id);
          const d = doneIn(list);
          const start: string | null = courseById.get(id)?.start_date ? String(courseById.get(id).start_date).slice(0, 10) : null;
          const cert = !!certOf(id);
          const complete = cert || (list.length > 0 && d >= list.length);
          // Started: they did a lesson, or a live session already took place,
          // or (with no dated sessions) its start date has passed.
          const dated = list.filter((l) => l.start_time);
          const firstUpcoming = dated.filter((l) => l.start_time >= now).sort((a, b) => a.start_time.localeCompare(b.start_time))[0];
          const started = d > 0 || dated.some((l) => l.start_time < now) || (!dated.length && !!start && start <= now.slice(0, 10));
          return {
            title: courseTitle(id) ?? 'Course',
            status: complete ? 'completed' : started ? 'in_progress' : 'not_started',
            done: d,
            total: list.length,
            opens_at: started ? null : firstUpcoming?.start_time ?? (start && start > now.slice(0, 10) ? start : null),
            certificate: cert,
          };
        });
        out.lessons = all.length ? { done: doneIn(all), total: all.length } : null;
      } else {
        out.lessons = all.length ? { done: doneIn(all), total: all.length } : null;
        // A course with lessons but no dated live session is done at their own pace.
        out.self_paced = all.length > 0 && !all.some((l) => l.start_time);
      }
      byEnrollment.set(e.id, out);
    }
    return { byEnrollment, children };
  } catch (err) {
    console.error('[customer-lookup] participation failed:', err);
    return { byEnrollment, children: [] };
  }
}
