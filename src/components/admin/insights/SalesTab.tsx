'use client';

/**
 * The "מכירות" tab of the payments screen (approved mockup "Sales tab
 * mockup"): every sale, from Keap (the old system) and IPS (the portal), by
 * year, quarter or month, with an optional split by product or by how it was
 * paid. The two sources stay apart (own colour, own total, own column); "all"
 * also shows the total of both.
 */
import { useEffect, useMemo, useState } from 'react';
import { Download, Layers, Receipt, Trophy, Wallet } from 'lucide-react';
import { KpiItem, KpiStrip, joinedBar, joinedSegment } from '@/components/admin/notifications/kit';

type Row = [0 | 1, number, number, 0 | 1, number, number, number];
interface Data {
  currency: string;
  products: [string[], string[]];
  rows: Row[];
  counts: { keapOrders: number; keapPayments: number; ipsPayments: number };
  now: number;
}
type Source = 'all' | 'keap' | 'ips';
type Grain = 'year' | 'quarter' | 'month';
type By = 'none' | 'product' | 'kind';

const HM = ['ינו', 'פבר', 'מרץ', 'אפר', 'מאי', 'יוני', 'יולי', 'אוג', 'ספט', 'אוק', 'נוב', 'דצמ'];
const KEAP = 'hsl(var(--muted-foreground) / 0.5)';
const IPS = 'hsl(var(--primary))';
const PALETTE = ['hsl(var(--primary))', '#3b78c4', '#e08a2b', '#2f9e64', '#c2457a', '#4fb3bf', '#b88a2a', '#9b7bd6'];
const OTHER = 'hsl(var(--muted-foreground) / 0.4)';
const SRC_NAME = ['Keap', 'IPS'];

const card = 'min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5';
const h2 = 'm-0 text-[17px] font-bold text-primary [font-family:inherit]';
const sub = 'mb-3 mt-0.5 text-[13px] text-muted-foreground';
const select = 'min-h-10 rounded-lg border border-border bg-card px-2.5 text-base text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary';

const Dot = ({ color }: { color: string }) => <span aria-hidden className="me-1.5 inline-block h-2.5 w-2.5 rounded-[3px] align-middle" style={{ background: color }} />;

export function SalesTab() {
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [src, setSrc] = useState<Source>('all');
  const [grain, setGrain] = useState<Grain>('year');
  const [by, setBy] = useState<By>('none');
  const [from, setFrom] = useState<number | null>(null);
  const [to, setTo] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    fetch('/api/admin/insights/sales', { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d: Data) => { if (live) setData(d); })
      .catch((e) => { if (live) setErr(String(e)); });
    return () => { live = false; };
  }, []);

  const money = useMemo(() => {
    const cur = data?.currency || 'USD';
    let f: Intl.NumberFormat | null = null;
    try { f = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0 }); } catch { f = null; }
    return (n: number) => (n < 0 ? '−' : '') + (f ? f.format(Math.abs(Math.round(n))) : `${cur} ${Math.abs(Math.round(n))}`);
  }, [data?.currency]);
  const short = (n: number) => {
    const a = Math.abs(n);
    const s = a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (a / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K' : String(Math.round(a));
    return money(0).replace(/0.*$/, '').replace('−', '') + s;
  };

  const years = useMemo(() => {
    if (!data || !data.rows.length) return [] as number[];
    let lo = Infinity, hi = -Infinity;
    for (const r of data.rows) { const y = Math.floor(r[1] / 12); if (y < lo) lo = y; if (y > hi) hi = y; }
    const out: number[] = []; for (let y = lo; y <= hi; y++) out.push(y); return out;
  }, [data]);
  const yFrom = from ?? years[0] ?? 0;
  const yTo = to ?? years[years.length - 1] ?? 0;

  const view = useMemo(() => {
    if (!data) return null;
    const showK = src !== 'ips', showI = src !== 'keap';
    const rows = data.rows.filter((r) => (r[0] === 0 ? showK : showI) && Math.floor(r[1] / 12) >= yFrom && Math.floor(r[1] / 12) <= yTo && r[1] <= data.now);
    const net = (r: Row) => r[4] - r[5];
    // Periods
    const pOf = (m: number) => (grain === 'year' ? Math.floor(m / 12) : grain === 'quarter' ? Math.floor(m / 3) : m);
    const pLabel = (p: number) => (grain === 'year' ? String(p) : grain === 'quarter' ? `Q${(p % 4) + 1} ${String(Math.floor(p / 4)).slice(2)}` : `${HM[p % 12]} ${String(Math.floor(p / 12)).slice(2)}`);
    const lo = pOf(yFrom * 12), hi = pOf(Math.min(yTo * 12 + 11, data.now));
    const periods: number[] = []; for (let p = lo; p <= hi; p++) periods.push(p);
    // Groups for a split
    const groupOf = (r: Row): string => (by === 'product' ? `${r[0]}|${r[2]}` : by === 'kind' ? `${r[0]}|k${r[3]}` : `s${r[0]}`);
    const groupLabel = (g: string) => {
      if (g.startsWith('s')) return SRC_NAME[+g.slice(1)];
      const [s, rest] = g.split('|');
      const name = rest.startsWith('k') ? (rest === 'k0' ? 'בכרטיס (אונליין)' : 'נרשם ידנית') : data.products[+s as 0 | 1][+rest];
      return src === 'all' ? `${name} · ${SRC_NAME[+s]}` : name;
    };
    const gTotals = new Map<string, number>();
    for (const r of rows) gTotals.set(groupOf(r), (gTotals.get(groupOf(r)) ?? 0) + net(r));
    let groups = [...gTotals.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
    if (by === 'none') groups = ['s0', 's1'].filter((g) => (g === 's0' ? showK : showI));
    const top = by === 'none' ? groups : groups.slice(0, 7);
    const topSet = new Set(top);
    const gKey = (r: Row) => { const g = groupOf(r); return topSet.has(g) ? g : '__other'; };
    const shownGroups = groups.length > top.length ? [...top, '__other'] : top;
    const colorOf = (g: string, i: number) => (g === 's0' ? KEAP : g === 's1' ? IPS : g === '__other' ? OTHER : PALETTE[i % PALETTE.length]);
    const cell = new Map<string, number>();
    const perSource = new Map<string, number>();
    for (const r of rows) {
      const p = pOf(r[1]);
      cell.set(`${p}|${gKey(r)}`, (cell.get(`${p}|${gKey(r)}`) ?? 0) + net(r));
      perSource.set(`${p}|${r[0]}`, (perSource.get(`${p}|${r[0]}`) ?? 0) + net(r));
    }
    const sumOf = (list: Row[], f: (r: Row) => number) => list.reduce((s, r) => s + f(r), 0);
    const keapRows = rows.filter((r) => r[0] === 0), ipsRows = rows.filter((r) => r[0] === 1);
    const total = (p: number) => (showK ? perSource.get(`${p}|0`) ?? 0 : 0) + (showI ? perSource.get(`${p}|1`) ?? 0 : 0);
    const best = periods.reduce((b, p) => (total(p) > total(b) ? p : b), periods[0] ?? 0);
    // Best sellers per source
    const rank = (source: 0 | 1) => {
      const m = new Map<number, number>();
      for (const r of rows) if (r[0] === source) m.set(r[2], (m.get(r[2]) ?? 0) + net(r));
      return [...m.entries()].filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([i, v]) => ({ name: data.products[source][i], v }));
    };
    // Month × year grid
    const heat = new Map<number, number>();
    for (const r of rows) heat.set(r[1], (heat.get(r[1]) ?? 0) + net(r));
    return {
      showK, showI, periods, pLabel, shownGroups, colorOf, groupLabel, cell, perSource, total, best,
      keap: { net: sumOf(keapRows, net), refunds: sumOf(keapRows, (r) => r[5]), count: sumOf(keapRows, (r) => r[6]) },
      ips: { net: sumOf(ipsRows, net), refunds: sumOf(ipsRows, (r) => r[5]), count: sumOf(ipsRows, (r) => r[6]) },
      rankK: rank(0), rankI: rank(1), heat,
    };
  }, [data, src, grain, by, yFrom, yTo]);

  if (err) return <div className={card}>לא הצלחנו לטעון את המכירות. נסו לרענן את הדף. ({err})</div>;
  if (!data || !view) return <div className="py-20 text-center text-muted-foreground">טוענים את כל המכירות…</div>;
  if (!data.rows.length) return <div className={card}>עוד אין מכירות להצגה.</div>;

  const v = view;
  const grainName = { year: 'שנה', quarter: 'רבעון', month: 'חודש' }[grain];
  const max = Math.max(1, ...v.periods.map((p) => v.shownGroups.reduce((s, g) => s + Math.max(0, v.cell.get(`${p}|${g}`) ?? 0), 0)));
  const few = v.periods.length <= 14;
  const labelEvery = few ? 1 : Math.ceil(v.periods.length / 12);
  const openYear = (p: number) => { if (grain !== 'year') return; setFrom(p); setTo(p); setGrain('month'); };

  // The table: periods (newest first) without a split; groups × periods with one.
  const tablePeriods = v.periods.slice(-12);
  const csvRows: (string | number)[][] = [];
  let table: React.ReactNode;
  if (by === 'none') {
    const head = ['תקופה', ...(v.showK ? ['Keap'] : []), ...(v.showI ? ['IPS'] : []), ...(src === 'all' ? ['סה״כ'] : []), 'מול התקופה שלפני'];
    csvRows.push(head);
    const body = v.periods.map((p, i) => {
      const t = v.total(p), prev = i ? v.total(v.periods[i - 1]) : 0;
      const d = i && prev > 0 ? Math.round(((t - prev) / prev) * 100) : null;
      const k = v.perSource.get(`${p}|0`) ?? 0, s = v.perSource.get(`${p}|1`) ?? 0;
      csvRows.push([v.pLabel(p), ...(v.showK ? [Math.round(k)] : []), ...(v.showI ? [Math.round(s)] : []), ...(src === 'all' ? [Math.round(t)] : []), d === null ? '' : d + '%']);
      return (
        <tr key={p} className="border-t border-border">
          <td className="px-3 py-2.5">{v.pLabel(p)}</td>
          {v.showK && <td className="px-3 py-2.5 text-muted-foreground">{money(k)}</td>}
          {v.showI && <td className="px-3 py-2.5">{s ? money(s) : '—'}</td>}
          {src === 'all' && <td className="px-3 py-2.5 font-bold">{money(t)}</td>}
          <td className={`px-3 py-2.5 ${d === null ? 'text-muted-foreground' : d >= 0 ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>{d === null ? '—' : `${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}%`}</td>
        </tr>
      );
    }).reverse();
    table = (
      <table className="w-full border-collapse text-sm tabular-nums">
        <thead><tr>{head.map((h, i) => <th key={h} className="whitespace-nowrap px-3 py-2 text-start text-[13px] font-semibold text-muted-foreground">{i > 0 && h === 'Keap' && <Dot color={KEAP} />}{i > 0 && h === 'IPS' && <Dot color={IPS} />}{h}</th>)}</tr></thead>
        <tbody>{body}</tbody>
        <tfoot><tr className="border-t-2 border-border bg-muted/50 font-bold">
          <td className="px-3 py-2.5">סה״כ</td>
          {v.showK && <td className="px-3 py-2.5">{money(v.keap.net)}</td>}
          {v.showI && <td className="px-3 py-2.5">{money(v.ips.net)}</td>}
          {src === 'all' && <td className="px-3 py-2.5">{money(v.keap.net + v.ips.net)}</td>}
          <td />
        </tr></tfoot>
      </table>
    );
  } else {
    const head = [by === 'product' ? 'מוצר' : 'אופן תשלום', ...tablePeriods.map(v.pLabel), 'סה״כ בתקופה'];
    csvRows.push(head);
    const groupTotal = (g: string) => v.periods.reduce((s, p) => s + (v.cell.get(`${p}|${g}`) ?? 0), 0);
    table = (
      <table className="w-full border-collapse text-sm tabular-nums">
        <thead><tr>{head.map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 text-start text-[13px] font-semibold text-muted-foreground">{h}</th>)}</tr></thead>
        <tbody>{v.shownGroups.map((g, i) => {
          const label = g === '__other' ? 'כל השאר' : v.groupLabel(g);
          csvRows.push([label, ...tablePeriods.map((p) => Math.round(v.cell.get(`${p}|${g}`) ?? 0)), Math.round(groupTotal(g))]);
          return (
            <tr key={g} className="border-t border-border">
              <td className="max-w-[320px] truncate px-3 py-2.5"><Dot color={v.colorOf(g, i)} />{label}</td>
              {tablePeriods.map((p) => { const x = v.cell.get(`${p}|${g}`) ?? 0; return <td key={p} className="whitespace-nowrap px-3 py-2.5">{x ? money(x) : '—'}</td>; })}
              <td className="whitespace-nowrap px-3 py-2.5 font-bold">{money(groupTotal(g))}</td>
            </tr>
          );
        })}</tbody>
      </table>
    );
  }
  const exportCsv = () => {
    const csv = '﻿' + csvRows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `sales-${src}-${grain}-${yFrom}-${yTo}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const heatYears = years.filter((y) => y >= yFrom && y <= yTo);
  const heatMax = Math.max(1, ...[...v.heat.values()]);

  return (
    <div className="flex w-full flex-col gap-3.5">
      {/* Controls */}
      <section className={card} aria-label="מה להציג">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <span className="text-[13px] font-semibold text-muted-foreground">מקור</span>
          <div role="group" aria-label="מקור" className={joinedBar}>
            {([['all', 'הכול'], ['keap', 'Keap (המערכת הקודמת)'], ['ips', 'IPS (הפורטל)']] as [Source, string][]).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={src === k} onClick={() => setSrc(k)} className={joinedSegment(src === k)}>
                {k !== 'all' && <Dot color={k === 'keap' ? KEAP : IPS} />}{l}
              </button>
            ))}
          </div>
          <span className="text-[13px] font-semibold text-muted-foreground">לפי</span>
          <div role="group" aria-label="לפי" className={joinedBar}>
            {([['year', 'שנה'], ['quarter', 'רבעון'], ['month', 'חודש']] as [Grain, string][]).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={grain === k} onClick={() => setGrain(k)} className={joinedSegment(grain === k)}>{l}</button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
            משנה
            <select id="sales_from" className={select} value={yFrom} onChange={(e) => { const y = +e.target.value; setFrom(y); if (y > yTo) setTo(y); }}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
            עד
            <select id="sales_to" className={select} value={yTo} onChange={(e) => { const y = +e.target.value; setTo(y); if (y < yFrom) setFrom(y); }}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-[13px] font-semibold text-muted-foreground">
            פילוח
            <select id="sales_by" className={select} value={by} onChange={(e) => setBy(e.target.value as By)}>
              <option value="none">בלי פילוח (Keap מול IPS)</option>
              <option value="product">לפי מוצר</option>
              <option value="kind">לפי אופן תשלום (כרטיס / ידני)</option>
            </select>
          </label>
        </div>
        <p className="m-0 mt-3 text-[13px] text-muted-foreground">
          Keap ו־IPS נשמרים בנפרד: לכל אחד צבע, סכום ועמודה משלו. ב״הכול״ רואים גם את הסה״כ של שניהם יחד. הסכומים הם מה שנכנס בפועל, אחרי החזרים.
        </p>
      </section>

      {/* Numbers */}
      <KpiStrip label="סיכום המכירות">
        <KpiItem
          icon={<Wallet />}
          label={src === 'all' ? 'סה״כ Keap + IPS' : src === 'keap' ? 'סה״כ ב־Keap' : 'סה״כ ב־IPS'}
          value={money((v.showK ? v.keap.net : 0) + (v.showI ? v.ips.net : 0))}
          subtitle={yFrom === yTo ? String(yFrom) : `${yFrom}–${yTo}`}
        />
        {v.showK && (
          <KpiItem icon={<Receipt />} tone="grey" label="Keap" value={money(v.keap.net)}
            subtitle={`${v.keap.count.toLocaleString('en-US')} תשלומים${v.keap.refunds ? ` · ${money(v.keap.refunds)} החזרים כבר הורדו` : ''}`} />
        )}
        {v.showI && (
          <KpiItem icon={<Layers />} label="IPS" value={money(v.ips.net)}
            subtitle={`${v.ips.count.toLocaleString('en-US')} תשלומים${v.ips.refunds ? ` · ${money(v.ips.refunds)} החזרים כבר הורדו` : ''}`} />
        )}
        <KpiItem icon={<Trophy />} tone="amber" label={`ה${grainName} הכי חזק${grain === 'year' ? 'ה' : ''}`} value={v.pLabel(v.best)} subtitle={money(v.total(v.best))} />
      </KpiStrip>

      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* Chart */}
        <section className={card}>
          <h2 className={h2}>מכירות לפי {grainName}</h2>
          <p className={sub}>
            {few ? 'המספר מעל כל עמודה הוא הסה״כ שלה' : 'מעבר עם העכבר על עמודה מראה את הסכום'}
            {grain === 'year' ? ' · לחיצה על שנה פותחת את החודשים שלה' : ''}
          </p>
          <div className="flex h-[240px] items-end gap-[3px] border-b border-border sm:gap-2" dir="ltr">
            {v.periods.map((p) => {
              const segs = v.shownGroups.map((g, i) => ({ g, v: Math.max(0, v.cell.get(`${p}|${g}`) ?? 0), c: v.colorOf(g, i) })).filter((x) => x.v > 0);
              const t = segs.reduce((s, x) => s + x.v, 0);
              const tip = `${v.pLabel(p)}: ${segs.map((x) => `${x.g === '__other' ? 'כל השאר' : v.groupLabel(x.g)} ${money(x.v)}`).join(' · ') || money(0)}`;
              return (
                <button key={p} type="button" title={tip} aria-label={tip} onClick={() => openYear(p)}
                  className={`flex h-full min-w-0 flex-1 flex-col justify-end border-0 bg-transparent p-0 ${grain === 'year' ? 'cursor-pointer' : 'cursor-default'} focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary`}>
                  {few && <span className="mb-1 block truncate text-center text-[11px] tabular-nums text-muted-foreground">{t ? short(t) : ''}</span>}
                  <span className="flex flex-col-reverse overflow-hidden rounded-t" style={{ height: `${(t / max) * 200}px` }}>
                    {segs.map((x) => <span key={x.g} className="block w-full" style={{ height: `${(x.v / t) * 100}%`, background: x.c }} />)}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-1.5 flex gap-[3px] sm:gap-2" dir="ltr">
            {v.periods.map((p, i) => <span key={p} className="min-w-0 flex-1 truncate text-center text-[11px] text-muted-foreground">{i % labelEvery === 0 ? v.pLabel(p) : ''}</span>)}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {v.shownGroups.map((g, i) => <span key={g} className="max-w-full truncate"><Dot color={v.colorOf(g, i)} />{g === '__other' ? 'כל השאר' : v.groupLabel(g)}</span>)}
          </div>
        </section>

        {/* Best sellers, one list per source */}
        <section className={card}>
          <h2 className={h2}>מה נמכר הכי הרבה</h2>
          <p className={sub}>{yFrom === yTo ? yFrom : `${yFrom}–${yTo}`} · כל מקור ברשימה משלו, כי המוצרים שונים</p>
          {([[0, v.rankK, v.showK, KEAP], [1, v.rankI, v.showI, IPS]] as const).map(([s, list, on, color]) => (
            <div key={s} className="mb-4 last:mb-0">
              <p className="m-0 mb-1.5 text-[13px] font-semibold text-muted-foreground"><Dot color={color} />{SRC_NAME[s]}</p>
              {!on ? <p className="m-0 text-[13px] text-muted-foreground">מוסתר: נבחר מקור אחר</p>
                : !list.length ? <p className="m-0 text-[13px] text-muted-foreground">אין מכירות בשנים האלה</p>
                : <div className="grid gap-2">{list.map((x) => (
                  <div key={x.name} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-1 text-sm">
                    <span className="truncate">{x.name}</span><b className="tabular-nums">{money(x.v)}</b>
                    <span className="col-span-2 block h-[7px] rounded" style={{ width: `${Math.max(2, (x.v / list[0].v) * 100)}%`, background: color }} />
                  </div>
                ))}</div>}
            </div>
          ))}
        </section>
      </div>

      {/* Table */}
      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className={h2}>הטבלה</h2>
            <p className={sub}>{by === 'none' ? 'כל שורה היא תקופה, החדשה למעלה' : `כל שורה היא ${by === 'product' ? 'מוצר' : 'אופן תשלום'}${v.periods.length > 12 ? ' · 12 התקופות האחרונות, והסה״כ של כל התקופה' : ''}`}</p>
          </div>
          <button type="button" onClick={exportCsv} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-sm font-semibold hover:bg-muted">
            <Download className="h-4 w-4" aria-hidden />ייצוא לאקסל
          </button>
        </div>
        <div className="overflow-x-auto">{table}</div>
      </section>

      {/* Month × year */}
      <section className={card}>
        <h2 className={h2}>חודש מול שנה</h2>
        <p className={sub}>כמה נכנס בכל חודש, בכל שנה · כהה יותר = יותר כסף · עוזר לראות עונתיות</p>
        <div className="overflow-x-auto">
          <div className="grid min-w-[560px] gap-[3px] text-[12px] tabular-nums" style={{ gridTemplateColumns: '52px repeat(12, minmax(0, 1fr))' }}>
            <span />
            {HM.map((m) => <span key={m} className="py-1 text-center text-muted-foreground">{m}</span>)}
            {heatYears.map((y) => [
              <span key={y} className="py-1.5 text-muted-foreground">{y}</span>,
              ...HM.map((m, i) => {
                const key = y * 12 + i, x = v.heat.get(key) ?? 0, a = Math.max(0, x) / heatMax, future = key > data.now;
                return (
                  <span key={key} title={`${m} ${y}: ${money(x)}`} className="rounded-[5px] px-0.5 py-1.5 text-center"
                    style={{ background: future ? 'transparent' : `hsl(var(--primary) / ${(0.06 + a * 0.84).toFixed(2)})`, color: a > 0.5 ? 'hsl(var(--primary-foreground))' : undefined }}>
                    {future ? '' : short(x).replace(/^[^\d−]+/, '')}
                  </span>
                );
              }),
            ])}
          </div>
        </div>
      </section>
    </div>
  );
}
