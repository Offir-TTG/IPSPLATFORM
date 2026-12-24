'use client';

import { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import type { ZoomSettings } from '@/components/admin/lms/ZoomSettingsPanel';
import { Segmented } from './pickers';
import type { Translate } from './types';

/**
 * The Zoom settings of a lesson or series, all in view (nothing folded,
 * no dropdowns): recording as three cards, who gets in and how as on/off
 * rows that say "On" or "Off" in words, camera and sound as button groups.
 * Same fields as ZoomSettingsPanel, so the API is unchanged.
 */
export function ZoomMeetingSettings({
  settings,
  onChange,
  t,
}: {
  settings: ZoomSettings;
  onChange: (patch: Partial<ZoomSettings>) => void;
  t: Translate;
}) {
  const [showPasscode, setShowPasscode] = useState(!!settings.zoom_passcode);
  const recording = settings.zoom_auto_recording || 'none';

  const recordingCards: { value: ZoomSettings['zoom_auto_recording']; title: string; hint: string; recommended?: boolean }[] = [
    { value: 'cloud', title: t('admin.zoom.recCloud', 'In the cloud'), hint: t('admin.zoom.recCloudHint', 'The recording reaches the lesson in the portal by itself'), recommended: true },
    { value: 'local', title: t('admin.zoom.recLocal', "On the host's computer"), hint: t('admin.zoom.recLocalHint', 'The file has to be uploaded afterwards') },
    { value: 'none', title: t('admin.zoom.recNone', 'No recording'), hint: t('admin.zoom.recNoneHint', 'These lessons are not recorded') },
  ];

  return (
    <div className="space-y-6">
      <section className="space-y-2.5">
        <h3 className="text-[15px] font-bold">{t('admin.zoom.recording', 'Recording')}</h3>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t('admin.zoom.recording', 'Recording')}>
          {recordingCards.map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={recording === c.value}
              onClick={() => onChange({ zoom_auto_recording: c.value })}
              className={`flex min-h-[72px] flex-col items-start gap-1 rounded-xl border p-3 text-start ${
                recording === c.value ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border bg-card hover:bg-muted'
              }`}
            >
              <span className="flex items-center gap-1.5 text-sm font-bold">
                {c.title}
                {c.recommended && (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800 dark:bg-green-950/50 dark:text-green-300">
                    {t('admin.zoom.recommended', 'Recommended')}
                  </span>
                )}
              </span>
              <span className="text-xs text-muted-foreground">{c.hint}</span>
            </button>
          ))}
        </div>
        {recording !== 'none' && (
          <div className="space-y-1 rounded-xl border border-border p-3">
            <CheckRow
              checked={settings.zoom_record_speaker_view}
              onChange={(v) => onChange({ zoom_record_speaker_view: v })}
              label={t('admin.zoom.recSpeaker', 'Record the speaker together with the shared screen')}
            />
            <CheckRow
              checked={settings.zoom_recording_disclaimer}
              onChange={(v) => onChange({ zoom_recording_disclaimer: v })}
              label={t('admin.zoom.recNotice', 'Tell participants the meeting is recorded')}
            />
          </div>
        )}
      </section>

      <section className="space-y-2.5">
        <h3 className="text-[15px] font-bold">{t('admin.zoom.entry', 'Joining the meeting')}</h3>
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          <OnOffRow
            title={t('admin.zoom.waitingRoom', 'Waiting room')}
            hint={t('admin.zoom.waitingRoomHint', 'The host lets each participant in')}
            checked={settings.zoom_waiting_room}
            onChange={(v) => onChange({ zoom_waiting_room: v })}
            t={t}
          />
          <OnOffRow
            title={t('admin.zoom.beforeHost', 'Join before the host')}
            hint={t('admin.zoom.beforeHostHint', 'Participants can come in before the host arrives')}
            checked={settings.zoom_join_before_host}
            onChange={(v) => onChange({ zoom_join_before_host: v })}
            t={t}
          />
          <OnOffRow
            title={t('admin.zoom.mute', 'Muted on entry')}
            hint={t('admin.zoom.muteHint', "Participants' microphones are off when they come in")}
            checked={settings.zoom_mute_upon_entry}
            onChange={(v) => onChange({ zoom_mute_upon_entry: v })}
            t={t}
          />
          <OnOffRow
            title={t('admin.zoom.signedIn', 'Zoom account only')}
            hint={t('admin.zoom.signedInHint', 'Only participants signed in to Zoom can join')}
            checked={settings.zoom_require_authentication}
            onChange={(v) => onChange({ zoom_require_authentication: v })}
            t={t}
          />
          <div className="space-y-2 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{t('admin.zoom.passcode', 'Meeting passcode')}</div>
                <div className="text-xs text-muted-foreground">
                  {showPasscode
                    ? t('admin.zoom.passcodeHint', '6 to 10 characters. Participants type it to join.')
                    : t('admin.zoom.noPasscode', 'No passcode. The link is enough to join.')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (showPasscode) onChange({ zoom_passcode: '' });
                  setShowPasscode(!showPasscode);
                }}
                className="min-h-[40px] shrink-0 rounded-lg border border-border bg-card px-3 text-sm font-semibold text-primary hover:bg-muted"
              >
                {showPasscode ? t('admin.zoom.removePasscode', 'Remove passcode') : t('admin.zoom.addPasscode', 'Add a passcode')}
              </button>
            </div>
            {showPasscode && (
              <Input
                value={settings.zoom_passcode}
                onChange={(e) => onChange({ zoom_passcode: e.target.value })}
                maxLength={10}
                dir="ltr"
                aria-label={t('admin.zoom.passcode', 'Meeting passcode')}
                placeholder="••••••"
              />
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-[15px] font-bold">{t('admin.zoom.cameraSound', 'Camera and sound on entry')}</h3>
        <ChoiceRow label={t('admin.zoom.hostCamera', "The host's camera")}>
          <Segmented
            label={t('admin.zoom.hostCamera', "The host's camera")}
            value={settings.zoom_host_video ? 'on' : 'off'}
            onChange={(v) => onChange({ zoom_host_video: v === 'on' })}
            options={[
              { value: 'on', label: t('admin.zoom.cameraOn', 'On') },
              { value: 'off', label: t('admin.zoom.cameraOff', 'Off') },
            ]}
          />
        </ChoiceRow>
        <ChoiceRow label={t('admin.zoom.participantCameras', "Participants' cameras")}>
          <Segmented
            label={t('admin.zoom.participantCameras', "Participants' cameras")}
            value={settings.zoom_participant_video ? 'on' : 'off'}
            onChange={(v) => onChange({ zoom_participant_video: v === 'on' })}
            options={[
              { value: 'on', label: t('admin.zoom.camerasOn', 'On') },
              { value: 'off', label: t('admin.zoom.camerasOff', 'Off') },
            ]}
          />
        </ChoiceRow>
        <ChoiceRow label={t('admin.zoom.audio', 'How people join the sound')}>
          <Segmented
            label={t('admin.zoom.audio', 'How people join the sound')}
            value={settings.zoom_audio || 'both'}
            onChange={(v) => onChange({ zoom_audio: v })}
            options={[
              { value: 'both', label: t('lms.zoom.audio_both', 'Phone and Computer') },
              { value: 'voip', label: t('lms.zoom.audio_voip', 'Computer Only') },
              { value: 'telephony', label: t('lms.zoom.audio_telephony', 'Phone Only') },
            ]}
          />
        </ChoiceRow>
      </section>
    </div>
  );
}

/** An on/off row whose state is also written in words ("On" / "Off"). */
export function OnOffRow({
  title,
  hint,
  checked,
  onChange,
  t,
}: {
  title: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  t: Translate;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold">{title}</div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </div>
      <span className={`text-[13px] font-bold ${checked ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground'}`} aria-hidden>
        {checked ? t('admin.zoom.on', 'On') : t('admin.zoom.off', 'Off')}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
    </div>
  );
}

function CheckRow({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm">
      <input type="checkbox" className="h-4 w-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function ChoiceRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="text-sm font-semibold">{label}</span>
      {children}
    </div>
  );
}
