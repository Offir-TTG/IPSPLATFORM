import { loadIntegration } from '@/lib/integrations/store';
import { createZoomClient } from '@/lib/zoom/client';

/** Digits only: "845 2291 7734" and "845-2291-7734" are the same meeting. */
export function cleanMeetingId(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 12 ? digits : null;
}

export type FoundRecording =
  | { error: 'zoom_not_connected' | 'not_found' | 'no_video' | 'zoom_error' }
  | {
      rec: any;
      files: any[];
      summary: { meeting_id: string; topic: string | null; start_time: string | null; duration: number | null; videos: number };
    };

/** A meeting's cloud recording in the school's connected Zoom account, or why there is none.
 *  For a recurring meeting Zoom answers with its latest recorded occurrence. */
export async function findZoomRecording(tenantId: string, meetingId: string): Promise<FoundRecording> {
  const { data: integration } = await loadIntegration(tenantId, 'zoom', { enabledOnly: true });
  const c = integration?.credentials as any;
  if (!c?.account_id || !c?.client_id || !c?.client_secret) return { error: 'zoom_not_connected' };
  try {
    const zoom = createZoomClient(c, integration?.settings as any);
    const rec: any = await zoom.getRecordings(meetingId);
    const files: any[] = (rec?.recording_files ?? []).filter((f: any) => f?.status !== 'deleted');
    const videos = files.filter((f) => String(f.file_type ?? '').toUpperCase() === 'MP4');
    if (!videos.length) return { error: 'no_video' };
    return {
      rec,
      files,
      summary: { meeting_id: meetingId, topic: rec?.topic ?? null, start_time: rec?.start_time ?? null, duration: rec?.duration ?? null, videos: videos.length },
    };
  } catch (e: any) {
    const notFound = e?.status === 404 || e?.zoomCode === 3301 || e?.zoomCode === 3001;
    return { error: notFound ? 'not_found' : 'zoom_error' };
  }
}
