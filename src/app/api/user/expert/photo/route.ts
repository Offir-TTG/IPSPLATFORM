import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/middleware/auth';
import { uploadExpertPhoto } from '@/lib/experts/school';

export const dynamic = 'force-dynamic';

/** A new photo for the client's directory profile (used once approved). */
export const POST = withAuth(async (request: NextRequest, user: { id: string }) => {
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'לא נבחרה תמונה.' }, { status: 400 });
  const r = await uploadExpertPhoto(user.id, file);
  return 'error' in r ? NextResponse.json(r, { status: 400 }) : NextResponse.json(r);
}, ['client', 'instructor', 'admin', 'super_admin']);
