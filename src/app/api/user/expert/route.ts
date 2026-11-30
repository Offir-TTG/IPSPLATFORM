import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/middleware/auth';
import { askSchool } from '@/lib/experts/school';

export const dynamic = 'force-dynamic';

/**
 * The signed-in client's expert space: send profile changes for approval,
 * or mark their enquiries as seen. Passed on to the school's directory.
 *
 *   POST /api/user/expert { action: 'submit', draft } | { action: 'seen' }
 */
export const POST = withAuth(async (request: NextRequest, user: { id: string }) => {
  const body = (await request.json().catch(() => null)) as { action?: string; draft?: unknown } | null;
  if (body?.action !== 'submit' && body?.action !== 'seen') {
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  }
  const r = await askSchool<Record<string, unknown>>(body.action, user.id, body.action === 'submit' ? { draft: body.draft } : {}, 20000);
  if (r.ok) return NextResponse.json(r.data);
  return NextResponse.json(r.data ?? { error: 'לא הצלחנו להגיע לאתר. נסו שוב בעוד רגע.' }, { status: r.status || 502 });
}, ['client', 'instructor', 'admin', 'super_admin']);
