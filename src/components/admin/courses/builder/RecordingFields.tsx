'use client';

import { useRef, useState } from 'react';
import { CheckCircle, FileVideo, Hash, Link2, Loader2, Search, Upload } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Translate } from './types';

export type RecordingSource = 'meeting' | 'file' | 'link';

/** The recording part of the lesson form. Applied after the lesson itself is saved. */
export interface RecordingFormState {
  /** '' = nothing added by hand in this edit. */
  recording_source: '' | RecordingSource;
  recording_meeting_id: string;
  /** The chosen session of a recurring meeting ('' = none chosen; the server then takes the lesson's date). */
  recording_meeting_uuid: string;
  /** Find showed several recorded sessions: one must be chosen. */
  recording_must_pick: boolean;
  recording_link: string;
  recording_passcode: string;
  recording_file: File | null;
  recording_notify: boolean;
  /** Remove the recording added by hand, on Save. */
  recording_remove: boolean;
  /** Save was pressed with a missing or invalid value: show the reasons by the fields. */
  recording_tried: boolean;
}

export const RECORDING_FORM_DEFAULTS: RecordingFormState = {
  recording_source: '',
  recording_meeting_id: '',
  recording_meeting_uuid: '',
  recording_must_pick: false,
  recording_link: '',
  recording_passcode: '',
  recording_file: null,
  recording_notify: false,
  recording_remove: false,
  recording_tried: false,
};

export const MAX_RECORDING_BYTES = 5 * 1024 * 1024 * 1024;

/** Why the recording part can't be saved yet, or null. Same checks the server makes. */
export function recordingProblem(form: RecordingFormState, t: Translate): string | null {
  if (!form.recording_source || form.recording_remove) return null;
  if (form.recording_source === 'meeting') {
    const digits = form.recording_meeting_id.replace(/\D/g, '');
    if (!digits) return t('admin.courses.builder.rec.needMeetingId', 'Type the Zoom meeting ID.');
    if (digits.length < 9 || digits.length > 12) return t('admin.courses.builder.rec.badMeetingId', 'A Zoom meeting ID has 9 to 12 digits.');
    if (form.recording_must_pick && !form.recording_meeting_uuid) return t('admin.courses.builder.rec.pickSession', 'Choose which session this lesson’s recording is.');
  }
  if (form.recording_source === 'file') {
    if (!form.recording_file) return t('admin.courses.builder.rec.needFile', 'Choose the recording file.');
    if (form.recording_file.size > MAX_RECORDING_BYTES) return t('admin.courses.builder.rec.fileTooBig', 'The file is larger than 5 GB.');
  }
  if (form.recording_source === 'link') {
    if (!form.recording_link.trim()) return t('admin.courses.builder.rec.needLink', 'Paste the link to the recording.');
    if (!/^https:\/\/\S+$/i.test(form.recording_link.trim())) return t('admin.courses.builder.rec.badLink', 'The link must start with https://');
  }
  return null;
}

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / 1024 / 1024)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

type Session = { uuid: string | null; topic: string | null; start_time: string | null; duration: number | null; videos: number };
type Found = Session & { recordings?: Session[] };

/** "2026-03-10": the day a session was held, in the school's time zone. */
function dayIn(iso: string | null, timeZone?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/**
 * Three ways to add a recording by hand: find it in Zoom by meeting ID (plays in
 * the portal), upload the video file (plays in the portal), or paste a link to it
 * (opens where it lives, with its passcode). A recording added here wins over
 * the automatic one.
 */
export function RecordingFields({
  form,
  setForm,
  t,
  direction,
  lessonDate,
  timeZone,
}: {
  form: RecordingFormState;
  setForm: (patch: Partial<RecordingFormState>) => void;
  t: Translate;
  direction: 'ltr' | 'rtl';
  /** The lesson's day ("2026-03-10"): the session held that day is chosen for you. */
  lessonDate?: string;
  /** The school's time zone, for the day each session was held. */
  timeZone?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const problem = form.recording_tried ? recordingProblem(form, t) : null;
  const locale = direction === 'rtl' ? 'he-IL' : 'en-US';

  const options: { value: RecordingSource; icon: typeof Hash; title: string; hint: string }[] = [
    { value: 'meeting', icon: Hash, title: t('admin.courses.builder.rec.byMeeting', 'Zoom meeting ID'), hint: t('admin.courses.builder.rec.byMeetingHint', 'Fetched from Zoom') },
    { value: 'file', icon: Upload, title: t('admin.courses.builder.rec.byFile', 'Upload a file'), hint: t('admin.courses.builder.rec.byFileHint', 'MP4 up to 5 GB') },
    { value: 'link', icon: Link2, title: t('admin.courses.builder.rec.byLink', 'Link'), hint: t('admin.courses.builder.rec.byLinkHint', 'Opens where it lives') },
  ];

  const lookup = async () => {
    setFound(null);
    setLookupError(null);
    const digits = form.recording_meeting_id.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 12) {
      setLookupError(t('admin.courses.builder.rec.badMeetingId', 'A Zoom meeting ID has 9 to 12 digits.'));
      return;
    }
    setLooking(true);
    try {
      const res = await fetch(`/api/admin/zoom/recording-lookup?meeting_id=${digits}`);
      const json = await res.json().catch(() => ({}));
      if (json.success) {
        const data: Found = json.data;
        setFound(data);
        const sessions = data.recordings ?? [];
        if (sessions.length > 1) {
          // A recurring meeting: one ID, several recorded sessions. The one held on
          // the lesson's day is chosen for you; otherwise the admin chooses.
          const sameDay = lessonDate ? sessions.filter((s) => dayIn(s.start_time, timeZone) === lessonDate) : [];
          setForm({ recording_must_pick: true, recording_meeting_uuid: sameDay.length === 1 ? sameDay[0].uuid ?? '' : '' });
        } else {
          setForm({ recording_must_pick: false, recording_meeting_uuid: sessions[0]?.uuid ?? data.uuid ?? '' });
        }
      } else
        setLookupError(
          json.code === 'not_found'
            ? t('admin.courses.builder.rec.notFound', "Zoom has no cloud recording for this meeting. Check the ID, or that it was recorded to the cloud in the school's Zoom account.")
            : json.code === 'no_video'
              ? t('admin.courses.builder.rec.noVideo', 'Zoom has this meeting, but no video file yet. Try again later.')
              : json.code === 'zoom_not_connected'
                ? t('admin.courses.builder.rec.zoomOff', 'Zoom is not connected. Connect it in Settings › Integrations.')
                : t('admin.courses.builder.rec.lookupFailed', "Couldn't reach Zoom. Try again."),
        );
    } catch {
      setLookupError(t('admin.courses.builder.rec.lookupFailed', "Couldn't reach Zoom. Try again."));
    } finally {
      setLooking(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('admin.courses.builder.rec.how', 'How to add the recording')}>
        {options.map((o) => {
          const on = form.recording_source === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setForm({ recording_source: o.value, recording_tried: false })}
              className={`flex min-h-[72px] flex-col items-start justify-center gap-0.5 rounded-xl border p-2.5 text-start ${
                on ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-card hover:bg-muted'
              }`}
            >
              <o.icon className={`h-4 w-4 ${on ? 'text-primary' : 'text-muted-foreground'}`} aria-hidden />
              <span className="text-[13px] font-bold leading-tight">{o.title}</span>
              <span className="text-[11.5px] leading-tight text-muted-foreground">{o.hint}</span>
            </button>
          );
        })}
      </div>

      {form.recording_source === 'meeting' && (
        <div className="space-y-1.5">
          <Label htmlFor="rec-meeting">{t('admin.courses.builder.rec.meetingId', 'Zoom meeting ID')} *</Label>
          <div className="flex gap-2">
            <Input
              id="rec-meeting"
              dir="ltr"
              inputMode="numeric"
              value={form.recording_meeting_id}
              onChange={(e) => {
                setForm({ recording_meeting_id: e.target.value, recording_meeting_uuid: '', recording_must_pick: false });
                setFound(null);
                setLookupError(null);
              }}
              placeholder="845 2291 7734"
              aria-invalid={!!problem}
              className="flex-1"
            />
            <button
              type="button"
              onClick={lookup}
              disabled={looking}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-[13px] font-semibold hover:bg-muted disabled:opacity-60"
            >
              {looking ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Search className="h-3.5 w-3.5" aria-hidden />}
              {t('admin.courses.builder.rec.find', 'Find')}
            </button>
          </div>
          {found && (found.recordings?.length ?? 0) > 1 && (
            <div className="space-y-1.5 rounded-lg border border-border p-2.5" role="radiogroup" aria-label={t('admin.courses.builder.rec.whichSession', 'Which session?')}>
              <p className="text-[13px] font-semibold">
                {t('admin.courses.builder.rec.manySessions', 'This is a recurring meeting with {count} recorded sessions. Choose this lesson’s session:').replace(
                  '{count}',
                  String(found.recordings!.length),
                )}
              </p>
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {found.recordings!.map((s) => {
                  const on = !!s.uuid && form.recording_meeting_uuid === s.uuid;
                  const sameDay = !!lessonDate && dayIn(s.start_time, timeZone) === lessonDate;
                  return (
                    <label
                      key={s.uuid ?? s.start_time ?? ''}
                      className={`flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] ${on ? 'bg-primary/10 ring-1 ring-primary' : 'hover:bg-muted'}`}
                    >
                      <input
                        type="radio"
                        name="rec-session"
                        checked={on}
                        onChange={() => setForm({ recording_meeting_uuid: s.uuid ?? '' })}
                        className="h-4 w-4 accent-[hsl(var(--primary))]"
                      />
                      <span className="flex-1">
                        {s.start_time ? new Date(s.start_time).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }) : '—'}
                        {s.duration ? ` · ${s.duration} ${t('admin.courses.builder.rec.minutes', 'min')}` : ''}
                      </span>
                      {sameDay && (
                        <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11.5px] font-semibold text-green-800 dark:bg-green-950/50 dark:text-green-200">
                          {t('admin.courses.builder.rec.lessonDay', 'Lesson date')}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          {found && (found.recordings?.length ?? 0) <= 1 && (
            <p className="flex items-start gap-1.5 rounded-lg bg-green-50 px-3 py-2 text-[13px] text-green-900 dark:bg-green-950/40 dark:text-green-200">
              <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                {t('admin.courses.builder.rec.found', 'Recording found')}: <bdi>{found.topic || '—'}</bdi>
                {found.start_time ? ` · ${new Date(found.start_time).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
                {found.duration ? ` · ${found.duration} ${t('admin.courses.builder.rec.minutes', 'min')}` : ''}
              </span>
            </p>
          )}
          {lookupError && <p className="text-[13px] text-red-700 dark:text-red-400">{lookupError}</p>}
          <p className="text-xs text-muted-foreground">
            {t('admin.courses.builder.rec.meetingHelp', "The meeting must be recorded to the cloud in the school's Zoom account. It plays inside the portal.")}
          </p>
        </div>
      )}

      {form.recording_source === 'file' && (
        <div className="space-y-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/x-m4v,audio/mpeg,audio/mp4,audio/x-m4a"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setForm({ recording_file: f });
              if (fileRef.current) fileRef.current.value = '';
            }}
          />
          {form.recording_file ? (
            <div className="flex items-center gap-3 rounded-xl border border-border p-3">
              <FileVideo className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold" dir="auto">{form.recording_file.name}</div>
                <div className="text-xs text-muted-foreground">{formatSize(form.recording_file.size)}</div>
              </div>
              <button type="button" onClick={() => fileRef.current?.click()} className="min-h-[38px] rounded-lg border border-border bg-card px-3 text-[13px] font-semibold hover:bg-muted">
                {t('admin.courses.builder.rec.replaceFile', 'Replace')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={`flex min-h-[64px] w-full items-center justify-center gap-2 rounded-xl border border-dashed text-sm font-semibold hover:bg-muted ${
                problem ? 'border-red-400' : 'border-border'
              }`}
            >
              <Upload className="h-4 w-4" aria-hidden />
              {t('admin.courses.builder.rec.chooseFile', 'Choose the recording file')}
            </button>
          )}
          <p className="text-xs text-muted-foreground">
            {t('admin.courses.builder.rec.fileHelp', 'The file uploads when you save the lesson. A big file can take a few minutes; keep this window open.')}
          </p>
        </div>
      )}

      {form.recording_source === 'link' && (
        <>
          <div className="space-y-1.5">
            <Label htmlFor="rec-link">{t('admin.courses.builder.rec.link', 'Link to the recording')} *</Label>
            <Input
              id="rec-link"
              type="url"
              dir="ltr"
              value={form.recording_link}
              onChange={(e) => setForm({ recording_link: e.target.value })}
              placeholder="https://zoom.us/rec/share/…"
              aria-invalid={!!problem}
            />
            <p className="text-xs text-muted-foreground">
              {t('admin.courses.builder.rec.linkHelp', 'In Zoom: Recordings › the recording › Share › Copy shareable link. Clients open it in a new tab.')}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rec-pass">{t('admin.courses.builder.rec.passcode', 'Viewing passcode (if Zoom asks)')}</Label>
            <Input id="rec-pass" dir="ltr" value={form.recording_passcode} onChange={(e) => setForm({ recording_passcode: e.target.value })} className="max-w-[240px]" />
          </div>
        </>
      )}

      {problem && (
        <p role="alert" className="text-[13px] font-medium text-red-700 dark:text-red-400">
          {problem}
        </p>
      )}

      {form.recording_source && (
        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-muted/50 px-3 py-2.5 text-[13.5px]">
          <input type="checkbox" checked={form.recording_notify} onChange={(e) => setForm({ recording_notify: e.target.checked })} className="h-4 w-4 accent-[hsl(var(--primary))]" />
          {t('admin.courses.builder.rec.notify', 'Tell enrolled clients the recording is ready (by their message settings)')}
        </label>
      )}
    </div>
  );
}
