import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { loadUpcomingLessons } from '@/lib/lms/clubSchedule';

export const dynamic = 'force-dynamic';

/**
 * Called by IParentingSchool, whose admin picks which portal courses its club
 * calendar shows (the meetings come from /api/admin/club-schedule).
 *
 *   GET → { courses: [{ id, title, course_type, is_published, is_active,
 *                       program_name, is_subscription, upcoming_count }] }
 *
 * Active courses only; unpublished ones are listed but flagged. A course is a
 * subscription when a product sold for it, or for a program it belongs to, is
 * billed as a subscription. upcoming_count counts the meetings members would
 * see. Subscriptions first, then by title.
 *
 * Auth: Authorization: Bearer <CRM_LOOKUP_SECRET> (the same shared secret as
 * /api/admin/customer-lookup).
 */
const NO_STORE = { 'Cache-Control': 'no-store' };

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

  try {
    const db = createAdminClient();
    const { data: courses, error } = await db
      .from('courses')
      .select('id, title, course_type, is_published, is_active, product_id')
      .eq('is_active', true);
    if (error) throw error;
    const courseIds = (courses ?? []).map((c) => c.id as string);
    if (!courseIds.length) return NextResponse.json({ courses: [] }, { headers: NO_STORE });

    const { data: links, error: linkError } = await db
      .from('program_courses')
      .select('program_id, course_id, order')
      .in('course_id', courseIds);
    if (linkError) throw linkError;
    const programIds = [...new Set((links ?? []).map((l) => l.program_id as string))];

    const [programsResult, productsResult, lessons] = await Promise.all([
      programIds.length
        ? db.from('programs').select('id, name, product_id').in('id', programIds)
        : Promise.resolve({ data: [] as any[], error: null }),
      db.from('products').select('id, course_id, program_id, payment_model').eq('payment_model', 'subscription'),
      loadUpcomingLessons(db, courseIds),
    ]);
    if (programsResult.error) throw programsResult.error;
    if (productsResult.error) throw productsResult.error;

    const programById = new Map((programsResult.data ?? []).map((p: any) => [p.id as string, p]));
    const subscriptionProducts = productsResult.data ?? [];
    const subscriptionIds = new Set(subscriptionProducts.map((p: any) => p.id as string));
    const subscriptionCourses = new Set(subscriptionProducts.map((p: any) => p.course_id).filter(Boolean));
    const subscriptionPrograms = new Set(subscriptionProducts.map((p: any) => p.program_id).filter(Boolean));
    // A program counts too when its own product_id points at a subscription product.
    for (const p of programById.values()) if (p.product_id && subscriptionIds.has(p.product_id)) subscriptionPrograms.add(p.id);

    const upcoming = new Map<string, number>();
    for (const l of lessons) upcoming.set(l.course_id, (upcoming.get(l.course_id) ?? 0) + 1);

    const result = (courses ?? []).map((c: any) => {
      const programsOfCourse = (links ?? [])
        .filter((l) => l.course_id === c.id)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        .map((l) => l.program_id as string);
      const firstProgram = programsOfCourse.map((id) => programById.get(id)).find(Boolean);
      return {
        id: c.id as string,
        title: (c.title as string) ?? '',
        course_type: (c.course_type as string | null) ?? null,
        is_published: !!c.is_published,
        is_active: !!c.is_active,
        program_name: (firstProgram?.name as string | undefined) ?? null,
        is_subscription:
          subscriptionCourses.has(c.id) ||
          (!!c.product_id && subscriptionIds.has(c.product_id)) ||
          programsOfCourse.some((id) => subscriptionPrograms.has(id)),
        upcoming_count: upcoming.get(c.id) ?? 0,
      };
    });
    result.sort((a, b) => Number(b.is_subscription) - Number(a.is_subscription) || a.title.localeCompare(b.title, 'he'));

    return NextResponse.json({ courses: result }, { headers: NO_STORE });
  } catch (error) {
    console.error('[club-courses]', error);
    return NextResponse.json({ error: 'Could not load the courses' }, { status: 500, headers: NO_STORE });
  }
}
