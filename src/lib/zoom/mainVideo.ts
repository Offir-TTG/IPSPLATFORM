/**
 * The video to play from a Zoom session's recording files. A session can hold
 * several: Zoom starts a new recording each time recording is stopped and started
 * again, so a false start leaves a clip of a few seconds before the real class.
 * Of the speaker-view videos (else any video), the longest one is the class.
 */
export function mainZoomVideo<T = any>(files: unknown, field: 'download_url' | 'play_url' = 'download_url'): T | null {
  let list: any[] = [];
  try {
    list = Array.isArray(files) ? files : typeof files === 'string' ? JSON.parse(files) : [];
  } catch {
    return null;
  }
  const videos = list.filter((f) => f?.[field] && String(f.file_type ?? '').toUpperCase() === 'MP4' && f.status !== 'deleted');
  const speaker = videos.filter((f) => f.recording_type === 'shared_screen_with_speaker_view');
  const pool = speaker.length ? speaker : videos;
  const length = (f: any) => {
    const ms = new Date(f.recording_end).getTime() - new Date(f.recording_start).getTime();
    return Number.isFinite(ms) ? ms : 0;
  };
  let best: any = null;
  for (const f of pool) {
    if (!best || length(f) > length(best) || (length(f) === length(best) && (f.file_size ?? 0) > (best.file_size ?? 0))) best = f;
  }
  return best;
}
