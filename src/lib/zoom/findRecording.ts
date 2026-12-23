import { loadIntegration } from '@/lib/integrations/store';
import { createZoomClient, type ZoomClient } from '@/lib/zoom/client';

/** Digits only: "845 2291 7734" and "845-2291-7734" are the same meeting. */
export function cleanMeetingId(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return digits.length >= 9 && digits.length <= 12 ? digits : null;
}

/** One session's uuid as sent by the browser: Zoom uuids are short base64 text. */
export function cleanMeetingUuid(raw: unknown): string | null {
  const v = String(raw ?? '').trim();
  return v && v.length <= 64 && /^[A-Za-z0-9+/=_-]+$/.test(v) ? v : null;
}

export type RecordingSummary = {
  meeting_id: string;
  /** This session's own id in Zoom (a recurring meeting has one per session). */
  uuid: string | null;
  topic: string | null;
  start_time: string | null;
  duration: number | null;
  videos: number;
};

type FoundError = { error: 'zoom_not_connected' | 'not_found' | 'no_video' | 'zoom_error' };

export type FoundRecording = FoundError | { rec: any; files: any[]; summary: RecordingSummary };

/** The school's Zoom client, or null when Zoom isn't connected. */
async function zoomFor(tenantId: string): Promise<ZoomClient | null> {
  const { data: integration } = await loadIntegration(tenantId, 'zoom', { enabledOnly: true });
  const c = integration?.credentials as any;
  if (!c?.account_id || !c?.client_id || !c?.client_secret) return null;
  return createZoomClient(c, integration?.settings as any);
}

const videosOf = (files: any[]) => files.filter((f) => String(f.file_type ?? '').toUpperCase() === 'MP4');

/** One recording (by meeting ID, or by one session's uuid), or why there is none. */
async function fetchRecording(zoom: ZoomClient, meetingId: string, idOrUuid: string): Promise<FoundRecording> {
  try {
    let rec: any;
    // Zoom limits how many requests come at once (429): wait a moment and ask again.
    for (let attempt = 0; ; attempt++) {
      try {
        rec = await zoom.getRecordings(idOrUuid);
        break;
      } catch (e: any) {
        if (e?.status !== 429 || attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
    // A uuid from the browser must belong to the meeting typed next to it.
    if (idOrUuid !== meetingId && rec?.id != null && String(rec.id) !== meetingId) return { error: 'not_found' };
    const files: any[] = (rec?.recording_files ?? []).filter((f: any) => f?.status !== 'deleted');
    const videos = videosOf(files);
    if (!videos.length) return { error: 'no_video' };
    return {
      rec,
      files,
      summary: { meeting_id: meetingId, uuid: rec?.uuid ?? null, topic: rec?.topic ?? null, start_time: rec?.start_time ?? null, duration: rec?.duration ?? null, videos: videos.length },
    };
  } catch (e: any) {
    const notFound = e?.status === 404 || e?.zoomCode === 3301 || e?.zoomCode === 3001;
    return { error: notFound ? 'not_found' : 'zoom_error' };
  }
}

/**
 * A meeting's cloud recording in the school's connected Zoom account, or why there is none.
 * With `uuid`, that one session's recording. Without it Zoom answers with the latest
 * recorded session, which for a recurring meeting may be the wrong one: see
 * listZoomRecordings and findZoomRecordingNear.
 */
export async function findZoomRecording(tenantId: string, meetingId: string, uuid?: string | null): Promise<FoundRecording> {
  const zoom = await zoomFor(tenantId);
  if (!zoom) return { error: 'zoom_not_connected' };
  return fetchRecording(zoom, meetingId, uuid || meetingId);
}

/** How many past sessions are checked for a recording (newest first). */
const MAX_SESSIONS = 40;

/**
 * Every recorded session of a meeting, newest first. A one-time meeting has one;
 * a recurring meeting shares its ID across sessions, so each comes with its own uuid.
 */
export async function listZoomRecordings(
  tenantId: string,
  meetingId: string,
): Promise<FoundError | { recordings: RecordingSummary[] }> {
  const zoom = await zoomFor(tenantId);
  if (!zoom) return { error: 'zoom_not_connected' };
  const sessions = (await zoom.listPastInstances(meetingId)).slice(0, MAX_SESSIONS);
  if (sessions.length <= 1) {
    const one = await fetchRecording(zoom, meetingId, meetingId);
    return 'error' in one ? one : { recordings: [one.summary] };
  }
  const found: FoundRecording[] = [];
  // Two at a time: Zoom refuses bursts of requests.
  for (let i = 0; i < sessions.length; i += 2) {
    found.push(...(await Promise.all(sessions.slice(i, i + 2).map((s) => fetchRecording(zoom, meetingId, s.uuid)))));
  }
  const recordings = found.flatMap((f) => ('error' in f ? [] : [f.summary]));
  if (!recordings.length) {
    const errors = found.map((f) => ('error' in f ? f.error : null));
    return { error: errors.includes('no_video') ? 'no_video' : errors.includes('zoom_error') ? 'zoom_error' : 'not_found' };
  }
  return { recordings: recordings.sort((a, b) => String(b.start_time ?? '').localeCompare(String(a.start_time ?? ''))) };
}

/** Sessions further than this from the lesson's time aren't its recording. */
const NEAR_MS = 36 * 3600 * 1000;

/** Of these recordings, the one held closest to `when`, if any is near enough. */
export function nearestRecording<T extends { start_time: string | null }>(recordings: T[], when: string | null | undefined): T | null {
  const target = when ? new Date(when).getTime() : NaN;
  if (Number.isNaN(target)) return null;
  let best: T | null = null;
  let bestGap = Infinity;
  for (const r of recordings) {
    const at = r.start_time ? new Date(r.start_time).getTime() : NaN;
    const gap = Math.abs(at - target);
    if (!Number.isNaN(at) && gap < bestGap) {
      best = r;
      bestGap = gap;
    }
  }
  return best && bestGap <= NEAR_MS ? best : null;
}

/**
 * The recording of the session held on the lesson's date. A one-time meeting just
 * has its recording. A recurring meeting with several recorded sessions gives the one
 * nearest `when`, or `pick_session` when none is near (the admin then chooses).
 */
export async function findZoomRecordingNear(
  tenantId: string,
  meetingId: string,
  when: string | null | undefined,
): Promise<FoundRecording | { error: 'pick_session' }> {
  const list = await listZoomRecordings(tenantId, meetingId);
  if ('error' in list) return list;
  if (list.recordings.length === 1) return findZoomRecording(tenantId, meetingId, list.recordings[0].uuid);
  const near = nearestRecording(list.recordings, when);
  if (!near) return { error: 'pick_session' };
  return findZoomRecording(tenantId, meetingId, near.uuid);
}
