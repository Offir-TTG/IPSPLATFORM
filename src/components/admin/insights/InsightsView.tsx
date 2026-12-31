'use client';

import { TabPagination } from '@/components/admin/users/activity/TabPagination';
import { ArrowRight, CreditCard, X } from 'lucide-react';
import { PageTitle, joinedBar, joinedSegment } from '@/components/admin/notifications/kit';

// A single choice chip, as in the list pages' separate pills.
const chip = (on: boolean) =>
  `inline-flex min-h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-sm ${
    on ? 'border-primary bg-primary font-semibold text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted'
  }`;
import { useCallback, useEffect, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAdminLanguage } from '@/context/AppContext';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ChargeCardDialog, type ChargeClient } from '@/components/admin/payments/ChargeCardDialog';
import { ChargeScheduleDialog, type ChargeScheduleTarget } from '@/components/admin/payments/ChargeScheduleDialog';
import { cardName, useSavedCards } from '@/components/admin/payments/chargeParts';
import { RefundDialog, type RefundTarget } from '@/components/admin/schedules/RefundDialog';
import {
  AdjustDateDialog,
  RecordManualPaymentDialog,
  RecordStandalonePaymentDialog,
  RestructurePlanDialog,
} from '@/components/admin/schedules/ScheduleDialogs';
import type { PaymentSchedule } from '@/components/admin/schedules/types';
import { CardSelectionDialog } from '@/components/admin/CardSelectionDialog';
import { EvidenceDialog, type Dispute } from '@/components/admin/disputes/EvidenceDialog';
import { InsightsEngine } from './engine';
import { SalesTab } from './SalesTab';

/**
 * The Money center (/admin/payments): the approved "מרכז הנתונים" design.
 * The engine computes every card from /api/admin/insights; this file draws
 * the cards and connects each button to what the admin already uses today:
 * the same dialogs and the same requests as the Payments pages.
 */

// ---------- style strings from the engine → React style objects ----------
const styleCache = new Map<string, CSSProperties>();
function css(s: string | undefined): CSSProperties | undefined {
  if (!s) return undefined;
  const hit = styleCache.get(s);
  if (hit) return hit;
  const out: Record<string, string> = {};
  for (const part of s.split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    const prop = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!prop || !value) continue;
    out[prop.startsWith('--') ? prop : prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = value;
  }
  styleCache.set(s, out as CSSProperties);
  return out as CSSProperties;
}

type Act = { type: string; [k: string]: any };
type Fn = () => void;

const MUTED = 'hsl(var(--muted-foreground))';
const linkBtn: CSSProperties = { border: 0, background: 'none', padding: 0, fontWeight: 600, fontSize: 14, fontFamily: 'inherit', color: 'hsl(var(--primary))', cursor: 'pointer' };

function csvDownload(name: string, rows: (string | number)[][]) {
  const text = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const dateOf = (day: number) => new Date(Date.UTC(2018, 0, 1) + day * 86400000).toISOString().slice(0, 10);

export function InsightsView() {
  const router = useRouter();
  const { toast } = useToast();
  const { direction } = useAdminLanguage();
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const engineRef = useRef<any>(null);
  if (!engineRef.current) engineRef.current = new InsightsEngine({});
  const engine = engineRef.current;

  // Dialog state (the same dialogs as the Payments pages)
  const [chargeCard, setChargeCard] = useState<{ client: ChargeClient | null } | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [charge, setCharge] = useState<ChargeScheduleTarget | null>(null);
  const [adjustFor, setAdjustFor] = useState<PaymentSchedule | null>(null);
  const [manualFor, setManualFor] = useState<PaymentSchedule | null>(null);
  const [restructure, setRestructure] = useState<{ enrollmentId: string; schedules: PaymentSchedule[] } | null>(null);
  const [refundFor, setRefundFor] = useState<RefundTarget | null>(null);
  const [pauseFor, setPauseFor] = useState<string | null>(null);
  const [cardFor, setCardFor] = useState<{ id: string; name: string } | null>(null);
  const [evidenceFor, setEvidenceFor] = useState<Dispute | null>(null);

  const ok = (description: string) => toast({ title: 'בוצע', description });
  const fail = (e: any, fallback: string) => toast({ title: 'שגיאה', description: e?.message || fallback, variant: 'destructive' });
  const changed = useCallback(() => engine.reload(), [engine]);

  const post = async (url: string, body: unknown) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j?.ok === false) throw new Error(j?.error || `HTTP ${res.status}`);
    return j;
  };

  // A purchase's planned payments, as the Payments page loads them.
  const schedulesOf = async (enrollmentId: string): Promise<PaymentSchedule[]> => {
    const res = await fetch(`/api/admin/payments/schedules?enrollment_id=${encodeURIComponent(enrollmentId)}&limit=200&_t=${Date.now()}`, { cache: 'no-store' });
    const j = res.ok ? await res.json() : null;
    return (j?.schedules ?? []) as PaymentSchedule[];
  };
  const scheduleRow = async (a: Act) => {
    const row = a.enrollmentId ? (await schedulesOf(a.enrollmentId)).find((r) => r.id === a.scheduleId) : undefined;
    if (!row) throw new Error('התשלום לא נמצא. נסו לרענן את הדף.');
    return row;
  };

  const exportCsv = (type: string, a: Act) => {
    const d = engine.state.d;
    if (!d) return;
    const name = (e: any) => d.C[e.c]?.name ?? '';
    const email = (e: any) => d.C[e.c]?.email ?? '';
    const prod = (e: any) => d.P[e.p]?.name ?? '';
    if (type === 'exportPeople') {
      const rows: (string | number)[][] = [['שם', 'מייל', 'עיר', 'רכישות', 'הכניס']];
      (a.clients as number[]).forEach((i) => { const c = d.C[i]; if (c) rows.push([c.name, c.email, d.cities[c.city]?.[0] ?? '', c.enr.length, Math.round(c.life)]); });
      return csvDownload('clients.csv', rows);
    }
    if (type === 'exportPlanned') {
      const rows: (string | number)[][] = [['תאריך', 'לקוח', 'מייל', 'מוצר', 'סכום', 'מצב']];
      d.SCH.slice().sort((x: any, y: any) => x.day - y.day).forEach((s: any) => rows.push([dateOf(s.day), name(s.e), email(s.e), prod(s.e), s.amt, ['מתוכנן', 'באיחור', 'מושהה'][s.st] ?? '']));
      return csvDownload('planned-payments.csv', rows);
    }
    const r = engine.range(d);
    const inR = (day: number) => day >= r.s && day <= r.e;
    const rows: (string | number)[][] = [['תאריך', 'לקוח', 'מייל', 'מוצר', 'מה', 'סכום', 'פרטים']];
    d.PAY.filter((p: any) => inR(p.day)).forEach((p: any) => {
      rows.push([dateOf(p.day), name(p.e), email(p.e), prod(p.e), 'תשלום', p.amt, p.method ? 'ידני' : 'כרטיס']);
      if (p.ref) rows.push([dateOf(p.day), name(p.e), email(p.e), prod(p.e), 'החזר', -p.ref, '']);
    });
    d.FAIL.filter((f: any) => inR(f.day)).forEach((f: any) => rows.push([dateOf(f.day), name(f.e), email(f.e), prod(f.e), 'נכשל', f.amt, f.rec >= 0 ? 'נגבה ב־' + dateOf(f.rec) : 'עדיין פתוח']));
    d.SCH.filter((s: any) => s.st === 1).forEach((s: any) => rows.push([dateOf(s.day), name(s.e), email(s.e), prod(s.e), 'באיחור', s.amt, '']));
    rows.splice(1, rows.length - 1, ...rows.slice(1).sort((x, y) => String(y[0]).localeCompare(String(x[0]))));
    csvDownload('money-movements.csv', rows);
  };

  // Every button in the cards lands here.
  const onAction = async (a: Act) => {
    try {
      switch (a.type) {
        case 'go': return router.push(a.href);
        case 'enrollment': return router.push(`/admin/enrollments?enrollment=${a.enrollmentId}`);
        case 'coaching': return router.push(`/admin/coaching?package=${a.enrollmentId}`);
        case 'dispute': {
          // The evidence form needs the dispute as the disputes list returns it.
          const res = await fetch('/api/admin/payments/disputes', { cache: 'no-store' });
          const j = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`);
          const found = ((j?.disputes ?? []) as Dispute[]).find((x) => x.id === a.disputeId);
          if (!found) throw new Error('המחלוקת לא נמצאה. נסו לרענן את הדף.');
          return setEvidenceFor(found);
        }
        case 'stripeDispute': return void window.open(`https://dashboard.stripe.com/disputes/${encodeURIComponent(a.id)}`, '_blank', 'noopener');
        case 'changeCard': return setCardFor({ id: a.scheduleId, name: a.userName });
        case 'stripe':return void window.open(`https://dashboard.stripe.com/payments/${encodeURIComponent(a.intent)}`, '_blank', 'noopener');
        case 'email':
          if (!a.email) return toast({ title: 'אין כתובת מייל ללקוח' });
          return void (window.location.href = `mailto:${a.email}`);
        case 'emailMany':
          if (!a.emails?.length) return toast({ title: 'אין כתובות מייל ללקוחות שסימנתם' });
          return void (window.location.href = `mailto:?bcc=${a.emails.join(',')}`);
        case 'copy': {
          const url = `${window.location.origin}${a.path}`;
          await navigator.clipboard.writeText(url);
          return toast({ title: 'הקישור הועתק', description: url });
        }
        case 'cardLink':
          await post('/api/admin/reminders/attention/card-link', { userId: a.userId, enrollmentId: a.enrollmentId || undefined });
          return ok('נשלח ללקוח קישור לעדכון הכרטיס');
        case 'chargeCard':
          return setChargeCard({ client: a.clientId ? { id: a.clientId, email: a.clientEmail || '', first_name: a.clientName || '' } : null });
        case 'recordStandalone': return setStandalone(true);
        case 'retry':
        case 'chargeNow':
          return setCharge({ kind: a.type === 'retry' ? 'retry' : 'charge', id: a.scheduleId, amount: Number(a.amount), currency: engine.state.d?.currency ?? null, user_name: a.userName, product_name: a.productName });
        case 'manual': return setManualFor(await scheduleRow(a));
        case 'adjust': return setAdjustFor(await scheduleRow(a));
        case 'restructure': return setRestructure({ enrollmentId: a.enrollmentId, schedules: await schedulesOf(a.enrollmentId) });
        case 'refund':
          return setRefundFor({ id: a.refundId, user_name: a.userName, product_name: a.productName, amount: Number(a.amount), refunded: Number(a.refunded) || 0, currency: engine.state.d?.currency ?? 'USD' });
        case 'pause': return setPauseFor(a.enrollmentId);
        case 'resume':
          await post(`/api/admin/payments/enrollments/${a.enrollmentId}/resume`, {});
          ok('התשלומים חודשו');
          return changed();
        case 'exportMoves':
        case 'exportPlanned':
        case 'exportPeople':
          return exportCsv(a.type, a);
        default:
          return toast({ title: 'בקרוב' });
      }
    } catch (e: any) {
      fail(e, 'הפעולה לא הצליחה');
    }
  };

  // The engine calls back on every change; the latest handler is always used.
  const actionRef = useRef(onAction);
  actionRef.current = onAction;
  useEffect(() => {
    engine.onChange = rerender;
    engine.onAction = (a: Act) => void actionRef.current(a);
    // A link can open a tab and a filter: /admin/payments?tab=collect&status=late
    const q = new URLSearchParams(window.location.search);
    const tab = q.get('tab');
    if (tab && typeof engine[tab] === 'function') engine.state = { ...engine.state, tab };
    const status = q.get('status');
    if (status) engine.state = { ...engine.state, tab: 'collect', allSt: status };
    engine.componentDidMount();
    return () => {
      engine.onChange = null;
      engine.onAction = null;
    };
  }, [engine]);

  // Charging a planned payment: the same requests as the Payments page.
  const sendCharge = async (target: ChargeScheduleTarget, cardId: string | undefined) => {
    try {
      await post(`/api/admin/payments/schedules/${target.id}/${target.kind === 'retry' ? 'retry' : 'charge-now'}`, { payment_method_id: cardId, client_agreed: true });
      ok(target.kind === 'retry' ? 'החיוב נשלח שוב' : 'החיוב נשלח');
      changed();
      setTimeout(changed, 4000);
      return true;
    } catch (e: any) {
      fail(e, 'החיוב לא הצליח');
      return false;
    }
  };

  const v = engine.renderVals();
  const st = engine.state;
  const inClient = st.client !== null && st.client !== undefined && st.d;
  const client = inClient ? st.d.C[st.client] : null;

  return (
    <div dir="rtl" className="ins-root w-full p-4 md:p-6">
      {/* Buttons and fields use the admin font (Heebo), like the text around them. */}
      <style>{'.ins-root button, .ins-root input, .ins-root select { font-family: inherit; }'
        + '.ins-root { --ins-green: #1d6b43; --ins-green-bg: #eef8f2; --ins-orange: #8a4b00; --ins-orange-bg: #fff3e6; --ins-red: #a3271b; --ins-red-bg: #fdf2f1; }'
        + '.dark .ins-root { --ins-green: #6fd39e; --ins-green-bg: rgba(47,158,100,.16); --ins-orange: #f0b46a; --ins-orange-bg: rgba(224,138,43,.16); --ins-red: #f3907f; --ins-red-bg: rgba(194,69,46,.2); }'}</style>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {v.loading && <div style={{ padding: '80px 0', textAlign: 'center', color: MUTED, fontSize: 16 }}>{v.loadingNote}</div>}

        {v.ready && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <PageTitle
              icon={CreditCard}
              title="תשלומים והגדרות"
              description="ניהול תשלומים, גבייה, לקוחות ומוצרים"
              actions={<>
                {v.headerActions.map((a: any) => (
                  <button key={a.label} type="button" onClick={a.pick} style={css(a.style)}>{a.label}</button>
                ))}
                {/* The Sales tab picks its own years */}
                {!v.isSales && <>
                  <span aria-hidden="true" style={{ width: 1, height: 26, background: 'hsl(var(--border))', margin: '0 4px' }} />
                  <div role="group" aria-label="תקופה" className={joinedBar}>
                    {v.periods.map((p: any) => (
                      <button key={p.label} type="button" aria-pressed={p.on} onClick={p.pick} className={joinedSegment(p.on)}>{p.label}</button>
                    ))}
                  </div>
                </>}
              </>}
            />

            <nav aria-label="אזורים" style={{ display: 'flex', gap: 2, overflowX: 'auto', borderBottom: '1px solid hsl(var(--border))' }}>
              {v.tabs.map((t: any) => (
                <button key={t.label} type="button" onClick={t.pick} style={css(t.style)}>
                  {t.label}
                  {t.hasBadge && <span style={{ marginInlineStart: 6, padding: '1px 7px', borderRadius: 999, background: 'var(--ins-red-bg)', color: 'var(--ins-red)', fontSize: 12, fontWeight: 700 }}>{t.badge}</span>}
                </button>
              ))}
            </nav>

            {(v.hasTitle || v.hasBack) && (
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                {v.hasTitle ? (
                  <div className="min-w-0 flex-1 basis-64" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <h2 style={{ margin: 0, fontFamily: 'inherit', fontSize: 24, fontWeight: 800 }}>{v.title}</h2>
                    <p style={{ margin: 0, fontSize: 14, color: MUTED }}>{v.subtitle}</p>
                  </div>
                ) : <span />}
                {v.hasBack && (
                  <button type="button" onClick={v.act.back} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted">
                    <ArrowRight className="h-4 w-4" aria-hidden />
                    {v.backLabel}
                  </button>
                )}
              </div>
            )}

            {v.isSales && <SalesTab />}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' }}>
              {v.cards.map((c: any, i: number) => <Card key={(c.title || '') + i} c={c} />)}
              {client && client.id && (
                <SavedCards userId={client.id} onLink={() => onAction({ type: 'cardLink', userId: client.id })} />
              )}
            </div>
          </div>
        )}

        {v.hasToast && (
          <div role="status" style={{ position: 'fixed', bottom: 24, insetInlineStart: '50%', transform: 'translateX(50%)', background: 'hsl(var(--foreground))', color: 'hsl(var(--background))', padding: '12px 18px', borderRadius: 12, fontSize: 14, boxShadow: '0 12px 30px rgba(0,0,0,.25)', zIndex: 50, maxWidth: '90vw' }}>{v.toast}</div>
        )}
      </div>

      {/* The same dialogs as the Payments pages */}
      <ChargeCardDialog open={!!chargeCard} client={chargeCard?.client ?? null} onClose={() => setChargeCard(null)} onCharged={changed} />
      <RecordStandalonePaymentDialog
        open={standalone}
        onClose={() => setStandalone(false)}
        onRecorded={() => {
          setStandalone(false);
          ok('התשלום נרשם');
          changed();
        }}
      />
      <ChargeScheduleDialog target={charge} onClose={() => setCharge(null)} onCharge={sendCharge} />
      <AdjustDateDialog
        open={!!adjustFor}
        schedule={adjustFor}
        onClose={() => setAdjustFor(null)}
        direction={direction}
        onAdjust={async (id, newDate, reason) => {
          try {
            await post(`/api/admin/payments/schedules/${id}/adjust`, { new_date: newDate, reason });
            ok('מועד התשלום שונה');
            setAdjustFor(null);
            changed();
          } catch (e) {
            fail(e, 'שינוי המועד לא הצליח');
          }
        }}
      />
      <RecordManualPaymentDialog
        open={!!manualFor}
        schedule={manualFor}
        onClose={() => setManualFor(null)}
        onRecord={async (id, payload) => {
          try {
            await post(`/api/admin/payments/schedules/${id}/record-payment`, payload);
            ok('התשלום נרשם, והתשלום המתוכנן סומן כשולם');
            setManualFor(null);
            changed();
          } catch (e) {
            fail(e, 'רישום התשלום לא הצליח');
          }
        }}
      />
      <RestructurePlanDialog
        open={!!restructure}
        enrollmentId={restructure?.enrollmentId ?? null}
        schedules={restructure?.schedules ?? []}
        onClose={() => setRestructure(null)}
        direction={direction}
        onRestructure={async (enrollmentId, count, startDate, reason) => {
          try {
            await post(`/api/admin/payments/schedules/${enrollmentId}/restructure`, { new_installment_count: count, start_date: startDate, reason });
            ok('תוכנית התשלומים שונתה');
            setRestructure(null);
            changed();
          } catch (e) {
            fail(e, 'שינוי התוכנית לא הצליח');
          }
        }}
      />
      <RefundDialog
        target={refundFor}
        onClose={() => setRefundFor(null)}
        onDone={() => {
          setRefundFor(null);
          changed();
        }}
      />
      <CardSelectionDialog
        open={!!cardFor}
        scheduleId={cardFor?.id || null}
        scheduleName={cardFor?.name}
        mode="change"
        onClose={() => setCardFor(null)}
        onCharged={changed}
        direction={direction}
      />
      <EvidenceDialog
        dispute={evidenceFor}
        onClose={() => setEvidenceFor(null)}
        onSent={() => {
          setEvidenceFor(null);
          changed();
        }}
        date={(iso) => (iso ? new Date(iso).toLocaleDateString('he-IL') : '—')}
      />
      <PauseDialog
        open={!!pauseFor}
        onClose={() => setPauseFor(null)}
        onPause={async (reason) => {
          try {
            await post(`/api/admin/payments/enrollments/${pauseFor}/pause`, { reason });
            ok('התשלומים הושהו עד שתחדשו אותם');
            setPauseFor(null);
            changed();
          } catch (e) {
            fail(e, 'ההשהיה לא הצליחה');
          }
        }}
      />
    </div>
  );
}

// ---------- one card, in every shape the engine makes ----------
function Card({ c }: { c: any }) {
  return (
    <section style={css(c.box)}>
      {c.hasHead && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
          <h3 style={{ margin: 0, fontFamily: 'inherit', fontSize: 18, fontWeight: 700 }}>{c.title}</h3>
          <span style={{ fontSize: 13, color: MUTED }}>{c.sub}</span>
        </div>
      )}
      {(c.parts || [c]).map((b: any, i: number) => <Body key={i} c={b} />)}
    </section>
  );
}

// ---------- one part of a card ----------
function Body({ c }: { c: any }) {
  return (
    <>
      {c.isPager && <TabPagination page={c.page} total={c.total} pageSize={c.pageSize} onChange={c.onPage} />}

      {c.isPills && (
        <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
          <div role="group" className={joinedBar}>
            {c.pills.map((p: any, i: number) => (
              <button key={i} type="button" aria-pressed={p.on} onClick={p.pick} className={joinedSegment(p.on)}>
                {p.label}
                {p.count != null && <span className={`text-xs tabular-nums ${p.on ? 'rounded-full bg-white/20 px-1.5' : 'text-muted-foreground'}`}>{p.count}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {c.isText && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {c.lines.map((l: any, i: number) => (
            <p key={i} style={{ margin: 0, fontSize: 14, lineHeight: 1.65, color: 'hsl(var(--foreground))' }}>
              {l.parts.map((w: any, j: number) =>
                w.link ? (
                  <button key={j} type="button" onClick={w.pick} style={{ border: 0, background: 'none', padding: 0, fontWeight: 700, fontSize: 14, fontFamily: 'inherit', color: 'hsl(var(--primary))', cursor: 'pointer', textDecoration: 'underline' }}>{w.text}</button>
                ) : (
                  <span key={j} style={css(w.style)}>{w.text}</span>
                ),
              )}
            </p>
          ))}
        </div>
      )}

      {c.isKpis && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 10 }}>
          {c.items.map((k: any, i: number) => (
            <button key={i} type="button" onClick={k.pick} style={css(k.style)}>
              <span style={{ fontSize: 13, fontWeight: 600, color: k.labelColor }}>{k.label}</span>
              <b style={{ fontSize: 28, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{k.value}</b>
              <span style={css(k.noteStyle)}>{k.note}</span>
            </button>
          ))}
        </div>
      )}

      {c.isBars && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: c.h, borderBottom: '1px solid hsl(var(--border))' }}>
            {c.bars.map((b: any, i: number) => (
              <button key={i} type="button" onClick={b.pick} title={b.tip} aria-label={b.tip} style={css(b.style)}>
                {b.segs.map((s: any, j: number) => <span key={j} style={css(s.style)} />)}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 3, fontSize: 12, color: MUTED }}>
            {c.bars.map((b: any, i: number) => (
              <span key={i} style={{ flex: '1 1 0', minWidth: 0, textAlign: 'center', overflow: 'hidden', whiteSpace: 'nowrap' }}>{b.label}</span>
            ))}
          </div>
          {c.legend.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {c.legend.map((g: any, i: number) => (
                <button key={i} type="button" onClick={g.pick} className={chip(false)}>
                  <span style={css(g.sw)} />
                  {g.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {c.isMeters && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {c.items.map((m: any, i: number) => (
            <button key={i} type="button" onClick={m.pick} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 0, border: 0, background: 'none', fontSize: 14, fontFamily: 'inherit', color: 'hsl(var(--foreground))', cursor: 'pointer', textAlign: 'start' }}>
              <span style={{ flex: '0 0 38%', minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{m.name}</span>
              <span style={{ flex: '1 1 auto', height: 10, borderRadius: 999, background: 'hsl(var(--muted))', overflow: 'hidden' }}><span style={css(m.bar)} /></span>
              <b style={{ flex: 'none', minWidth: 64, textAlign: 'end', fontVariantNumeric: 'tabular-nums' }}>{m.value}</b>
            </button>
          ))}
        </div>
      )}

      {c.isTable && (
        <div style={{ overflowX: 'auto', margin: '0 -16px', borderTop: '1px solid hsl(var(--border))' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>
            <thead>
              <tr style={{ background: 'hsl(var(--muted) / 0.4)', color: 'hsl(var(--muted-foreground))' }}>
                {c.head.map((h: any, i: number) => <th key={i} style={css(h.style)}>{h.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {c.rows.map((r: any, i: number) => (
                <tr key={i} style={css(r.style)} className="hover:bg-muted/40">
                  {r.cells.map((x: any, j: number) => (
                    <td key={j} style={css(x.td)}>
                      {x.btn ? <button type="button" onClick={x.pick} style={css(x.style)} className="hover:bg-muted hover:underline">{x.text}</button> : <span style={css(x.style)}>{x.text}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {c.isList && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {c.items.map((it: any, i: number) => (
            <div key={i} style={css(it.box)}>
              {(it.title || it.sub) && (
                <div style={{ flex: '1 1 140px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <b style={{ fontSize: 14 }}>{it.title}</b>
                  {it.sub && <span style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))' }}>{it.sub}</span>}
                </div>
              )}
              {it.value && <b style={{ fontSize: 14, fontVariantNumeric: 'tabular-nums' }}>{it.value}</b>}
              {it.actions.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginInlineStart: 'auto' }}>
                  {it.actions.map((a: any, j: number) => <button key={j} type="button" onClick={a.pick} style={css(a.style)}>{a.label}</button>)}
                </div>
              )}
            </div>
          ))}
          {c.hasMore && <button type="button" onClick={c.morePick} style={{ ...linkBtn, alignSelf: 'flex-start', padding: '4px 0', fontSize: 14 }}>{c.more}</button>}
        </div>
      )}

      {c.isSentence && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 18 }}>
            <span>הצג</span>
            {c.chips.map((h: any, i: number) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <span>{h.before}</span>
                <span style={{ position: 'relative' }}>
                  <button type="button" onClick={h.toggle} style={{ minHeight: 40, padding: '0 12px', borderRadius: 10, border: '1.5px solid hsl(var(--border))', background: 'hsl(var(--primary) / 0.1)', fontWeight: 700, fontSize: 16, fontFamily: 'inherit', color: 'hsl(var(--primary))', cursor: 'pointer' }}>{h.value} ▾</button>
                  {h.open && (
                    <div role="listbox" style={{ position: 'absolute', top: 46, insetInlineStart: 0, zIndex: 30, minWidth: 220, maxHeight: 340, overflow: 'auto', background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 12, boxShadow: '0 12px 30px rgba(34,26,46,.16)', padding: 6, display: 'flex', flexDirection: 'column' }}>
                      {h.options.map((o: any, j: number) => <button key={j} type="button" role="option" aria-selected={false} onClick={o.pick} style={css(o.style)}>{o.label}</button>)}
                    </div>
                  )}
                </span>
              </span>
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            {c.filters.map((f: any, i: number) => (
              <span key={i} className="inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-full border border-primary bg-primary/10 ps-3.5 pe-1.5 text-sm font-semibold text-primary">
                {f.label}
                <button type="button" aria-label="הסרה" onClick={f.remove} className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-primary/15"><X className="h-3.5 w-3.5" aria-hidden /></button>
              </span>
            ))}
            <span style={{ fontSize: 13, color: MUTED }}>{c.hint}</span>
          </div>
        </div>
      )}

      {c.isSearch && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 46, padding: '0 12px', border: '1px solid hsl(var(--border))', borderRadius: 11 }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={MUTED} strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" value={c.value} onChange={c.onSearch} placeholder={c.placeholder} aria-label={c.placeholder} style={{ border: 0, outline: 'none', fontSize: 16, fontFamily: 'inherit', flex: 1, minWidth: 0, background: 'transparent' }} />
        </label>
      )}

      {c.isAsk && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {c.questions.map((q: any, i: number) => <button key={i} type="button" aria-pressed={q.on} onClick={q.pick} className={chip(q.on)}>{q.label}</button>)}
          </div>
          {c.hasAnswer && (
            <div style={{ padding: '14px 16px', borderRadius: 14, background: 'hsl(var(--primary) / 0.1)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontSize: 13, color: MUTED }}>{c.q}</span>
              <b style={{ fontSize: 28, fontWeight: 800 }}>{c.big}</b>
              <span style={{ fontSize: 14, lineHeight: 1.6, color: 'hsl(var(--foreground))' }}>{c.answer}</span>
            </div>
          )}
        </div>
      )}

      {c.isDrill && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {c.pills.map((p: any, i: number) => <span key={i} style={{ padding: '3px 9px', borderRadius: 999, background: 'hsl(var(--primary) / 0.1)', color: 'hsl(var(--primary))', fontSize: 13, fontWeight: 600 }}>{p.text}</span>)}
          </div>
          <div style={{ maxHeight: 420, overflow: 'auto', margin: '0 -16px', borderTop: '1px solid hsl(var(--border))' }}>
            {c.people.map((x: any, i: number) => (
              <label key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 16px', borderBottom: '1px solid hsl(var(--muted))', fontSize: 14, cursor: 'pointer' }}>
                <input type="checkbox" checked={!!x.checked} onChange={x.toggle} style={{ width: 18, height: 18, accentColor: 'hsl(var(--primary))' }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <b>{x.name}</b>
                  <span style={{ display: 'block', fontSize: 12, color: MUTED, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{x.sub}</span>
                </span>
                <b style={{ fontVariantNumeric: 'tabular-nums' }}>{x.value}</b>
                <button type="button" onClick={(e) => { e.preventDefault(); x.open(); }} aria-label="כרטיס הלקוח" style={{ minHeight: 32, padding: '0 10px', borderRadius: 8, border: '1px solid hsl(var(--border))', background: 'hsl(var(--card))', fontWeight: 600, fontSize: 12, fontFamily: 'inherit', color: 'hsl(var(--primary))', cursor: 'pointer' }}>כרטיס</button>
              </label>
            ))}
          </div>
          <span style={{ fontSize: 13, color: MUTED }}>{c.more}</span>
          <div style={{ margin: '0 -16px -16px', padding: '12px 16px', background: 'hsl(var(--foreground))', color: 'hsl(var(--background))', display: 'flex', flexDirection: 'column', gap: 8, borderRadius: '0 0 16px 16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>{c.selNote}</span>
              <button type="button" onClick={c.selectAll} style={{ border: 0, background: 'none', color: 'hsl(var(--background) / 0.8)', fontWeight: 600, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer' }}>בחירת כולם</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
              {c.actions.map((a: any, i: number) => <button key={i} type="button" onClick={a.pick} style={css(a.style)}>{a.label}</button>)}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ---------- the client's saved cards, from Stripe ----------
function SavedCards({ userId, onLink }: { userId: string; onLink: Fn }) {
  const cards = useSavedCards(`/api/admin/users/${userId}/payment-methods`);
  const box: CSSProperties = { flex: '1 1 340px', minWidth: 0, boxSizing: 'border-box', background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 18, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 };
  const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 13, background: 'hsl(var(--muted))' };
  let body: ReactNode;
  if (cards.loading) body = <span style={{ fontSize: 14, color: MUTED }}>טוענים…</span>;
  else if (cards.error) body = <span style={{ fontSize: 14, color: 'var(--ins-red)' }}>לא הצלחנו לטעון את הכרטיסים מ־Stripe</span>;
  else if (!cards.cards.length) body = <span style={{ fontSize: 14, color: MUTED }}>אין כרטיס שמור</span>;
  else
    body = cards.cards.map((k) => (
      <div key={k.id} style={row}>
        <div style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <b style={{ fontSize: 14 }} dir="ltr">{cardName(k)}</b>
          <span style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))' }}>
            {k.is_default ? 'ברירת מחדל · ' : ''}
            {k.exp_month && k.exp_year ? `בתוקף עד ${String(k.exp_month).padStart(2, '0')}/${String(k.exp_year).slice(-2)}` : ''}
          </span>
        </div>
      </div>
    ));
  return (
    <section style={box}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
        <h3 style={{ margin: 0, fontFamily: 'inherit', fontSize: 18, fontWeight: 700 }}>כרטיסים שמורים</h3>
        <span style={{ fontSize: 13, color: MUTED }}>ב־Stripe</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{body}</div>
      <button type="button" onClick={onLink} style={{ ...linkBtn, alignSelf: 'flex-start', fontSize: 14 }}>שליחת קישור לעדכון כרטיס ←</button>
    </section>
  );
}

// ---------- pausing payments asks for a reason (the route needs one) ----------
function PauseDialog({ open, onClose, onPause }: { open: boolean; onClose: Fn; onPause: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setReason('');
      setTried(false);
    }
  }, [open]);
  const submit = async () => {
    setTried(true);
    if (!reason.trim()) return;
    setBusy(true);
    try {
      await onPause(reason.trim());
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl">
        <DialogHeader>
          <DialogTitle>השהיית התשלומים</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">התשלומים הבאים של הרכישה לא ייגבו עד שתחדשו אותם.</p>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          סיבה
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            className="rounded-xl border bg-card px-3.5 py-2.5 text-[15px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
          />
          {tried && !reason.trim() && <span className="text-sm font-medium text-red-700 dark:text-red-400">כתבו סיבה להשהיה</span>}
        </label>
        <DialogFooter className="gap-2">
          <button type="button" onClick={onClose} className="min-h-[44px] rounded-xl border px-4 text-sm font-semibold">ביטול</button>
          <button type="button" onClick={submit} disabled={busy} className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60">
            {busy ? 'משהים…' : 'השהיה'}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
