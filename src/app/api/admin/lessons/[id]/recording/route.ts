import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient, createClient } from '@/lib/supabase/server';
import { cleanMeetingId, cleanMeetingUuid, findZoomRecording as findRecording, findZoomRecordingNear } from '@/lib/zoom/findRecording';
import { notifyRecordingReady, RECORDINGS_BUCKET } from '@/lib/lms/recordingReady';
import { mainZoomVideo } from '@/lib/zoom/mainVideo';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> | { id: string } };

/**
 * A lesson's recording added by hand, from the lesson panel:
 *   GET    → what the lesson has now ({ source, url, passcode, file_name, meeting_id }).
 *            The "Find" button uses /api/admin/zoom/recording-lookup.
 *   POST   → saves one of { source: 'meeting', meeting_id, meeting_uuid? } | { source: 'file', path } |
 *            { source: 'link', url, passcode }, plus `notify` to tell enrolled clients.
 *   DELETE → removes it; the lesson goes back to its automatic Zoom recording, if any.
 * Admins only. A hand-added recording is never replaced by the automatic one.
 */
async function authorize(context: Ctx) {
  const { id } = await context.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }) };
  const { data: me } = await supabase.from('users').select('role').eq('id', user.id).single();
  if (!me || !['admin', 'super_admin'].includes(me.role)) {
    return { error: NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 }) };
  }
  const admin = createAdminClient();
  const { data: lesson } = await admin.from('lessons').select('id, tenant_id, title, start_time').eq('id', id).maybeSingle();
  if (!lesson) return { error: NextResponse.json({ success: false, error: 'Lesson not found' }, { status: 404 }) };
  return { admin, lesson };
}

export async function GET(_request: NextRequest, context: Ctx) {
  const auth = await authorize(context);
  if ('error' in auth) return auth.error;
  const { admin, lesson } = auth;

  const { data, error } = await admin
    .from('lessons')
    .select('recording_source, recording_url, recording_passcode, recording_file_path')
    .eq('id', lesson.id)
    .maybeSingle();
  // Before the recording columns are added, there is simply nothing added by hand.
  if (error) return NextResponse.json({ success: true, data: { source: null, ready: false } });
  const { data: session } = await admin
    .from('zoom_sessions')
    .select('zoom_meeting_id, recording_status')
    .eq('lesson_id', lesson.id)
    .maybeSingle();
  return NextResponse.json({
    success: true,
    data: {
      ready: true,
      source: data?.recording_source ?? null,
      url: data?.recording_source === 'link' ? data.recording_url : null,
      passcode: data?.recording_source === 'link' ? data.recording_passcode : null,
      file_name: data?.recording_file_path ? data.recording_file_path.split('/').pop()?.replace(/^\d+-/, '') : null,
      meeting_id: data?.recording_source === 'meeting' ? session?.zoom_meeting_id ?? null : null,
    },
  });
}

export async function POST(request: NextRequest, context: Ctx) {
  const auth = await authorize(context);
  if ('error' in auth) return auth.error;
  const { admin, lesson } = auth;
  const body = await request.json().catch(() => ({}));
  const source = body?.source;
  const now = new Date().toISOString();
  let lessonPatch: Record<string, unknown>;
  let recordingFiles: unknown[] | null = null;
  let meetingId: string | null = null;

  if (source === 'meeting') {
    meetingId = cleanMeetingId(body.meeting_id);
    if (!meetingId) return NextResponse.json({ success: false, code: 'bad_meeting_id' }, { status: 400 });
    // The session the admin chose; otherwise the one held on the lesson's date (a
    // recurring meeting keeps one ID for all its sessions).
    const uuid = cleanMeetingUuid(body.meeting_uuid);
    const found = uuid
      ? await findRecording(lesson.tenant_id, meetingId, uuid)
      : await findZoomRecordingNear(lesson.tenant_id, meetingId, (lesson as any).start_time);
    if ('error' in found) {
      return NextResponse.json({ success: false, code: found.error }, { status: found.error === 'pick_session' ? 409 : 404 });
    }
    recordingFiles = found.files;
    const mp4 = mainZoomVideo<any>(found.files);
    const sessionPatch = {
      zoom_meeting_uuid: found.rec?.uuid ?? null,
      recording_status: 'ready',
      recording_files: found.files,
      recording_play_url: found.rec?.share_url ?? null,
      recording_download_url: mp4?.download_url ?? null,
      updated_at: now,
    };
    // The recording plays from the lesson's Zoom session, like an automatic one.
    const { data: session } = await admin.from('zoom_sessions').select('id').eq('lesson_id', lesson.id).maybeSingle();
    const { error: sessionError } = session
      ? await admin.from('zoom_sessions').update(sessionPatch).eq('id', session.id)
      : await admin.from('zoom_sessions').insert({
          ...sessionPatch,
          tenant_id: lesson.tenant_id,
          lesson_id: lesson.id,
          zoom_meeting_id: meetingId,
          platform: 'zoom',
          duration_minutes: found.rec?.duration ?? null,
          scheduled_start: found.rec?.start_time ?? null,
        });
    if (sessionError) {
      console.error('[recording] zoom_sessions save failed:', sessionError);
      return NextResponse.json({ success: false, code: 'save_failed' }, { status: 500 });
    }
    lessonPatch = {
      recording_source: 'meeting',
      recording_url: found.rec?.share_url ?? mp4?.download_url ?? null,
      recording_passcode: null,
      recording_file_path: null,
    };
  } else if (source === 'file') {
    const path = String(body.path ?? '');
    if (!path.startsWith(`${lesson.id}/`)) return NextResponse.json({ success: false, code: 'bad_file' }, { status: 400 });
    lessonPatch = {
      recording_source: 'file',
      // Points at the portal's own player, which signs a short-lived link to the file.
      recording_url: `/api/user/lessons/${lesson.id}/recording`,
      recording_passcode: null,
      recording_file_path: path,
    };
  } else if (source === 'link') {
    const url = String(body.url ?? '').trim();
    if (!/^https:\/\/\S+$/i.test(url)) return NextResponse.json({ success: false, code: 'bad_link' }, { status: 400 });
    lessonPatch = {
      recording_source: 'link',
      recording_url: url,
      recording_passcode: String(body.passcode ?? '').trim() || null,
      recording_file_path: null,
    };
  } else {
    return NextResponse.json({ success: false, code: 'bad_source' }, { status: 400 });
  }

  // An earlier uploaded file that's no longer used is removed.
  const { data: before } = await admin.from('lessons').select('recording_file_path').eq('id', lesson.id).maybeSingle();
  const { error } = await admin.from('lessons').update({ ...lessonPatch, status: 'completed', updated_at: now }).eq('id', lesson.id);
  if (error) {
    console.error('[recording] lesson save failed:', error);
    // Most likely the recording columns haven't been added to the database yet.
    return NextResponse.json({ success: false, code: 'not_ready', error: error.message }, { status: 500 });
  }
  const oldPath = (before as any)?.recording_file_path as string | null | undefined;
  if (oldPath && oldPath !== lessonPatch.recording_file_path) {
    await admin.storage.from(RECORDINGS_BUCKET).remove([oldPath]);
  }

  let notified = 0;
  if (body.notify) {
    const result = await notifyRecordingReady({ tenantId: lesson.tenant_id, lessonId: lesson.id, meetingId, recordingFiles });
    notified = result.recipients;
  }
  return NextResponse.json({ success: true, data: { source, notified } });
}

export async function DELETE(_request: NextRequest, context: Ctx) {
  const auth = await authorize(context);
  if ('error' in auth) return auth.error;
  const { admin, lesson } = auth;
  const { data: before, error: readError } = await admin
    .from('lessons')
    .select('recording_source, recording_file_path')
    .eq('id', lesson.id)
    .maybeSingle();
  if (readError) return NextResponse.json({ success: false, code: 'not_ready' }, { status: 500 });

  // Back to the automatic Zoom recording, when the lesson's own meeting has one.
  const { data: session } = await admin.from('zoom_sessions').select('recording_play_url, recording_download_url').eq('lesson_id', lesson.id).maybeSingle();
  const keepZoom = before?.recording_source === 'meeting' ? null : session?.recording_play_url || session?.recording_download_url || null;
  const { error } = await admin
    .from('lessons')
    .update({ recording_source: null, recording_passcode: null, recording_file_path: null, recording_url: keepZoom, updated_at: new Date().toISOString() })
    .eq('id', lesson.id);
  if (error) return NextResponse.json({ success: false, code: 'save_failed' }, { status: 500 });
  if (before?.recording_source === 'meeting') {
    await admin
      .from('zoom_sessions')
      .update({ recording_status: 'none', recording_files: null, recording_play_url: null, recording_download_url: null })
      .eq('lesson_id', lesson.id);
  }
  if (before?.recording_file_path) await admin.storage.from(RECORDINGS_BUCKET).remove([before.recording_file_path]);
  return NextResponse.json({ success: true });
}
