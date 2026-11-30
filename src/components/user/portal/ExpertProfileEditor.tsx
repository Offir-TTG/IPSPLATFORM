'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ExpertDraft, ExpertSpace } from '@/lib/experts/school';
import { Avatar } from './ExpertAvatar';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { htmlToText, sanitizeMessageHtml } from '@/lib/messaging/html';

const escapeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Older bios are plain text: each line becomes a paragraph, as on the site. */
function toRich(value: string | null | undefined): string {
  const text = value ?? '';
  if (!text.trim()) return '';
  if (/<\/?[a-z][^>]*>/i.test(text)) return text;
  return text
    .trim()
    .split(/\r?\n/)
    .map((l) => (l.trim() ? `<p>${escapeHtml(l)}</p>` : '<p></p>'))
    .join('');
}
const richBody =
  '[&_p]:m-0 [&_p]:mb-2 [&_p:empty]:h-[1em] [&_ul]:list-disc [&_ul]:ps-5 [&_ol]:list-decimal [&_ol]:ps-5 [&_h2]:font-rubik [&_h2]:font-bold [&_h2]:text-lg [&_h2]:mb-1.5';

const COLOR = '#6d4aa3';
const panel = 'bg-white rounded-[22px] p-4 lg:p-[22px] shadow-[0_1px_0_#e9e3f1] flex flex-col gap-3.5';
const h2 = 'm-0 text-[#221a2e] font-rubik font-semibold text-[17px]';
const input =
  'min-h-11 w-full rounded-xl border border-[#e3dcef] bg-[#f9f7fc] px-3 text-[15px] text-[#221a2e] focus:outline-none focus:border-[#5b3a8e] focus:bg-white';
const label = 'flex flex-col gap-1.5 text-[13.5px] font-medium';
const softBtn = 'shrink-0 border border-[#e3dcef] bg-white font-semibold text-sm px-3.5 py-[9px] rounded-[10px] hover:bg-[#faf8fd]';
const hint = 'text-[12.5px] text-[#73698a] font-normal';

const AGES: { value: string; label: string }[] = [
  { value: 'babies', label: 'תינוקות (0–3)' },
  { value: 'kids', label: 'ילדים (4–12)' },
  { value: 'teens', label: 'מתבגרים (13–18)' },
  { value: 'young_adults', label: 'צעירים (18–25)' },
  { value: 'adults', label: 'מבוגרים' },
  { value: 'families', label: 'משפחות' },
  { value: 'couples', label: 'זוגות' },
];

function Chips({ options, value, onChange }: { options: { value: string; label: string }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            className={`rounded-full px-3.5 py-[7px] text-sm border ${on ? 'bg-[#efe7fa] border-[#5b3a8e] text-[#5b3a8e] font-semibold' : 'bg-white border-[#e3dcef] text-[#221a2e]'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The expert's profile, as visitors will see it, in plain sections. What
 * they send waits for the school's approval; the site doesn't change until
 * then. Publishing, order and the web address stay with the school.
 */
export function ExpertProfileEditor({ space, base }: { space: ExpertSpace; base: ExpertDraft }) {
  const router = useRouter();
  const [d, setD] = useState<ExpertDraft>(base);
  const [lang, setLang] = useState<'he' | 'en'>('he');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState<'send' | 'photo' | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = useMemo(() => JSON.stringify(d) !== JSON.stringify(base), [d, base]);
  // A new profile may be sent as it is, to ask for publishing.
  const canSend = dirty || (!space.isPublished && space.state.kind !== 'pending');
  const setT = (l: 'he' | 'en', k: keyof ExpertDraft['he'], v: string) => setD((cur) => ({ ...cur, [l]: { ...cur[l], [k]: v } }));
  const catOptions = space.taxonomies.categories.map((c) => ({ value: c.id, label: c.he }));
  const specOptions = space.taxonomies.specialties.map((s) => ({ value: s.id, label: s.he }));

  if (!space.canEdit) {
    return (
      <section className={panel}>
        <h2 className={h2}>הפרופיל שלי במאגר</h2>
        <p className="m-0 text-[#73698a]">העריכה בפורטל עוד לא נפתחה עבורכם. כדי לעדכן משהו בפרופיל, כתבו לנו ונעדכן.</p>
      </section>
    );
  }

  const uploadPhoto = async (file: File) => {
    setBusy('photo');
    setMessage(null);
    const form = new FormData();
    form.set('file', file);
    const res = await fetch('/api/user/expert/photo', { method: 'POST', body: form }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { url?: string; error?: string } | null;
    setBusy(null);
    if (res?.ok && json?.url) setD((cur) => ({ ...cur, photo_url: json.url! }));
    else setMessage({ ok: false, text: json?.error || 'ההעלאה לא הצליחה. נסו שוב.' });
  };

  const send = async () => {
    setBusy('send');
    setErrors({});
    setMessage(null);
    const res = await fetch('/api/user/expert', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'submit', draft: d }),
    }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; errors?: Record<string, string> } | null;
    setBusy(null);
    if (res?.ok && json?.ok) {
      setPreview(false);
      setMessage({ ok: true, text: 'נשלח לאישור. נעדכן אתכם במייל כשהשינויים יעלו לאתר.' });
      router.refresh();
      return;
    }
    if (json?.errors) {
      setErrors(json.errors);
      if (json.errors['he.name']) setLang('he');
    }
    setMessage({ ok: false, text: json?.error || (json?.errors ? 'יש לתקן את השדות המסומנים.' : 'השליחה לא הצליחה. נסו שוב בעוד רגע.') });
  };

  const bar = (
    <div className="sticky bottom-[76px] lg:bottom-4 z-10 rounded-2xl bg-[#221a2e] text-white px-4 py-2.5 flex items-center gap-3 flex-wrap shadow-[0_12px_30px_-14px_rgba(30,10,60,.6)]">
      <span className="flex-1 min-w-[150px] text-sm">
        {busy === 'send' ? 'שולחים…' : dirty ? 'יש שינויים שלא נשלחו' : 'הפרופיל מוכן? שלחו אותו לאישור ולפרסום.'}
      </span>
      {dirty && (
        <button type="button" onClick={() => setD(base)} className="border-0 bg-transparent text-[#d9cfe9] font-semibold text-sm">
          ביטול
        </button>
      )}
      <button
        type="button"
        disabled={busy !== null}
        onClick={send}
        className="border-0 bg-white font-semibold text-[15px] px-5 py-2.5 rounded-xl disabled:opacity-60"
        style={{ color: COLOR }}
      >
        {space.isPublished ? 'שליחה לאישור' : 'שליחה לאישור ופרסום'}
      </button>
    </div>
  );

  if (preview) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex justify-between items-center gap-3 flex-wrap">
          <div>
            <span className="font-semibold text-xs bg-[#fbefd6] text-[#7a4f00] px-2.5 py-1 rounded-full">תצוגה מקדימה · עוד לא באתר</span>
            <h2 className={`${h2} !text-[22px] mt-2`}>כך יראו אתכם באתר</h2>
          </div>
          <button type="button" onClick={() => setPreview(false)} className={softBtn}>חזרה לעריכה</button>
        </div>
        <span className="text-sm text-[#73698a]">בכרטיס במאגר</span>
        <section className="bg-white rounded-[22px] border border-[#e9e3f1] overflow-hidden w-full max-w-[340px]">
          <div className="aspect-[4/3] w-full grid place-items-center" style={{ background: 'linear-gradient(140deg,#ede4f5,#d9c9f0)' }}>
            {d.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.photo_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-[#5b3a8e] text-sm font-semibold">כאן תופיע התמונה שלכם</span>
            )}
          </div>
          <div className="p-4 min-w-0">
            <b className="font-rubik text-[17px]">{d.he.name}</b>
            <div className="text-[#73698a] text-sm">{[d.he.title, d.city].filter(Boolean).join(' · ')}</div>
            {d.he.bio && <p className="m-0 mt-1.5 text-sm line-clamp-3">{htmlToText(toRich(d.he.bio))}</p>}
            <div className="flex flex-wrap gap-1.5 mt-2">
              {catOptions.filter((c) => d.category_ids.includes(c.value)).map((c) => (
                <span key={c.value} className="text-[13px] rounded-full px-3 py-1 bg-[#ede4f5] text-[#4a3262]">{c.label}</span>
              ))}
            </div>
          </div>
        </section>
        <span className="text-sm text-[#73698a]">בעמוד הפרופיל</span>
        <section className="bg-white rounded-[22px] border border-[#e9e3f1] overflow-hidden">
          <div className="p-5 lg:p-6 flex gap-5 items-center flex-wrap" style={{ background: 'linear-gradient(180deg,#ede4f5,#fdfbff)' }}>
            <Avatar name={d.he.name || ''} url={d.photo_url} size={96} />
            <div className="min-w-0">
              <b className="font-rubik text-[24px]">{d.he.name}</b>
              <div className="text-[#4a3262]">{d.he.title}</div>
              <div className="text-[#73698a] text-sm">{[d.city, d.country].filter(Boolean).join(', ')}</div>
            </div>
          </div>
          <div className="p-5 lg:p-6 flex flex-col gap-3">
            {d.he.bio && (
              <div>
                <b>קצת עליי</b>
                <div className={`mt-1 leading-[1.7] ${richBody}`} dangerouslySetInnerHTML={{ __html: sanitizeMessageHtml(toRich(d.he.bio)) }} />
              </div>
            )}
            {d.specialty_ids.length > 0 && (
              <div>
                <b>התמחויות</b>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {specOptions.filter((s) => d.specialty_ids.includes(s.value)).map((s) => (
                    <span key={s.value} className="text-[13px] rounded-full px-3 py-1 bg-[#ede4f5] text-[#4a3262]">{s.label}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
        {message && <p role="status" className={`m-0 text-sm font-medium ${message.ok ? 'text-[#1f6b3f]' : 'text-[#b3392f]'}`}>{message.text}</p>}
        {canSend && bar}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-between items-end gap-3 flex-wrap">
        <p className="m-0 text-[#73698a] text-[14.5px]">כך מופיעים במאגר המדריכות של בית הספר. שינויים עוברים לאישור לפני שהם עולים לאתר.</p>
        <button type="button" onClick={() => setPreview(true)} className={softBtn}>תצוגה מקדימה</button>
      </div>

      <section className={panel}>
        <h2 className={h2}>תמונה</h2>
        <p className={`${hint} -mt-2 m-0`}>התמונה מופיעה בראש הכרטיס שלכם במאגר ובעמוד הפרופיל. כדאי תמונה חדה ומוארת, לרוחב או ריבועית.</p>
        <div className="flex gap-4 items-center flex-wrap">
          <div className="w-[200px] max-w-full aspect-[4/3] rounded-2xl overflow-hidden grid place-items-center shrink-0" style={{ background: 'linear-gradient(140deg,#ede4f5,#d9c9f0)' }}>
            {d.photo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.photo_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <Avatar name={d.he.name || ''} url={null} size={64} />
            )}
          </div>
          <div className="flex gap-2 flex-wrap">
            <button type="button" disabled={busy === 'photo'} onClick={() => fileRef.current?.click()} className={softBtn}>
              {busy === 'photo' ? 'מעלים…' : d.photo_url ? 'החלפת תמונה' : 'העלאת תמונה'}
            </button>
            {d.photo_url && (
              <button type="button" onClick={() => setD({ ...d, photo_url: null })} className={`${softBtn} text-[#b3392f]`}>הסרה</button>
            )}
          </div>
          <span className={hint}>JPG, PNG או WEBP, עד 5MB</span>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) uploadPhoto(f);
              e.target.value = '';
            }}
          />
        </div>
      </section>

      <section className={panel}>
        <div className="flex justify-between items-center gap-3 flex-wrap">
          <h2 className={h2}>שם, תפקיד וקצת עליי</h2>
          <div className="inline-flex bg-[#f1ebf8] rounded-[10px] p-[3px]" role="group" aria-label="שפה">
            {(['he', 'en'] as const).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={lang === l}
                onClick={() => setLang(l)}
                className={`border-0 rounded-lg px-3 py-1.5 text-[13px] font-semibold ${lang === l ? 'bg-white text-[#5b3a8e] shadow-sm' : 'bg-transparent text-[#5f5675]'}`}
              >
                {l === 'he' ? 'עברית' : 'English'}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5" dir={lang === 'en' ? 'ltr' : undefined}>
          <label className={label}>
            {lang === 'he' ? 'שם מלא' : 'Full name'}
            <input className={input} value={d[lang].name ?? ''} onChange={(e) => setT(lang, 'name', e.target.value)} />
            {lang === 'he' && errors['he.name'] && <span className="text-[13px] text-[#b3392f]">{errors['he.name']}</span>}
          </label>
          <label className={label}>
            {lang === 'he' ? 'תפקיד' : 'Title'}
            <input
              className={input}
              value={d[lang].title ?? ''}
              onChange={(e) => setT(lang, 'title', e.target.value)}
              placeholder={lang === 'he' ? 'מדריכת הורים אדלריאנית' : 'Adlerian parent counselor'}
            />
          </label>
        </div>
        <div className="flex flex-col gap-1.5" dir={lang === 'en' ? 'ltr' : undefined}>
          <span className="text-[13.5px] font-medium">{lang === 'he' ? 'קצת עליי' : 'About me'}</span>
          <div className="rounded-xl border border-[#e3dcef] bg-white overflow-hidden [&>div]:border-0">
            <RichTextEditor
              key={lang}
              value={toRich(d[lang].bio)}
              onChange={(v) => setT(lang, 'bio', v)}
              dir={lang === 'he' ? 'rtl' : 'ltr'}
              placeholder={lang === 'he' ? 'ספרו קצת על עצמכם…' : 'A few words about you…'}
              className={richBody}
            />
          </div>
          <span className={hint}>
            {lang === 'he' ? 'כמה פסקאות בגוף ראשון: למי אתם עוזרים ואיך.' : 'A few paragraphs: who you help and how. Shown on the English site.'}
          </span>
        </div>
      </section>

      <section className={panel}>
        <h2 className={h2}>פרטי התקשרות</h2>
        <p className={`${hint} -mt-2 m-0`}>פניות מהאתר נשלחות לאימייל הזה</p>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          <label className={label}>
            אימייל
            <input className={input} dir="ltr" type="email" value={d.email} onChange={(e) => setD({ ...d, email: e.target.value })} />
            {errors.email && <span className="text-[13px] text-[#b3392f]">{errors.email}</span>}
          </label>
          <label className={label}>
            טלפון
            <input className={input} dir="ltr" type="tel" value={d.phone ?? ''} onChange={(e) => setD({ ...d, phone: e.target.value })} placeholder="+972 50 000 0000" />
          </label>
          <label className={label}>
            וואטסאפ
            <input className={input} dir="ltr" type="tel" value={d.whatsapp ?? ''} onChange={(e) => setD({ ...d, whatsapp: e.target.value })} placeholder="+972 50 000 0000" />
          </label>
          <label className={label}>
            אתר
            <input className={input} dir="ltr" value={d.website_url ?? ''} onChange={(e) => setD({ ...d, website_url: e.target.value })} placeholder="https://" />
          </label>
        </div>
      </section>

      <section className={panel}>
        <h2 className={h2}>מיקום</h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
          <label className={label}>
            עיר
            <input className={input} value={d.city ?? ''} onChange={(e) => setD({ ...d, city: e.target.value })} />
          </label>
          <label className={label}>
            מדינה
            <input className={input} value={d.country ?? ''} onChange={(e) => setD({ ...d, country: e.target.value })} />
          </label>
          <label className={label}>
            כתובת הקליניקה
            <input className={input} value={d.address ?? ''} onChange={(e) => setD({ ...d, address: e.target.value })} />
          </label>
        </div>
        <span className={hint}>באתר מוצגות רק העיר והמדינה. הכתובת המלאה לא מוצגת לגולשים.</span>
      </section>

      <section className={panel}>
        <h2 className={h2}>תחומי עיסוק</h2>
        {catOptions.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="font-semibold text-sm">סוג הליווי</span>
            <Chips options={catOptions} value={d.category_ids} onChange={(v) => setD({ ...d, category_ids: v })} />
          </div>
        )}
        {specOptions.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="font-semibold text-sm">התמחויות</span>
            <Chips options={specOptions} value={d.specialty_ids} onChange={(v) => setD({ ...d, specialty_ids: v })} />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <span className="font-semibold text-sm">גילאים</span>
          <Chips options={AGES} value={d.age_groups} onChange={(v) => setD({ ...d, age_groups: v })} />
        </div>
      </section>

      <div className="flex gap-2.5 items-center rounded-xl border border-dashed border-[#e3dcef] bg-[#faf8fd] px-3.5 py-2.5 text-[13.5px] text-[#73698a]">
        🔒 הצגה או הסתרה במאגר, הסדר ברשימה וכתובת העמוד מנוהלים על ידי בית הספר.
      </div>

      {message && <p role="status" className={`m-0 text-sm font-medium ${message.ok ? 'text-[#1f6b3f]' : 'text-[#b3392f]'}`}>{message.text}</p>}
      {canSend && bar}
    </div>
  );
}
