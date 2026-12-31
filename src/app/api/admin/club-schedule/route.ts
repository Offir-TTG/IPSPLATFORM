import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { loadUpcomingLessons } from '@/lib/lms/clubSchedule';

export const dynamic = 'force-dynamic';

/**
 * Called by IParentingSchool for its club calendar: the next meetings of the
 * courses the website admin chose, as members see them.
 *
 *   GET ?course_ids=<uuid>,<uuid>&limit=<n>
 *     → { lessons: [{ id, course_id, title, start_time, duration_minutes, status }] }
 *
 * Up to `limit` meetings per course (default 12, max 50), at most 10 courses,
 * soonest first. Never returns Zoom links, recordings, content or materials.
 *
 * Auth: Authorization: Bearer <CRM_LOOKUP_SECRET> (the same shared secret as
 * /api/admin/customer-lookup).
 */
const NO_STORE = { 'Cache-Control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function authorised(request: NextRequest): NextResponse | null {
  const secret = process.env.CRM_LOOKUP_SECRET;
  if (!secret) return NextResponse.json({ error: 'CRM_LOOKUP_SECRET is not configured' }, { status: 500, headers: NO_STORE });
  if ((request.headers.get('authorization') ?? '') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
  }
  return null;
}

export async function GET(request: NextRequest) {
  const denied = authorised(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const courseIds = [...new Set((params.get('course_ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
  if (!courseIds.length || courseIds.length > 10 || !courseIds.every((id) => UUID.test(id))) {
    return NextResponse.json({ error: 'course_ids must be 1 to 10 course ids, separated by commas' }, { status: 400, headers: NO_STORE });
  }
  const rawLimit = params.get('limit');
  const limit = rawLimit === null || rawLimit === '' ? 12 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1) {
    return NextResponse.json({ error: 'limit must be a whole number from 1 to 50' }, { status: 400, headers: NO_STORE });
  }

  try {
    const lessons = await loadUpcomingLessons(createAdminClient(), courseIds, Math.min(limit, 50));
    return NextResponse.json({ lessons }, { headers: NO_STORE });
  } catch (error) {
    console.error('[club-schedule]', error);
    return NextResponse.json({ error: 'Could not load the schedule' }, { status: 500, headers: NO_STORE });
  }
}
