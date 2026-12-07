import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { RECORDINGS_BUCKET } from '@/lib/lms/recordingReady';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> | { id: string } };

/**
 * POST /api/admin/lessons/[id]/recording/upload-url  { file_name }
 * A one-time link the admin's browser uploads the recording to, straight into
 * the private bucket: the file never passes through this server. Then the
 * panel saves it with POST …/recording { source: 'file', path }.
 */
export async function POST(request: NextRequest, context: Ctx) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  const { data: me } = await supabase.from('users').select('role').eq('id', user.id).single();
  if (!me || !['admin', 'super_admin'].includes(me.role)) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

  const admin = createAdminClient();
  const { data: lesson } = await admin.from('lessons').select('id').eq('id', id).maybeSingle();
  if (!lesson) return NextResponse.json({ success: false, error: 'Lesson not found' }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const name = String(body?.file_name ?? 'recording.mp4');
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : '.mp4';
  const base =
    (dot >= 0 ? name.slice(0, dot) : name)
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'recording';
  const path = `${lesson.id}/${Date.now()}-${base}${ext}`;

  const { data, error } = await admin.storage.from(RECORDINGS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) {
    console.error('[recording] signed upload url failed:', error);
    return NextResponse.json({ success: false, error: error?.message ?? 'Could not prepare the upload' }, { status: 500 });
  }
  return NextResponse.json({ success: true, data: { path, token: data.token, bucket: RECORDINGS_BUCKET } });
}
