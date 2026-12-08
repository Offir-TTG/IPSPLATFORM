import 'server-only';

/** A course's lecturer, as the admin screens show them. */
export interface CourseInstructor {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The lecturer ids sent from the course form: unique, in order. null = not a list of ids. */
export function cleanInstructorIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string' || !UUID.test(v)) return null;
    if (!ids.includes(v)) ids.push(v);
  }
  return ids.length > 20 ? null : ids;
}

/** All of a course's lecturer ids, in order: instructor_ids, or the single instructor_id before the SQL ran. */
export function instructorIdsOf(c: { instructor_id?: string | null; instructor_ids?: string[] | null }): string[] {
  if (Array.isArray(c.instructor_ids) && c.instructor_ids.length) return c.instructor_ids;
  return c.instructor_id ? [c.instructor_id] : [];
}

/** A lecturer as the client portal shows them. */
export interface PortalInstructor {
  name: string;
  avatar: string | null;
  bio: string | null;
}

/** "דנה", "דנה ואבי", "דנה, אבי ורותי": names joined the Hebrew way. */
export function hebrewList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ו${names[names.length - 1]}`;
}

/**
 * Every lecturer of each course, in order, with photo and bio, for the client
 * portal. Uses `select('*')` so it works before and after the instructor_ids
 * SQL. `admin` must be the server (service) client: clients can't read users.
 */
export async function loadPortalInstructors(admin: any, courseIds: string[]): Promise<Map<string, PortalInstructor[]>> {
  const out = new Map<string, PortalInstructor[]>();
  if (!courseIds.length) return out;
  const { data: courses } = await admin.from('courses').select('*').in('id', courseIds);
  const all = [...new Set(((courses ?? []) as any[]).flatMap(instructorIdsOf))];
  const { data: users } = all.length
    ? await admin.from('users').select('id, first_name, last_name, avatar_url, bio').in('id', all)
    : { data: [] };
  const byId = new Map<string, any>(((users ?? []) as any[]).map((u) => [u.id, u]));
  for (const c of (courses ?? []) as any[]) {
    const people: PortalInstructor[] = [];
    for (const id of instructorIdsOf(c)) {
      const u = byId.get(id);
      const name = u ? [u.first_name, u.last_name].filter(Boolean).join(' ').trim() : '';
      if (name) people.push({ name, avatar: u.avatar_url || null, bio: u.bio || null });
    }
    out.set(c.id, people);
  }
  return out;
}

/**
 * Adds `instructors` (every lecturer, in order) to each course. The caller's
 * client must be allowed to read the users (an admin, or the server client).
 */
export async function attachInstructors<T extends { instructor_id?: string | null; instructor_ids?: string[] | null }>(
  db: any,
  courses: T[],
): Promise<(T & { instructors: CourseInstructor[] })[]> {
  const all = [...new Set(courses.flatMap(instructorIdsOf))];
  const byId = new Map<string, CourseInstructor>();
  if (all.length) {
    const { data } = await db.from('users').select('id, first_name, last_name, email').in('id', all);
    for (const u of (data ?? []) as CourseInstructor[]) byId.set(u.id, u);
  }
  return courses.map((c) => ({
    ...c,
    instructors: instructorIdsOf(c)
      .map((id) => byId.get(id))
      .filter((u): u is CourseInstructor => !!u),
  }));
}
