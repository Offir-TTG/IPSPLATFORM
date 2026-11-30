'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ExpertDraft, ExpertEnquiry, ExpertSpace } from '@/lib/experts/school';
import { SpaceHero, SpaceTab } from './SpaceHero';
import { ExpertProfileEditor } from './ExpertProfileEditor';
import { Avatar } from './ExpertAvatar';

type Tab = 'overview' | 'profile' | 'enquiries' | 'views';
const TABS: Tab[] = ['overview', 'profile', 'enquiries', 'views'];
const COLOR = '#6d4aa3';
const panel = 'bg-white rounded-[22px] p-4 lg:p-[22px] shadow-[0_1px_0_#e9e3f1] flex flex-col';
const h2 = 'm-0 text-[#221a2e] font-rubik font-semibold';
const MONTHS = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];

const when = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.floor((+new Date(today.toDateString()) - +new Date(d.toDateString())) / 86_400_000);
  if (days === 0) return `היום ${d.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' })}`;
  if (days === 1) return 'אתמול';
  return d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
};

/** Where the expert's latest sending stands, in the space's words. */
export function StatusLine({ space, onFix }: { space: ExpertSpace; onFix?: () => void }) {
  const s = space.state;
  const box = 'flex gap-3 items-start rounded-2xl px-4 py-3.5 text-[14.5px]';
  const icon = 'w-8 h-8 rounded-full grid place-items-center font-bold text-white shrink-0';
  if (s.kind === 'pending')
    return (
      <div className={`${box} bg-[#fdf6e7] border border-[#f1dcaa]`}>
        <span className={`${icon} bg-[#d89a1f]`}>…</span>
        <div>
          <b className="block">השינויים נשלחו לאישור</b>
          בדרך כלל עוברים עליהם תוך יום עבודה. עד אז הפרופיל באתר נשאר כמו שהיה. אפשר להמשיך לערוך; הגרסה החדשה תחליף את זו שממתינה.
        </div>
      </div>
    );
  if (s.kind === 'returned')
    return (
      <div className={`${box} bg-[#fbecea] border border-[#efc7c1]`}>
        <span className={`${icon} bg-[#b3392f]`}>!</span>
        <div className="min-w-0">
          <b className="block">השינויים הוחזרו לתיקון</b>
          {s.note && <span className="block">הערה מבית הספר: ”{s.note}“</span>}
          {onFix && (
            <button type="button" onClick={onFix} className="mt-2 border border-[#e3dcef] bg-white font-semibold text-sm px-3.5 py-[7px] rounded-[10px]">
              לתיקון
            </button>
          )}
        </div>
      </div>
    );
  if (!space.isPublished)
    return (
      <div className={`${box} bg-[#f1edf6] border border-[#ddd3ea]`}>
        <span className={`${icon} bg-[#8b83a0]`}>–</span>
        <div>
          <b className="block">הפרופיל עוד לא מופיע במאגר</b>
          כשהפרופיל מוכן שולחים אותו לאישור, ובית הספר מפרסם אותו באתר.
        </div>
      </div>
    );
  if (s.kind === 'approved')
    return (
      <div className={`${box} bg-[#e9f6ee] border border-[#bfe3cd]`}>
        <span className={`${icon} bg-[#2f8a5a]`}>✓</span>
        <div>
          <b className="block">השינויים אושרו ומופיעים באתר</b>
          עודכן {new Date(s.decidedAt).toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })}.
        </div>
      </div>
    );
  return null;
}

/** What still needs filling in, for a new profile. */
function setupSteps(d: ExpertDraft) {
  return [
    { key: 'name', label: 'שם ותפקיד', done: !!d.he.name && !!d.he.title },
    { key: 'photo', label: 'תמונה', done: !!d.photo_url },
    { key: 'contact', label: 'פרטי התקשרות', done: !!d.email && !!(d.phone || d.whatsapp) },
    { key: 'location', label: 'מיקום', done: !!d.city },
    { key: 'about', label: 'קצת עליי', done: !!d.he.bio },
    { key: 'practice', label: 'תחומי עיסוק והתמחויות', done: d.category_ids.length > 0 },
    { key: 'ages', label: 'גילאים', done: d.age_groups.length > 0 },
  ];
}

/**
 * The client's space as a directory expert, built like a club's space:
 * the coloured header with tabs, then the overview, the profile editor,
 * the enquiries they received and their profile views.
 */
export function ExpertSpaceView({ space }: { space: ExpertSpace }) {
  const search = useSearchParams();
  const asked = search?.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(asked && TABS.includes(asked) ? asked : 'overview');
  const [openEnquiry, setOpenEnquiry] = useState<string | null>(null);
  const markedSeen = useRef(false);

  // The version they're working on: what's waiting or was sent back, else the live one.
  const working = space.state.kind === 'pending' || space.state.kind === 'returned' ? space.state.draft : space.live;
  const name = space.live.he.name || space.live.en.name || '';
  const steps = setupSteps(working);
  const doneCount = steps.filter((s) => s.done).length;
  const isNew = !space.isPublished && space.state.kind !== 'pending';

  // Opening the enquiries marks them as seen (once).
  useEffect(() => {
    if (tab !== 'enquiries' || markedSeen.current || !space.newEnquiries) return;
    markedSeen.current = true;
    fetch('/api/user/expert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'seen' }) }).catch(() => {});
  }, [tab, space.newEnquiries]);

  const chip =
    space.state.kind === 'pending'
      ? 'ממתין לאישור'
      : space.state.kind === 'returned'
        ? 'הוחזר לתיקון'
        : space.isPublished
          ? 'מופיע במאגר'
          : 'עוד לא פורסם';

  const selected = useMemo(
    () => space.enquiries.find((e) => e.id === openEnquiry) ?? space.enquiries[0] ?? null,
    [space.enquiries, openEnquiry],
  );

  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      <SpaceHero
        color={COLOR}
        kicker="מאגר המדריכות"
        title={name}
        sub={[working.he.title, working.city].filter(Boolean).join(' · ') || null}
        side={
          <div className="self-center lg:self-auto flex flex-col items-center gap-2.5 shrink-0">
            <span className="rounded-full p-[3px] bg-white/30">
              <Avatar name={name} url={working.photo_url} size={88} />
            </span>
            <span className="font-semibold text-[13px] bg-white text-[#2a1846] px-3.5 py-[7px] rounded-full whitespace-nowrap">{chip}</span>
          </div>
        }
        tabs={
          <>
            <SpaceTab on={tab === 'overview'} onClick={() => setTab('overview')}>סקירה</SpaceTab>
            <SpaceTab on={tab === 'profile'} onClick={() => setTab('profile')}>הפרופיל שלי</SpaceTab>
            <SpaceTab on={tab === 'enquiries'} onClick={() => setTab('enquiries')}>
              פניות{space.newEnquiries ? ` · ${space.newEnquiries} חדשות` : space.enquiries.length ? ` · ${space.enquiries.length}` : ''}
            </SpaceTab>
            <SpaceTab on={tab === 'views'} onClick={() => setTab('views')}>צפיות</SpaceTab>
          </>
        }
      />

      {tab === 'overview' && (
        <div className="flex flex-col gap-4">
          <StatusLine space={space} onFix={() => setTab('profile')} />

          {isNew && space.canEdit && (
            <section className={`${panel} gap-3`}>
              <div className="flex justify-between items-baseline gap-3 flex-wrap">
                <h2 className={`${h2} text-lg`}>השלמת הפרופיל</h2>
                <span className="text-[13.5px] text-[#73698a]">{doneCount} מתוך {steps.length} הושלמו</span>
              </div>
              <span className="h-[6px] rounded-full bg-[#f3edfa] overflow-hidden">
                <span className="block h-full rounded-[inherit]" style={{ width: `${(doneCount / steps.length) * 100}%`, background: '#e9b44c' }} />
              </span>
              <div className="flex flex-col">
                {steps.map((s, i) => (
                  <div key={s.key} className={`flex items-center justify-between gap-3 py-2.5 ${i ? 'border-t border-[#efe9f6]' : ''}`}>
                    <span className="flex items-center gap-3">
                      <span className={`w-7 h-7 rounded-full grid place-items-center text-sm font-bold ${s.done ? 'bg-[#2f8a5a] text-white' : 'bg-[#efe7fa] text-[#5b3a8e]'}`}>{s.done ? '✓' : '+'}</span>
                      <b className="font-medium">{s.label}</b>
                    </span>
                    <button
                      type="button"
                      onClick={() => setTab('profile')}
                      className={s.done ? 'border border-[#e3dcef] bg-white font-semibold text-sm px-3.5 py-[7px] rounded-[10px]' : 'border-0 text-white font-semibold text-sm px-3.5 py-[8px] rounded-[10px]'}
                      style={s.done ? undefined : { background: COLOR }}
                    >
                      {s.done ? 'עריכה' : 'השלמה'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-4 items-stretch">
            <section className={`${panel} gap-3`}>
              <div className="flex justify-between items-baseline gap-3">
                <h2 className={`${h2} text-lg`}>פניות אחרונות</h2>
                {space.enquiries.length > 0 && (
                  <button type="button" onClick={() => setTab('enquiries')} className="border-0 bg-transparent font-semibold text-sm" style={{ color: '#5b3a8e' }}>
                    כל הפניות
                  </button>
                )}
              </div>
              {space.enquiries.length ? (
                <div className="flex flex-col">
                  {space.enquiries.slice(0, 3).map((e, i) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => {
                        setOpenEnquiry(e.id);
                        setTab('enquiries');
                      }}
                      className={`text-start border-0 bg-transparent flex gap-3 items-start py-2.5 ${i ? 'border-t border-[#efe9f6]' : ''}`}
                    >
                      {e.isNew && <span className="w-2 h-2 rounded-full mt-2 shrink-0" style={{ background: COLOR }} />}
                      <span className="flex-1 min-w-0">
                        <span className="flex justify-between gap-2">
                          <b className="text-[14.5px]">{e.name}</b>
                          <span className="text-[12.5px] text-[#73698a] whitespace-nowrap">{when(e.created_at)}</span>
                        </span>
                        <span className="block text-[13.5px] text-[#73698a] truncate">{e.message}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-[#73698a] text-sm">כשמישהו יפנה אליכם דרך המאגר, הפנייה תופיע כאן וגם תגיע אליכם במייל.</span>
              )}
            </section>
            <section className={`${panel} gap-3`}>
              <h2 className={`${h2} text-lg`}>החודש</h2>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={() => setTab('views')} className="text-start border-0 rounded-2xl bg-[#f6f2fb] p-3.5">
                  <b className="block font-rubik text-[26px] tabular-nums">{space.views.thisMonth.toLocaleString('he-IL')}</b>
                  <span className="text-[13px] text-[#73698a]">צפיות בפרופיל</span>
                </button>
                <button type="button" onClick={() => setTab('enquiries')} className="text-start border-0 rounded-2xl bg-[#f6f2fb] p-3.5">
                  <b className="block font-rubik text-[26px] tabular-nums">{space.enquiriesThisMonth.toLocaleString('he-IL')}</b>
                  <span className="text-[13px] text-[#73698a]">פניות</span>
                </button>
              </div>
              {space.publicUrl && space.isPublished && (
                <a href={space.publicUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-sm no-underline" style={{ color: '#5b3a8e' }}>
                  לצפייה בפרופיל באתר ←
                </a>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'profile' && <ExpertProfileEditor space={space} base={working} />}

      {tab === 'enquiries' && (
        <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-4 items-start">
          <section className={`${panel} gap-1`}>
            <h2 className={`${h2} text-lg mb-2`}>פניות שקיבלתי</h2>
            {space.enquiries.length === 0 && (
              <span className="text-[#73698a] text-sm">עוד אין פניות. כשמישהו יפנה אליכם דרך המאגר, הפנייה תופיע כאן וגם תגיע אליכם במייל.</span>
            )}
            {space.enquiries.map((e, i) => (
              <EnquiryRow key={e.id} e={e} first={i === 0} active={selected?.id === e.id} onOpen={() => setOpenEnquiry(e.id)} />
            ))}
          </section>
          {selected && <EnquiryCard e={selected} />}
        </div>
      )}

      {tab === 'views' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              [space.views.thisMonth, 'צפיות החודש'],
              [space.views.total, 'מאז שהפרופיל עלה'],
              [space.enquiriesThisMonth, 'פניות החודש'],
            ].map(([n, l]) => (
              <section key={l as string} className={`${panel} gap-0.5`}>
                <b className="font-rubik text-[28px] tabular-nums">{(n as number).toLocaleString('he-IL')}</b>
                <span className="text-[13px] text-[#73698a]">{l}</span>
              </section>
            ))}
          </div>
          <section className={`${panel} gap-2`}>
            <h2 className={`${h2} text-lg`}>חצי השנה האחרונה</h2>
            <ViewsChart months={space.views.months} />
          </section>
        </div>
      )}
    </div>
  );
}

function EnquiryRow({ e, first, active, onOpen }: { e: ExpertEnquiry; first: boolean; active: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`text-start border-0 flex gap-3 items-start p-3 rounded-2xl ${active ? 'bg-[#f6f2fb]' : 'bg-transparent hover:bg-[#faf8fd]'} ${first ? '' : 'mt-0.5'}`}
    >
      <Avatar name={e.name || e.email} url={null} size={40} />
      <span className="flex-1 min-w-0">
        <span className="flex justify-between gap-2">
          <b className="text-[14.5px] flex items-center gap-2">
            {e.isNew && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: COLOR }} aria-label="חדשה" />}
            {e.name || e.email}
          </b>
          <span className="text-[12.5px] text-[#73698a] whitespace-nowrap">{when(e.created_at)}</span>
        </span>
        <span className="block text-[13.5px] text-[#73698a] truncate">{e.message}</span>
      </span>
    </button>
  );
}

function EnquiryCard({ e }: { e: ExpertEnquiry }) {
  const wa = e.phone ? e.phone.replace(/\D/g, '') : '';
  const soft = 'border border-[#e3dcef] bg-white no-underline text-[#221a2e] font-semibold text-sm px-4 py-[10px] rounded-xl text-center';
  return (
    <section className={`${panel} gap-3 lg:sticky lg:top-4`}>
      <div className="flex gap-3 items-center">
        <Avatar name={e.name || e.email} url={null} size={52} />
        <div className="min-w-0">
          <b className="block font-rubik text-[17px]">{e.name || e.email}</b>
          <span className="text-[13px] text-[#73698a]">{when(e.created_at)} · מהעמוד שלך במאגר</span>
        </div>
      </div>
      {e.message && <p className="m-0 leading-[1.7] whitespace-pre-line">{e.message}</p>}
      {e.phone && (
        <div className="flex justify-between gap-3 p-3 rounded-[14px] bg-[#f6f2fb] text-sm">
          <span>טלפון</span>
          <span dir="ltr">{e.phone}</span>
        </div>
      )}
      <div className="flex justify-between gap-3 p-3 rounded-[14px] bg-[#f6f2fb] text-sm">
        <span>אימייל</span>
        <span dir="ltr" className="break-all">{e.email}</span>
      </div>
      <div className="flex gap-2 flex-wrap">
        {wa && (
          <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" className="border-0 text-white no-underline font-semibold text-sm px-4 py-[11px] rounded-xl" style={{ background: COLOR }}>
            וואטסאפ
          </a>
        )}
        {e.phone && <a href={`tel:${e.phone}`} className={soft}>התקשרות</a>}
        <a href={`mailto:${e.email}`} className={soft}>אימייל</a>
      </div>
    </section>
  );
}

function ViewsChart({ months }: { months: { key: string; count: number }[] }) {
  const max = Math.max(10, ...months.map((m) => m.count));
  return (
    <div role="img" aria-label={`צפיות לפי חודש: ${months.map((m) => `${MONTHS[Number(m.key.slice(5)) - 1]} ${m.count}`).join(', ')}`}>
      <div className="flex gap-2.5 items-end h-[150px] pt-2 border-b border-[#e9e3f1]">
        {months.map((m, i) => (
          <div key={m.key} className="flex-1 flex flex-col items-center justify-end gap-1 h-full">
            <span className="text-xs text-[#73698a] tabular-nums">{m.count}</span>
            <span
              className="block w-full max-w-[44px] rounded-t-lg rounded-b-[3px]"
              style={{ height: `${Math.max(2, (m.count / max) * 100)}%`, background: i === months.length - 1 ? COLOR : '#d9c9f0' }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-2.5 pt-1.5">
        {months.map((m) => (
          <span key={m.key} className="flex-1 text-center text-xs text-[#73698a]">{MONTHS[Number(m.key.slice(5)) - 1]}</span>
        ))}
      </div>
    </div>
  );
}
