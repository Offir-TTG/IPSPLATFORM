'use client';

import { fillNameCodes } from '@/lib/lms/nameCodes';
import { useMemo, useState } from 'react';
import { Check, Loader2, Minus, Plus, Video, VideoOff, X } from 'lucide-react';
import { SidePanel, panelPrimary, panelSecondary } from './SidePanel';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import TokenInserter, { type Token } from '@/components/ui/token-inserter';
import type { ZoomSettings } from '@/components/admin/lms/ZoomSettingsPanel';
import { OnOffRow, ZoomMeetingSettings } from './ZoomMeetingSettings';
import { DurationPicker, Segmented, TimezonePicker } from './pickers';
import { joinedBar, joinedSegment } from '@/components/admin/notifications/kit';
import type { Translate } from './types';

/** The page's series form, field for field (the bulk-smart API reads these). */
export interface BulkLessonFormState {
  series_name: string;
  count: string;
  titlePattern: string;
  is_recurring: boolean;
  recurrence_pattern: string;
  start_date: string;
  start_time: string;
  duration_minutes: string;
  timezone: string;
  weekly_days: number[];
  /** Dates ("YYYY-MM-DD") of the series left out, such as a holiday week. */
  skipped_days?: string[];
  /** A different time ("HH:mm") for some dates ("YYYY-MM-DD"); the rest use start_time. */
  time_overrides?: Record<string, string>;
  end_type: string;
  end_count: string;
  end_date: string;
  create_meeting: boolean;
  meeting_platform: 'zoom' | 'daily';
  create_zoom: boolean;
  zoom_topic_pattern: string;
  zoom_agenda: string;
  zoom_recurring: boolean;
  create_daily: boolean;
  daily_room_pattern: string;
  zoom_passcode: string;
  zoom_waiting_room: boolean;
  zoom_join_before_host: boolean;
  zoom_mute_upon_entry: boolean;
  zoom_require_authentication: boolean;
  zoom_host_video: boolean;
  zoom_participant_video: boolean;
  zoom_audio: string;
  zoom_auto_recording: string;
  is_published: boolean;
  zoom_record_speaker_view: boolean;
  zoom_recording_disclaimer: boolean;
}

/**
 * The calendar days of the series, "YYYY-MM-DD", the same way the page
 * computes them before saving: weekly starts on the chosen weekday on or
 * after the start date; daily adds one day.
 */
export function seriesDays(form: Pick<BulkLessonFormState, 'start_date' | 'is_recurring' | 'recurrence_pattern' | 'weekly_days'>, count: number): string[] {
  if (!form.start_date || !Number.isFinite(count) || count < 1) return [];
  const start = new Date(`${form.start_date}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return [];
  const weekly = form.is_recurring && form.recurrence_pattern === 'weekly';
  if (weekly) {
    const wanted = form.weekly_days[0] ?? start.getUTCDay();
    start.setUTCDate(start.getUTCDate() + ((wanted - start.getUTCDay() + 7) % 7));
  }
  return Array.from({ length: Math.min(count, 50) }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i * (weekly ? 7 : 1));
    return d.toISOString().slice(0, 10);
  });
}

type Step = 'name' | 'dates' | 'meeting';

/**
 * Adding a series of lessons, in three steps: Name, Dates (with a live list
 * of the lessons it will make) and Video meeting. "One lesson" at the top
 * switches to the single-lesson panel.
 */
/** Name codes that are the same for every session of a series. */
const SERIES_ZOOM_CODES = new Set(['{series_name}', '{course_name}']);

export function SeriesWizard({
  open,
  onClose,
  form,
  setForm,
  moduleTitle,
  saving,
  onCreate,
  onSwitchToOne,
  lessonTokens,
  zoomTokens,
  insertToken,
  tenantTimezone,
  t,
  direction,
}: {
  open: boolean;
  onClose: () => void;
  form: BulkLessonFormState;
  setForm: (patch: Partial<BulkLessonFormState>) => void;
  moduleTitle: string;
  saving: boolean;
  onCreate: () => void;
  onSwitchToOne: () => void;
  lessonTokens: Token[];
  zoomTokens: Token[];
  insertToken: (current: string, token: string, set: (v: string) => void) => void;
  tenantTimezone: string;
  t: Translate;
  direction: 'ltr' | 'rtl';
}) {
  const isRtl = direction === 'rtl';
  const locale = isRtl ? 'he-IL' : 'en-US';
  const [step, setStep] = useState<Step>('name');
  const [tried, setTried] = useState<Step | null>(null);
  // The Zoom name starts as the lesson name (one meeting per lesson) or the
  // series name (one recurring meeting), until the admin changes it.
  const [zoomEdited, setZoomEdited] = useState(false);
  // Codes show in the field by their Hebrew names ({שם הסדרה}), so a Hebrew
  // name doesn't get its words reordered by English codes; they're saved as
  // the English codes the server fills in ({series_name}).
  const codeNames = zoomTokens.map((tk) => [tk.key, `{${t(tk.labelKey ?? '', tk.label)}}`] as const);
  const shown = (pattern: string) => codeNames.reduce((s, [code, name]) => s.split(code).join(name), pattern);
  const stored = (text: string) => codeNames.reduce((s, [code, name]) => s.split(name).join(code), text);
  const zoomDefault = (recurring: boolean) => (recurring ? '{series_name}' : form.titlePattern);
  // A recurring meeting has one name in Zoom for every session: only codes
  // that are the same for the whole series fit in it.
  const seriesZoomTokens = zoomTokens.filter((tk) => SERIES_ZOOM_CODES.has(tk.key));
  const sessionCodeInZoomName =
    form.zoom_recurring && (form.zoom_topic_pattern.match(/\{[a-z_0-9]+\}/g) ?? []).some((code) => !SERIES_ZOOM_CODES.has(code));
  const count = parseInt(form.end_count, 10);
  const weekly = form.recurrence_pattern === 'weekly';
  const days = useMemo(() => seriesDays(form, count), [form, count]);
  // Dates left out stay in the list (crossed out, with Restore); the lessons
  // are the rest, numbered in order.
  const skipped = new Set(form.skipped_days ?? []);
  const kept = days.filter((d) => !skipped.has(d));
  const lessons = kept.length;
  // A lesson's time: its own when changed in the list, else the series time.
  const timeOf = (iso: string) => form.time_overrides?.[iso] || form.start_time;
  const [editingTime, setEditingTime] = useState<string | null>(null);
  const setTimeFor = (iso: string, time: string) => {
    const next = { ...(form.time_overrides ?? {}) };
    if (!time || time === form.start_time) delete next[iso];
    else next[iso] = time;
    setForm({ time_overrides: next });
  };
  const toggleSkip = (iso: string) =>
    setForm({ skipped_days: skipped.has(iso) ? [...skipped].filter((d) => d !== iso) : [...skipped, iso] });

  const problems: Record<Step, string | null> = {
    name: !form.series_name.trim()
      ? t('lms.builder.series_name_required', 'Series name is required')
      : !form.titlePattern.trim()
        ? t('admin.courses.builder.titlePatternRequired', 'Write how the lessons are named.')
        : null,
    dates: !form.start_date || !form.start_time
      ? t('admin.courses.builder.dateRequired', 'Choose a start date and a time.')
      : !Number.isFinite(count) || count < 1 || count > 50
        ? t('lms.builder.lessons_count_range', 'Please enter a number between 1 and 50')
        : lessons === 0
          ? t('admin.courses.builder.allSkipped', 'Every date is skipped. Restore at least one.')
          : null,
    meeting:
      form.create_meeting && form.meeting_platform === 'zoom' && !form.zoom_topic_pattern.trim()
        ? t('lms.builder.zoom_topic_pattern_required', 'Zoom topic pattern is required when creating Zoom meetings')
        : form.create_meeting && form.meeting_platform === 'zoom' && sessionCodeInZoomName
          ? t('admin.courses.builder.zoomSeriesNoSessionCodes', 'Take the lesson number and date out of the name: a recurring meeting has one name for every session.')
          : form.create_meeting && form.meeting_platform === 'daily' && !form.daily_room_pattern.trim()
          ? t('lms.builder.daily_room_pattern_required', 'Daily.co room pattern is required when creating Daily.co rooms')
          : null,
  };
  const steps: { id: Step; label: string }[] = [
    { id: 'name', label: t('admin.courses.builder.stepName', 'Name') },
    { id: 'dates', label: t('admin.courses.builder.stepDates', 'Dates') },
    { id: 'meeting', label: t('admin.courses.builder.stepMeeting', 'Video meeting') },
  ];
  const index = steps.findIndex((s) => s.id === step);

  const goTo = (target: Step) => {
    const to = steps.findIndex((s) => s.id === target);
    // Going forward checks every step on the way.
    for (let i = index; i < to; i++) {
      if (problems[steps[i].id]) {
        setStep(steps[i].id);
        setTried(steps[i].id);
        return;
      }
    }
    setTried(null);
    if (target === 'meeting' && !zoomEdited && form.titlePattern.trim()) {
      setForm({ zoom_topic_pattern: zoomDefault(form.zoom_recurring) });
    }
    setStep(target);
  };
  const next = () => {
    if (problems[step]) return setTried(step);
    if (index < steps.length - 1) return goTo(steps[index + 1].id);
    if (problems.name) return goTo('name');
    if (problems.dates) return goTo('dates');
    onCreate();
  };
  const close = () => {
    setStep('name');
    setTried(null);
    setZoomEdited(false);
    onClose();
  };

  const weekday = (d: number) => new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });
  const dayLabel = (iso: string) =>
    new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  /** The chosen weekday is the start date's own. */
  const fromStartDate = !!form.start_date && form.weekly_days[0] === new Date(`${form.start_date}T00:00:00Z`).getUTCDay();
  // The same filling the server uses when it creates the lessons.
  const lessonName = (i: number, iso: string) =>
    fillNameCodes(form.titlePattern, { n: i + 1, seriesName: form.series_name, day: iso, time: form.time_overrides?.[iso] || form.start_time });
  const chip = (on: boolean) =>
    `min-h-[40px] min-w-[44px] rounded-full border px-3 text-sm font-semibold transition-colors ${
      on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted'
    }`;
  const problemNote = tried === step && problems[step] ? <p className="text-[13px] font-medium text-red-600 dark:text-red-400">{problems[step]}</p> : null;

  // Video step: where the lessons meet, as three cards.
  const place: 'zoom' | 'daily' | 'none' = !form.create_meeting ? 'none' : form.meeting_platform;
  const pickPlace = (v: 'zoom' | 'daily' | 'none') =>
    setForm({
      create_meeting: v !== 'none',
      meeting_platform: v === 'none' ? form.meeting_platform : v,
      create_zoom: v === 'zoom',
      create_daily: v === 'daily',
    });
  const placeCards: { value: 'zoom' | 'daily' | 'none'; title: string; hint: string; iconClass: string }[] = [
    { value: 'zoom', title: t('lms.lesson.platform_zoom', 'Zoom'), hint: t('admin.zoom.zoomHint', 'A meeting on your Zoom account'), iconClass: 'bg-blue-600 text-white' },
    { value: 'daily', title: t('lms.lesson.platform_daily', 'Daily.co'), hint: t('admin.zoom.dailyHint', 'A video room inside the portal'), iconClass: 'bg-slate-700 text-white' },
    { value: 'none', title: t('admin.zoom.noMeeting', 'No video meeting'), hint: t('admin.zoom.noMeetingHint', 'In person, or recordings only'), iconClass: 'bg-muted text-muted-foreground' },
  ];
  // The Zoom name as it will show, for the first lesson.
  const zoomExample = (() => {
    if (!form.zoom_topic_pattern.trim()) return '';
    if (!form.zoom_recurring) {
      const first = kept[0];
      return fillNameCodes(form.zoom_topic_pattern, { n: 1, seriesName: form.series_name, day: first, time: first ? timeOf(first) : form.start_time });
    }
    return fillNameCodes(form.zoom_topic_pattern, { n: 1, seriesName: form.series_name }).replace(/\s*[-–,|:·]?\s*\{[a-z_0-9]+\}/g, '').trim() || form.series_name;
  })();
  const recordingLabel: Record<string, string> = {
    cloud: t('admin.zoom.sumRecCloud', 'Recorded in the cloud'),
    local: t('admin.zoom.sumRecLocal', "Recorded on the host's computer"),
    none: t('admin.zoom.sumRecNone', 'Not recorded'),
  };
  const changedTimes = kept.filter((d) => form.time_overrides?.[d]).length;
  const summary = [
    t('admin.zoom.sumLessons', '{n} lessons').replace('{n}', String(lessons)),
    weekly
      ? t('admin.zoom.sumWeekly', 'Every {day} at {time}').replace('{day}', weekday(form.weekly_days[0] ?? 0)).replace('{time}', form.start_time)
      : t('admin.zoom.sumDaily', 'Every day at {time}').replace('{time}', form.start_time),
    ...(changedTimes ? [t('admin.zoom.sumChangedTimes', '{n} at a different time').replace('{n}', String(changedTimes))] : []),
    place === 'none'
      ? t('admin.zoom.noMeeting', 'No video meeting')
      : place === 'daily'
        ? t('admin.zoom.sumDaily1', 'A Daily.co room for each lesson')
        : form.zoom_recurring
          ? t('admin.zoom.sumOneLink', 'Recurring Zoom meeting, one link')
          : t('admin.zoom.sumLinkEach', 'A Zoom meeting for each lesson'),
    ...(place === 'zoom' ? [recordingLabel[form.zoom_auto_recording || 'none']] : []),
    ...(place === 'zoom' && form.zoom_waiting_room ? [t('admin.zoom.waitingRoom', 'Waiting room')] : []),
    form.is_published ? t('admin.zoom.sumPublished', 'Published') : t('lms.builder.draft', 'Draft'),
  ];

  return (
    <SidePanel
      open={open}
      onClose={close}
      busy={saving}
      wide
      title={t('admin.courses.builder.addLessons', 'Add lessons')}
      description={t('admin.courses.builder.toModule', 'To the module "{title}".').replace('{title}', moduleTitle)}
      top={
        <Segmented
          label={t('admin.courses.builder.howMany', 'How many lessons')}
          value="series"
          onChange={(v) => v === 'one' && onSwitchToOne()}
          options={[
            { value: 'one', label: t('admin.courses.builder.oneLessonOption', 'One lesson') },
            { value: 'series', label: t('admin.courses.builder.seriesOption', 'A series of lessons') },
          ]}
        />
      }
      footer={
        <>
          <button type="button" onClick={next} disabled={saving} className={panelPrimary}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {index < steps.length - 1
              ? t('admin.notifications.wizard.continueTo', 'Continue to {step}').replace('{step}', steps[index + 1].label)
              : saving
                ? t('lms.lesson.creating', 'Creating...')
                : t('admin.courses.builder.createNLessons', 'Create {n} lessons').replace('{n}', String(lessons))}
          </button>
          <button type="button" onClick={() => (index === 0 ? close() : setStep(steps[index - 1].id))} disabled={saving} className={panelSecondary}>
            {index === 0 ? t('common.cancel', 'Cancel') : t('admin.notifications.wizard.back', 'Back')}
          </button>
        </>
      }
    >
          <div className="space-y-4" dir={direction}>
            <nav aria-label={t('admin.courses.builder.steps', 'Steps')} className="flex flex-wrap gap-1.5">
              {steps.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goTo(s.id)}
                  aria-current={s.id === step ? 'step' : undefined}
                  className={`inline-flex min-h-[36px] items-center rounded-full border px-3 text-[13px] font-semibold ${
                    s.id === step ? 'border-primary bg-primary text-primary-foreground' : i < index ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-card'
                  }`}
                >
                  {i < index ? '✓ ' : `${i + 1} `}
                  {s.label}
                </button>
              ))}
            </nav>

            {step === 'name' && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="series-name">{t('lms.lesson.series_name_label', 'Series Name')} *</Label>
                  <Input
                    id="series-name"
                    value={form.series_name}
                    onChange={(e) => setForm({ series_name: e.target.value })}
                    placeholder={t('lms.lesson.series_name_placeholder', 'e.g., Introduction to Parenting')}
                    aria-invalid={tried === 'name' && !form.series_name.trim()}
                  />
                  <p className="text-xs text-muted-foreground">{t('lms.lesson.series_name_help', 'A name for the whole series')}</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="series-pattern">{t('lms.lesson.title_pattern_label', 'Lesson Title Pattern')} *</Label>
                  <Input id="series-pattern" dir="auto" value={shown(form.titlePattern)} onChange={(e) => setForm({ titlePattern: stored(e.target.value) })} />
                  {form.titlePattern.trim() && (
                    <p className="text-xs text-muted-foreground" dir="auto">
                      {t('admin.courses.builder.patternExample', 'First lesson: {name}').replace('{name}', lessonName(0, days[0] ?? form.start_date ?? ''))}
                    </p>
                  )}
                  <TokenInserter
                    tokens={lessonTokens}
                    onInsertToken={(token) => insertToken(form.titlePattern, token, (v) => setForm({ titlePattern: v }))}
                    direction={direction}
                    isRtl={isRtl}
                    t={t}
                  />
                </div>
                {problemNote}
              </div>
            )}

            {step === 'dates' && (
              <div className="space-y-3">
                <section className="space-y-3 rounded-xl border border-border p-3.5" aria-labelledby="series-when">
                  <h3 id="series-when" className="text-xs font-bold tracking-wide text-muted-foreground">
                    {t('admin.courses.builder.groupStart', 'When it starts')}
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[1fr_1fr_1.3fr]">
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="series-start">{t('admin.courses.builder.startFrom', 'Starting from')} *</Label>
                      <Input
                        id="series-start"
                        type="date"
                        value={form.start_date}
                        aria-invalid={tried === 'dates' && !form.start_date}
                        onChange={(e) => {
                          const v = e.target.value;
                          // The start date's weekday becomes the chosen day; the chips still let you pick another.
                          setForm(v ? { start_date: v, weekly_days: [new Date(`${v}T00:00:00Z`).getUTCDay()] } : { start_date: v });
                        }}
                      />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="series-time">{t('admin.courses.builder.atTime', 'At')} *</Label>
                      <Input
                        id="series-time"
                        type="time"
                        value={form.start_time}
                        aria-invalid={tried === 'dates' && !form.start_time}
                        onChange={(e) => setForm({ start_time: e.target.value })}
                      />
                    </div>
                    <div className="col-span-2 min-w-0 space-y-1.5 sm:col-span-1">
                      <Label>{t('lms.lesson.timezone_label', 'Timezone')}</Label>
                      <TimezonePicker value={form.timezone} onChange={(v) => setForm({ timezone: v })} tenantTimezone={tenantTimezone} locale={locale} t={t} />
                    </div>
                  </div>
                </section>

                <div className="flex flex-col gap-3 md:flex-row md:items-start">
                  <div className="min-w-0 flex-1 space-y-3">
                    <section className="space-y-3 rounded-xl border border-border p-3.5" aria-labelledby="series-repeat">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 id="series-repeat" className="text-xs font-bold tracking-wide text-muted-foreground">
                          {t('admin.courses.builder.groupRepeat', 'Repeats')}
                        </h3>
                        <div className={joinedBar} role="group" aria-label={t('admin.courses.builder.howOften', 'How often')}>
                          <button type="button" aria-pressed={weekly} className={`${joinedSegment(weekly)} min-h-10`} onClick={() => setForm({ recurrence_pattern: 'weekly', is_recurring: true })}>
                            {t('admin.courses.builder.everyWeek', 'Every week')}
                          </button>
                          <button type="button" aria-pressed={!weekly} className={`${joinedSegment(!weekly)} min-h-10`} onClick={() => setForm({ recurrence_pattern: 'daily', is_recurring: true })}>
                            {t('admin.courses.builder.everyDay', 'Every day')}
                          </button>
                        </div>
                      </div>
                      {weekly && (
                        <div className="space-y-1.5">
                          <div className="grid grid-cols-7 overflow-hidden rounded-full border border-border bg-card [&>*+*]:border-s [&>*+*]:border-border" role="group" aria-label={t('lms.lesson.day_of_week_label', 'Day of Week')}>
                            {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                              <button key={d} type="button" aria-pressed={form.weekly_days[0] === d} className={`${joinedSegment(form.weekly_days[0] === d)} min-h-10 min-w-0 !px-1`} onClick={() => setForm({ weekly_days: [d] })}>
                                {weekday(d)}
                              </button>
                            ))}
                          </div>
                          {fromStartDate && (
                            <p className="flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              <Check className="h-3.5 w-3.5" aria-hidden />
                              {t('admin.courses.builder.dayFromDate', 'Picked from the start date')}
                            </p>
                          )}
                        </div>
                      )}
                    </section>

                    <section className="space-y-3 rounded-xl border border-border p-3.5">
                      <div className="space-y-1.5">
                        <Label>{t('admin.courses.builder.lengthEach', 'Length of each lesson')}</Label>
                        <DurationPicker value={form.duration_minutes} onChange={(v) => setForm({ duration_minutes: v })} t={t} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="series-count">{t('admin.courses.builder.howManyLessons', 'How many lessons')} *</Label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className={chip(false)}
                            aria-label={t('admin.courses.builder.fewer', 'Fewer')}
                            onClick={() => setForm({ end_count: String(Math.max(1, (count || 1) - 1)) })}
                          >
                            <Minus className="mx-auto h-4 w-4" aria-hidden />
                          </button>
                          <Input
                            id="series-count"
                            type="number"
                            min={1}
                            max={50}
                            value={form.end_count}
                            onChange={(e) => setForm({ end_count: e.target.value })}
                            className="w-20 text-center font-bold"
                          />
                          <button
                            type="button"
                            className={chip(false)}
                            aria-label={t('admin.courses.builder.more', 'More')}
                            onClick={() => setForm({ end_count: String(Math.min(50, (count || 0) + 1)) })}
                          >
                            <Plus className="mx-auto h-4 w-4" aria-hidden />
                          </button>
                        </div>
                      </div>
                    </section>
                    {problemNote}
                  </div>

                  <aside className="rounded-xl border border-border p-3 md:sticky md:top-0 md:w-60 md:shrink-0" aria-live="polite">
                    <div className="text-sm font-bold text-primary">{t('admin.courses.builder.willCreateLessons', 'These lessons will be created')}</div>
                    {days.length === 0 ? (
                      <p className="mt-1 text-sm text-muted-foreground">{t('admin.courses.builder.pickDates', 'Choose a start date to see them.')}</p>
                    ) : (
                      <>
                        <p className="mb-2 mt-0.5 text-xs text-muted-foreground">
                          {t('admin.courses.builder.seriesRange', '{n} lessons · {from} to {to}')
                            .replace('{n}', String(lessons))
                            .replace('{from}', shortDay(kept[0] ?? days[0]))
                            .replace('{to}', shortDay(kept[kept.length - 1] ?? days[days.length - 1]))}
                          {skipped.size > 0 && days.some((d) => skipped.has(d)) && (
                            <> · {t('admin.courses.builder.skippedCount', '{n} skipped').replace('{n}', String(days.filter((d) => skipped.has(d)).length))}</>
                          )}
                        </p>
                        <ol className="max-h-96 overflow-y-auto">
                          {days.map((iso, i) => {
                            const off = skipped.has(iso);
                            const n = kept.indexOf(iso);
                            return (
                              <li key={iso} className="relative grid grid-cols-[22px_1fr_auto] items-start gap-2 py-1.5">
                                {i < days.length - 1 && <span className="absolute start-[10.5px] top-8 -bottom-1 w-px bg-border" aria-hidden />}
                                <span
                                  className={`grid h-[22px] w-[22px] place-items-center rounded-full text-[11px] font-bold ${off ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary'}`}
                                  aria-hidden
                                >
                                  {off ? '–' : n + 1}
                                </span>
                                <div className="min-w-0">
                                  {off ? (
                                    <div className="text-[13px] font-semibold text-muted-foreground line-through">{dayLabel(iso)}</div>
                                  ) : (
                                    <div className="break-words text-[13px] font-semibold leading-snug">{lessonName(n, iso) || `#${n + 1}`}</div>
                                  )}
                                  {off ? (
                                    <div className="text-xs text-muted-foreground">{t('admin.courses.builder.skippedDay', 'No lesson this day')}</div>
                                  ) : editingTime === iso ? (
                                    <div className="mt-1 flex items-center gap-1.5">
                                      <input
                                        type="time"
                                        autoFocus
                                        value={timeOf(iso)}
                                        onChange={(e) => setTimeFor(iso, e.target.value)}
                                        onBlur={() => setEditingTime(null)}
                                        aria-label={t('admin.courses.builder.lessonTime', 'Time of this lesson')}
                                        className="h-8 rounded-md border border-border bg-background px-1.5 text-xs tabular-nums"
                                      />
                                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setEditingTime(null)} className="min-h-[32px] rounded-md px-2 text-xs font-semibold text-primary hover:bg-primary/10">
                                        {t('common.done', 'Done')}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-muted-foreground">
                                      <span>{dayLabel(iso)} ·</span>
                                      <button
                                        type="button"
                                        onClick={() => setEditingTime(iso)}
                                        className={`rounded px-1 underline decoration-dotted underline-offset-2 hover:bg-muted ${form.time_overrides?.[iso] ? 'font-bold text-primary' : ''}`}
                                        title={t('admin.courses.builder.changeTime', 'Change the time of this lesson')}
                                      >
                                        {timeOf(iso)}
                                      </button>
                                      {form.time_overrides?.[iso] && (
                                        <button type="button" onClick={() => setTimeFor(iso, '')} className="rounded px-1 text-primary hover:bg-primary/10">
                                          {t('admin.courses.builder.resetTime', 'Back to {time}').replace('{time}', form.start_time)}
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => toggleSkip(iso)}
                                  className={`min-h-[32px] rounded-md px-2 text-xs font-semibold ${off ? 'text-primary hover:bg-primary/10' : 'text-muted-foreground hover:bg-muted hover:text-red-600'}`}
                                  aria-label={off ? t('admin.courses.builder.restoreDay', 'Restore') : t('admin.courses.builder.skipDay', 'Skip')}
                                  title={off ? t('admin.courses.builder.restoreDay', 'Restore') : t('admin.courses.builder.skipDay', 'Skip')}
                                >
                                  {off ? t('admin.courses.builder.restoreDay', 'Restore') : <X className="h-4 w-4" aria-hidden />}
                                </button>
                              </li>
                            );
                          })}
                        </ol>
                      </>
                    )}
                  </aside>
                </div>
              </div>
            )}

            {step === 'meeting' && (
              <div className="space-y-6">
                <section className="space-y-2.5">
                  <h3 className="text-[15px] font-bold">{t('admin.zoom.where', 'Where do you meet?')}</h3>
                  <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('admin.zoom.where', 'Where do you meet?')}>
                    {placeCards.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        role="radio"
                        aria-checked={place === c.value}
                        onClick={() => pickPlace(c.value)}
                        className={`flex min-h-[96px] flex-col items-start gap-1.5 rounded-xl border p-3 text-start ${
                          place === c.value ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-card hover:bg-muted'
                        }`}
                      >
                        <span className={`grid h-9 w-9 place-items-center rounded-lg ${c.iconClass}`} aria-hidden>
                          {c.value === 'none' ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                        </span>
                        <span className="text-sm font-bold">{c.title}</span>
                        <span className="text-xs text-muted-foreground">{c.hint}</span>
                      </button>
                    ))}
                  </div>
                </section>

                {place === 'daily' && (
                  <div className="space-y-1.5">
                    <Label htmlFor="daily-pattern">{t('lms.lesson.daily_room_pattern_label', 'Room Name Pattern')} *</Label>
                    <Input id="daily-pattern" value={form.daily_room_pattern} onChange={(e) => setForm({ daily_room_pattern: e.target.value })} />
                    <TokenInserter
                      tokens={lessonTokens}
                      onInsertToken={(token) => insertToken(form.daily_room_pattern, token, (v) => setForm({ daily_room_pattern: v }))}
                      direction={direction}
                      isRtl={isRtl}
                      t={t}
                    />
                    <p className="text-xs text-muted-foreground">
                      {t('lms.lesson.daily_room_name_help', 'This will be used to identify the room (only Latin characters, numbers, and hyphens)')}
                    </p>
                  </div>
                )}

                {place === 'zoom' && (
                  <>
                    <section className="space-y-2.5">
                      <h3 className="text-[15px] font-bold">{t('admin.zoom.linkTitle', 'Link for clients')}</h3>
                      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('admin.zoom.linkTitle', 'Link for clients')}>
                        {([true, false] as const).map((one) => (
                          <button
                            key={String(one)}
                            type="button"
                            role="radio"
                            aria-checked={form.zoom_recurring === one}
                            onClick={() => setForm({ zoom_recurring: one, ...(zoomEdited ? {} : { zoom_topic_pattern: zoomDefault(one) }) })}
                            className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-start ${
                              form.zoom_recurring === one ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-card hover:bg-muted'
                            }`}
                          >
                            <span className="flex h-11 w-full items-center gap-1.5 rounded-lg border border-border bg-background px-2.5" aria-hidden>
                              {one ? (
                                <>
                                  <span className="rounded bg-primary px-1.5 py-0.5 text-[11px] font-bold text-primary-foreground">{t('admin.zoom.link', 'Link')}</span>
                                  <span className="h-0.5 flex-1 bg-primary/40" />
                                  {[0, 1, 2, 3].map((k) => <span key={k} className="h-3 w-3 rounded-full bg-primary" />)}
                                </>
                              ) : (
                                [1, 2, 3, 4].map((k) => (
                                  <span key={k} className="flex-1 rounded bg-primary/10 py-0.5 text-center text-[11px] font-bold text-primary">
                                    {t('admin.zoom.link', 'Link')} {k}
                                  </span>
                                ))
                              )}
                            </span>
                            <span className="text-sm font-bold">
                              {one ? t('admin.zoom.oneLink', 'One link for the whole series') : t('admin.zoom.linkEach', 'A separate link for each lesson')}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {one
                                ? t('admin.zoom.oneLinkHint', 'The same link every time. Each recording reaches its own lesson.')
                                : t('admin.zoom.linkEachHint', 'Each lesson gets its own meeting, with its full name.')}
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>

                    <section className="space-y-1.5">
                      <h3 className="text-[15px] font-bold">
                        <label htmlFor="zoom-pattern">{t('admin.courses.builder.zoomSeriesName', 'Zoom meeting name')} *</label>
                      </h3>
                      {form.zoom_recurring && (
                        <p className="text-xs text-muted-foreground">
                          {t('admin.courses.builder.zoomSeriesNameHelp', 'A recurring meeting has one name in Zoom for all its sessions, so the lesson number and date aren’t part of it.')}
                        </p>
                      )}
                      <Input id="zoom-pattern" dir="auto" value={shown(form.zoom_topic_pattern)} onChange={(e) => { setZoomEdited(true); setForm({ zoom_topic_pattern: stored(e.target.value) }); }} />
                      <TokenInserter
                        tokens={form.zoom_recurring ? seriesZoomTokens : zoomTokens}
                        onInsertToken={(token) => insertToken(form.zoom_topic_pattern, token, (v) => { setZoomEdited(true); setForm({ zoom_topic_pattern: v }); })}
                        direction={direction}
                        isRtl={isRtl}
                        t={t}
                      />
                      {zoomExample && (
                        <p className="rounded-lg bg-primary/5 px-3 py-2 text-[13px]" dir="auto">
                          {t('admin.zoom.nameExample', 'In Zoom: {name}').replace('{name}', zoomExample)}
                        </p>
                      )}
                      <Label htmlFor="zoom-agenda-series" className="block pt-2">
                        {t('admin.zoom.agenda', 'Description in the invitation')} <span className="font-normal text-muted-foreground">{t('admin.zoom.optional', '(optional)')}</span>
                      </Label>
                      <Textarea id="zoom-agenda-series" rows={2} value={form.zoom_agenda} onChange={(e) => setForm({ zoom_agenda: e.target.value })} />
                    </section>

                    <ZoomMeetingSettings settings={form as unknown as ZoomSettings} onChange={(patch) => setForm(patch as Partial<BulkLessonFormState>)} t={t} />
                  </>
                )}

                <div className="overflow-hidden rounded-xl border border-border">
                  <OnOffRow
                    title={t('admin.zoom.publishNow', 'Publish to clients now')}
                    hint={t('admin.zoom.publishHint', 'Off: the lessons are saved as drafts that only admins see')}
                    checked={form.is_published}
                    onChange={(v) => setForm({ is_published: v })}
                    t={t}
                  />
                </div>

                <section className="space-y-2 rounded-xl bg-primary/5 p-3.5">
                  <h3 className="text-sm font-bold text-primary">{t('admin.zoom.summary', 'What will be created')}</h3>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.map((chip) => (
                      <span key={chip} className="rounded-full bg-card px-2.5 py-1 text-[13px]">{chip}</span>
                    ))}
                  </div>
                </section>
                {problemNote}
              </div>
            )}
          </div>
    </SidePanel>
  );
}
