import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { cleanMeetingId, listZoomRecordings } from '@/lib/zoom/findRecording';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/zoom/recording-lookup?meeting_id=…
 * The lesson panel's "Find" button: is there a cloud recording for this meeting in
 * the school's Zoom account? Answers each recorded session's topic, date and length,
 * so the admin can choose the right session of a recurring meeting. Saves nothing.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ success: false, code: 'unauthorized' }, { status: 401 });
  const { data: me } = await supabase.from('users').select('role, tenant_id').eq('id', user.id).single();
  if (!me || !['admin', 'super_admin'].includes(me.role) || !me.tenant_id) {
    return NextResponse.json({ success: false, code: 'forbidden' }, { status: 403 });
  }
  const meetingId = cleanMeetingId(new URL(request.url).searchParams.get('meeting_id'));
  if (!meetingId) return NextResponse.json({ success: false, code: 'bad_meeting_id' }, { status: 400 });
  const found = await listZoomRecordings(me.tenant_id, meetingId);
  if ('error' in found) return NextResponse.json({ success: false, code: found.error }, { status: 404 });
  // The newest session's details as before, plus every recorded session (several
  // for a recurring meeting, which keeps one ID for all its sessions).
  return NextResponse.json({ success: true, data: { ...found.recordings[0], recordings: found.recordings } });
}
