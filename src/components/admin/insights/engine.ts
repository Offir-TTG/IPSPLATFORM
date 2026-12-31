// @ts-nocheck

var DATA_URL = '/api/admin/insights';
var EPOCH = Date.UTC(2018, 0, 1), DAY = 86400000;
var HM = ['ינו', 'פבר', 'מרץ', 'אפר', 'מאי', 'יוני', 'יולי', 'אוג', 'ספט', 'אוק', 'נוב', 'דצמ'];
var COLORS = ['hsl(var(--primary))', '#3b78c4', '#e08a2b', '#2f9e64', '#c2457a', '#7d8b99', '#9b7bd6', '#b88a2a', '#4fb3bf'];
var TYPE_HE = { club: 'מועדון', program: 'תוכנית', course: 'קורס', coaching: 'ליווי', consult: 'ייעוץ', lecture: 'הרצאה', workshop: 'סדנה' };
var PLAN_HE = ['תשלום אחד', 'בתשלומים', 'מנוי חודשי', 'לפי מפגש'];
var STATUS_HE = ['פעיל', 'הסתיים', 'בוטל', 'מושהה'];

var CUR = 'USD';
function money(n) { var v = Math.round(n || 0), t; try { t = new Intl.NumberFormat('en-US', { style: 'currency', currency: CUR, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(Math.abs(v)); } catch (e) { t = String(Math.abs(v)); } return (v < 0 ? '−' : '') + t; }
/** '3 תשלומים', 'תשלום אחד' (one), or the 'none' words for 0. */
function cnt(n, one, many, none) { return n === 0 && none ? none : n === 1 ? one : n + ' ' + many; }
/** The same date next month (or its last day): the coming month, so a monthly renewal on today's date is in it. */
function monthAhead(day) { var x = new Date(EPOCH + day * DAY), y = x.getUTCFullYear(), m = x.getUTCMonth() + 1; return Math.min(dayOf(y, m, x.getUTCDate()), dayOf(y, m + 1, 1) - 1); }
/** Money with cents, for Stripe fees ($1.14). */
function money2(n) { var v = Math.round((n || 0) * 100) / 100, s; try { s = new Intl.NumberFormat('en-US', { style: 'currency', currency: CUR, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(v)); } catch (e) { s = Math.abs(v).toFixed(2); } return (v < 0 ? '−' : '') + s; }
/** Stripe's fees on some payments, and whether any fee is known at all. */
function fees(list) { var f = 0, known = false; for (var i = 0; i < list.length; i++) { f += list[i].fee; if (list[i].feeKnown) known = true; } return { fee: f, known: known }; }
/** "עמלות Stripe $1.14 · נשאר $27.86", or '' when no fee is known yet. */
function feeLine(list) { var x = fees(list); if (!x.known) return ''; var net = sum(list, function (p) { return p.net; }); return 'עמלות Stripe ' + money2(x.fee) + ' · נשאר ' + money2(net - x.fee); }
/** How many payments, leaving out the rows that are only a later refund. */
function payCount(list) { var n = 0; for (var i = 0; i < list.length; i++) if (!list[i].refundOnly) n++; return n; }
function int(n) { return Math.round(n || 0).toLocaleString('en-US'); }
function pct(a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; }
function mOf(day) { var t = new Date(EPOCH + day * DAY); return t.getUTCFullYear() * 12 + t.getUTCMonth(); }
function mLabel(mi) { return HM[mi % 12] + ' ' + String(Math.floor(mi / 12)).slice(2); }
function dLabel(day) { var t = new Date(EPOCH + day * DAY); return t.getUTCDate() + '.' + (t.getUTCMonth() + 1) + '.' + String(t.getUTCFullYear()).slice(2); }
function dayOf(y, m, d) { return Math.floor((Date.UTC(y, m, d) - EPOCH) / DAY); }
function pick(arr, k) { for (var i = 0; i < arr.length; i++) if (arr[i][0] === k) return arr[i][1]; return ''; }
function sum(list, f) { var s = 0; for (var i = 0; i < list.length; i++) s += f(list[i]); return s; }
function groupBy(list, f) { var m = {}; for (var i = 0; i < list.length; i++) { var k = f(list[i]); (m[k] = m[k] || []).push(list[i]); } return m; }

var BTN = function (primary) { return 'min-height: 38px; padding: 0 12px; border-radius: 9px; border: ' + (primary ? '0' : '1px solid hsl(var(--border))') + '; background: ' + (primary ? 'hsl(var(--primary))' : 'hsl(var(--card))') + '; color: ' + (primary ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground))') + '; font-weight: ' + (primary ? '700' : '600') + '; font-size: 13px; font-family: inherit; cursor: pointer; white-space: nowrap;'; };
var PILL = function (on) { return 'min-height: 36px; padding: 0 12px; border-radius: 999px; border: 1px solid ' + (on ? 'hsl(var(--primary))' : 'hsl(var(--border))') + '; background: ' + (on ? 'hsl(var(--primary))' : 'hsl(var(--card))') + '; color: ' + (on ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground))') + '; font-weight: ' + (on ? '600' : '500') + '; font-size: 13px; font-family: inherit; cursor: pointer;'; };
var TONES = { green: ['var(--ins-green-bg)', 'var(--ins-green)'], purple: ['hsl(var(--primary) / 0.1)', 'hsl(var(--primary))'], orange: ['var(--ins-orange-bg)', 'var(--ins-orange)'], red: ['var(--ins-red-bg)', 'var(--ins-red)'], gray: ['hsl(var(--muted))', 'hsl(var(--muted-foreground))'], white: ['hsl(var(--card))', 'hsl(var(--muted-foreground))'] };

export class InsightsEngine {
  constructor(props) {
    this.props = props || {}; this.onChange = null; this.onAction = null;
    this.state = { d: null, err: null, tab: 'today', period: '12m', toast: '', menu: null,
      measure: 'net', by: 'product', grain: 'month', filters: [], drill: null, sel: {},
      product: null, segment: null, q: null, wiPrice: null, wiLeave: 5, client: null, search: '', clientPage: 0, move: null, enrSel: null };
  }
  componentDidMount() {
    var self = this;
    fetch(DATA_URL, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (raw) { self.setState({ d: self.prep(raw) }); }).catch(function (e) { self.setState({ err: String(e) }); });
  }
  reload() { this._facts = null; this.componentDidMount(); }
  prep(raw) {
    var P = raw.products.map(function (p, i) { return { i: i, name: p[0], type: p[1], price: p[2] }; });
    var C = raw.clients.map(function (c, i) { return { i: i, name: c[0], city: c[1], src: c[2], camp: c[3], first: c[4], exp: c[5], life: 0, fees: 0, last: -1, enr: [] }; });
    var E = raw.enrollments.map(function (e, i) { var p = P[e[1]]; var o = { i: i, c: e[0], p: e[1], start: e[2], status: e[3], end: e[4], plan: e[5], coach: e[6], total: e[7], type: p.type, pays: [], att: [], fails: [], next: [] }; C[e[0]].enr.push(o); return o; });
    var PAY = raw.payments.map(function (x, xi) { var e = E[x[1]], c = C[e.c]; var o = { i: xi, day: x[0], mi: mOf(x[0]), e: e, c: c, amt: x[2], ref: x[3], net: x[2] - x[3], method: x[4], fee: x[5] == null ? 0 : Number(x[5]) || 0, feeKnown: x[5] != null, refundOnly: x[6] === 1 }; o.kept = o.net - o.fee; e.pays.push(o); c.life += o.net; c.fees += o.fee; if (o.day > c.last) c.last = o.day; return o; });
    var FAIL = raw.failures.map(function (x, xi) { var o = { i: xi, day: x[0], e: E[x[1]], amt: x[2], rec: x[3], tries: x[4] || 0, reason: x[5] || '' }; E[x[1]].fails.push(o); return o; });
    var SCH = raw.schedules.map(function (x, xi) { var o = { i: xi, day: x[0], e: E[x[1]], amt: x[2], st: x[3] }; E[x[1]].next.push(o); return o; });
    // Subscription renewals still to come (projected, no payment row yet): counted in what's expected.
    var REN = (raw.renewals || []).map(function (x) { return { day: x[0], e: E[x[1]], amt: x[2], st: 0, projected: true }; });
    var EXP = SCH.filter(function (s) { return s.st === 0; }).concat(REN);
    var SES = raw.sessions.map(function (x) { return { day: x[0], e: E[x[1]], coach: x[2], st: x[3], charged: x[4] }; });
    raw.attendance.forEach(function (a) { E[a[0]].att.push({ mi: a[1], att: a[2], off: a[3] }); });
    var FUN = raw.funnel.map(function (f) { return { mi: f[0], p: f[1], s: f[2], visits: f[3], started: f[4] }; });
    var DIS = raw.disputes.map(function (x) { return { day: x[0], e: E[x[1]], amt: x[2], st: x[3], due: x[4] === undefined ? -1 : x[4], reason: x[5] || '', sent: !!x[6] }; });
    CUR = raw.currency || 'USD';
    var ids = raw.ids || {};
    P.forEach(function (p, i) { p.id = (ids.products || [])[i] || ''; });
    C.forEach(function (c, i) { c.id = (ids.clients || [])[i] || ''; c.email = (ids.clientEmails || [])[i] || ''; });
    E.forEach(function (e, i) { e.id = (ids.enrollments || [])[i] || ''; });
    PAY.forEach(function (p, i) { p.id = (ids.payments || [])[i] || ''; p.refundId = (ids.refunds || [])[i] || ''; p.intent = (ids.intents || [])[i] || ''; });
    FAIL.forEach(function (x, i) { x.id = (ids.failures || [])[i] || ''; });
    SCH.forEach(function (x, i) { x.id = (ids.schedules || [])[i] || ''; });
    DIS.forEach(function (x, i) { x.id = (ids.disputes || [])[i] || ''; x.stripeId = (ids.disputeStripe || [])[i] || ''; });
    // what the platform does not record yet (attendance, card expiry) stays out of view
    return { hasAtt: raw.attendance.length > 0, hasExp: !!raw.cardExpiry, sample: !!raw.sample, today: raw.today, P: P, C: C, E: E, PAY: PAY, FAIL: FAIL, SCH: SCH, REN: REN, EXP: EXP, SES: SES, FUN: FUN, DIS: DIS, coaches: raw.coaches, sources: raw.sources, campaigns: raw.campaigns, cities: raw.cities };
  }
  setState(p) { this.state = Object.assign({}, this.state, p); if (this.onChange) this.onChange(); }
  toast(msg) { var self = this; this.setState({ toast: msg }); clearTimeout(this._t); this._t = setTimeout(function () { self.setState({ toast: '' }); }, 3400); }
  range(d) {
    var t = d.today, now = new Date(EPOCH + t * DAY), y = now.getUTCFullYear(), m = now.getUTCMonth(), s;
    var p = this.state.period;
    if (p === 'month') s = dayOf(y, m, 1);
    else if (p === '90d') s = t - 89;
    else if (p === '12m') s = dayOf(y, m - 11, 1);
    else if (p === 'ytd') s = dayOf(y, 0, 1);
    else s = dayOf(2025, 0, 1);
    var len = t - s + 1;
    return { s: s, e: t, ps: s - len, pe: s - 1, label: pick(PERIODS_DEF, p) };
  }

  // ---------- shared building blocks ----------
  card(o) {
    var span = o.span || 'full';
    var basis = span === 'full' ? '100%' : span === 'wide' ? '999 1 600px' : span === 'half' ? '1 1 440px' : '1 1 340px';
    var box = 'flex: ' + (span === 'full' ? '1 1 100%' : basis) + '; min-width: 0; box-sizing: border-box; background: hsl(var(--card)); border: ' + (o.strong ? '1.5px solid hsl(var(--foreground))' : '1px solid hsl(var(--border))') + '; border-radius: 18px; padding: 16px; display: flex; flex-direction: column; gap: 12px;' + (o.sticky ? ' position: sticky; top: 88px;' : '') + (o.stretch ? ' align-self: stretch;' : '');
    var base = { box: box, title: o.title || '', sub: o.sub || '', hasHead: !!(o.title || o.sub), isText: false, isKpis: false, isBars: false, isMeters: false, isTable: false, isList: false, isSentence: false, isAsk: false, isDrill: false, isSearch: false, hasMore: false };
    if (Array.isArray(o.body)) { base.parts = o.body.map(function (b) { return Object.assign({ isText: false, isKpis: false, isBars: false, isMeters: false, isTable: false, isList: false, isSentence: false, isAsk: false, isDrill: false, isSearch: false, isPills: false, hasMore: false }, b); }); return base; }
    return Object.assign(base, o.body);
  }
  kpis(items) {
    var self = this;
    return { isKpis: true, items: items.filter(Boolean).map(function (k) {
      var t = TONES[k.tone || 'white'];
      return { label: k.label, value: k.value, note: k.note || '', labelColor: t[1], noteStyle: 'font-size: 13px; color: ' + (k.noteColor || 'hsl(var(--muted-foreground))') + '; font-weight: ' + (k.noteColor ? '600' : '500') + ';',
        pick: k.pick || function () {}, style: 'display: flex; flex-direction: column; gap: 3px; align-items: flex-start; text-align: start; padding: 12px 14px; border-radius: 14px; border: ' + (k.tone ? '0' : '1px solid hsl(var(--border))') + '; background: ' + t[0] + '; cursor: ' + (k.pick ? 'pointer' : 'default') + '; font-family: inherit; color: hsl(var(--foreground));' };
    }) };
  }
  bars(series, opts) {
    // series: [{label, tip, segs:[{v, color}], pick}]
    opts = opts || {};
    var max = 1; series.forEach(function (b) { var t = sum(b.segs, function (s) { return s.v; }); if (t > max) max = t; });
    return { isBars: true, h: opts.h || 190, legend: opts.legend || [], bars: series.map(function (b) {
      return { label: b.label, tip: b.tip, pick: b.pick || function () {}, style: 'flex: 1 1 0; min-width: 0; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; padding: 0; border: 0; background: transparent; cursor: ' + (b.pick ? 'pointer' : 'default') + '; border-radius: 4px 4px 0 0; overflow: hidden;' + (b.on ? ' outline: 2px solid hsl(var(--foreground)); outline-offset: 2px;' : ''),
        segs: b.segs.slice().reverse().filter(function (s) { return s.v > 0; }).map(function (s) { return { style: 'display: block; width: 100%; height: ' + (s.v / max * 100).toFixed(2) + '%; background: ' + s.color + ';' }; }) };
    }) };
  }
  meters(items, color) {
    var max = 1; items.forEach(function (i) { if (i.v > max) max = i.v; });
    return { isMeters: true, items: items.map(function (i) { return { name: i.name, value: i.value, pick: i.pick || function () {}, bar: 'display: block; height: 100%; width: ' + Math.max(2, i.v / max * 100).toFixed(1) + '%; background: ' + (i.color || color || 'hsl(var(--primary))') + ';' }; }) };
  }
  table(head, rows) {
    return { isTable: true,
      head: head.map(function (h, i) { return { label: h, style: 'padding: 10px ' + (i === 0 ? '20px' : '10px') + '; text-align: start; font-size: 13px; font-weight: 600; white-space: nowrap;' }; }),
      rows: rows.map(function (r) { return { style: 'border-top: 1px solid hsl(var(--border));' + (r.hl ? ' background: ' + r.hl + ';' : '') + (r.foot ? ' background: hsl(var(--muted) / 0.5); font-weight: 700; border-top: 2px solid hsl(var(--border));' : ''), cells: r.cells.map(function (x, i) {
        var o = typeof x === 'object' ? x : { text: x };
        var td = 'padding: ' + (o.pick ? '6px' : '12px') + ' ' + (i === 0 ? (o.pick ? '12px' : '20px') : '10px') + '; text-align: start; white-space: nowrap;' + (i === 0 ? ' max-width: 300px; overflow: hidden; text-overflow: ellipsis;' : '');
        var color = o.color ? ' color: ' + o.color + ';' : '';
        var style = o.pick ? 'min-height: 30px; padding: 3px 8px; border: 0; border-radius: 8px; background: ' + (o.on ? 'hsl(var(--primary))' : 'transparent') + '; color: ' + (o.on ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground))') + '; font-weight: ' + (i === 0 || o.bold ? '600' : '400') + '; font-size: 14px; font-family: inherit; font-variant-numeric: tabular-nums; cursor: pointer; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis;' : 'font-weight: ' + (o.bold ? '600' : '400') + ';' + color;
        return { text: o.text, td: td, style: style, btn: !!o.pick, txt: !o.pick, pick: o.pick || function () {} };
      }) }; }) };
  }
  list(items, more, morePick) {
    return { isList: true, hasMore: !!more, more: more || '', morePick: morePick || function () {}, items: items.map(function (i) {
      var t = TONES[i.tone || 'gray'];
      return { title: i.title, sub: i.sub || '', value: i.value || '', box: 'display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 13px; background: ' + t[0] + ';',
        actions: (i.actions || []).filter(Boolean).map(function (a, n, all) { return { label: a.label, pick: a.pick, style: BTN(n === (all.length - 1)) }; }) };
    }) };
  }
  text(lines) {
    return { isText: true, lines: lines.map(function (l) { return { parts: l.map(function (p) { var o = typeof p === 'string' ? { text: p } : p; return { text: o.text, link: !!o.pick, plain: !o.pick, pick: o.pick || function () {}, style: o.b ? 'font-weight: 700; color: ' + (o.color || 'hsl(var(--foreground))') + ';' : (o.color ? 'color: ' + o.color + '; font-weight: 600;' : '') }; }) }; }) };
  }
  schAct(type, rec, d) { return { type: type, scheduleId: rec.id, enrollmentId: rec.e.id, amount: rec.amt, userName: d.C[rec.e.c].name, productName: d.P[rec.e.p].name, userId: d.C[rec.e.c].id }; }
  pills(items) { return { isPills: true, pills: items.map(function (p) { return { label: p.label, count: p.count, on: !!p.on, pick: p.pick, style: PILL(p.on) }; }) }; }
  // One dispute, in words and with its actions (what the Disputes page did).
  disputeItem(d, x) {
    var self = this, t = d.today;
    var late = x.st === 0 && x.due >= 0 && x.due < t;
    var canSend = x.st === 0 && !x.sent && !late;
    var state = x.st === 0 ? (x.sent ? 'ההוכחות נשלחו, הבנק בודק' : late ? 'המועד לשליחת הוכחות עבר' : 'צריך לשלוח הוכחות' + (x.due >= 0 ? ' עד ' + dLabel(x.due) + ' (' + Math.max(0, x.due - t) + ' ימים)' : '')) : ['', 'זכינו', 'הפסדנו', 'הבנק בודק', 'נסגר'][x.st];
    var acts = [];
    if (x.stripeId) acts.push({ label: 'פתיחה ב־Stripe', pick: self.doAct('פתיחה ב־Stripe', { type: 'stripeDispute', id: x.stripeId }) });
    if (canSend) acts.push({ label: 'שליחת הוכחות', pick: self.doAct('שליחת הוכחות', { type: 'dispute', disputeId: x.id }) });
    return { tone: x.st === 0 && !x.sent ? 'red' : 'gray', title: d.C[x.e.c].name + ' · ' + money(x.amt), sub: state + ' · ' + d.P[x.e.p].name + (x.reason ? ' · סיבה: ' + x.reason : '') + ' · נפתחה ' + dLabel(x.day), actions: acts };
  }
  // Every money movement of every client (the old Planned and Done lists), with search and filters.
  allPayments(d, r) {
    var self = this, st = this.state, t = d.today;
    var f = st.allSt || 'all', q = (st.allQ || '').trim().toLowerCase();
    var inR = function (day) { return day >= r.s && day <= r.e; };
    var ev = [];
    d.PAY.forEach(function (p) { if (!inR(p.day)) return; if (!p.refundOnly) ev.push({ t: 'pay', k: 'paid', i: p.i, day: p.day, e: p.e, kind: 'תשלום', amt: p.amt, note: (p.method ? 'ידני' : 'כרטיס') + (p.ref ? ' · הוחזרו ' + money(p.ref) : ''), color: 'var(--ins-green)' }); if (p.ref) ev.push({ t: 'refund', k: 'refund', i: p.i, day: p.day, e: p.e, kind: 'החזר', amt: -p.ref, note: 'הוחזר ללקוח', color: 'hsl(var(--muted-foreground))' }); });
    d.FAIL.forEach(function (x) { if (!inR(x.day) && x.rec >= 0) return; ev.push({ t: 'fail', k: 'failed', i: x.i, day: x.day, e: x.e, kind: 'נכשל', amt: x.amt, note: x.rec >= 0 ? 'נגבה ב־' + dLabel(x.rec) : 'עדיין פתוח' + (x.reason ? ' · ' + x.reason : ''), color: x.rec >= 0 ? 'var(--ins-orange)' : 'var(--ins-red)' }); });
    d.SCH.forEach(function (x) { ev.push({ t: 'sch', k: ['planned', 'late', 'paused', 'planned'][x.st], i: x.i, day: x.day, e: x.e, kind: ['מתוכנן', 'באיחור', 'מושהה', 'בעיבוד'][x.st], amt: x.amt, note: x.st === 1 ? Math.max(1, t - x.day) + ' ימים' : x.st === 3 ? 'מתעדכן בעוד כמה שניות' : x.st === 2 ? 'התשלומים מושהים' : 'ייגבה אוטומטית', color: ['hsl(var(--primary))', 'var(--ins-red)', 'hsl(var(--muted-foreground))', '#3b78c4'][x.st] }); });
    var count = {}; ev.forEach(function (x) { count[x.k] = (count[x.k] || 0) + 1; });
    var match = ev.filter(function (x) {
      if (f !== 'all' && x.k !== f) return false;
      if (!q) return true;
      var c = d.C[x.e.c];
      return (c.name + ' ' + c.email + ' ' + d.P[x.e.p].name).toLowerCase().indexOf(q) >= 0;
    });
    // Late and failed first, then the newest; planned soonest first.
    match.sort(function (a, b) { if (f === 'planned') return a.day - b.day; return b.day - a.day; });
    var n = st.allN || 50;
    var F = [['all', 'הכול'], ['late', 'באיחור'], ['failed', 'נכשל'], ['planned', 'מתוכנן'], ['paid', 'שולם'], ['refund', 'הוחזר'], ['paused', 'מושהה']];
    var parts = [
      { isSearch: true, value: st.allQ || '', placeholder: 'חיפוש לפי שם, מייל או מוצר', onSearch: function (e) { self.setState({ allQ: e && e.target ? e.target.value : '', allN: 50 }); } },
      this.pills(F.filter(function (x) { return x[0] === 'all' || count[x[0]] || f === x[0]; }).map(function (x) { return { label: x[1], count: int(x[0] === 'all' ? ev.length : count[x[0]] || 0), on: f === x[0], pick: function () { self.setState({ allSt: x[0], allN: 50 }); } }; })),
      this.table(['תאריך', 'לקוח', 'מוצר', 'מה', 'סכום', 'פרטים'], match.slice(0, n).map(function (x) {
        var open = function () { self.setState({ client: x.e.c, move: { t: x.t, i: x.i }, enrSel: null }); };
        return { cells: [{ text: dLabel(x.day) + ' ←', pick: open }, d.C[x.e.c].name, d.P[x.e.p].name.slice(0, 30), { text: x.kind, color: x.color, bold: true }, { text: money(x.amt), bold: true }, x.note] };
      }))
    ];
    if (!match.length) parts.push(this.list([{ tone: 'gray', title: 'אין תשלומים שמתאימים', sub: 'נסו חיפוש אחר או סינון אחר' }]));
    if (match.length > n) parts.push(this.list([], 'עוד ' + Math.min(50, match.length - n) + ' ←', function () { self.setState({ allN: n + 50 }); }));
    return this.card({ title: 'כל התשלומים', sub: int(match.length) + ' תנועות · תשלומים, החזרים וחיובים שנכשלו ב' + r.label + ', וכל המתוכננים · לחיצה על שורה פותחת את הפעולות', body: parts });
  }
  doAct(label, act) { var self = this; return function () { if (act && self.onAction) self.onAction(act); else self.toast('בקרוב: ' + label); }; }

  // ---------- derived facts ----------
  /** How much of what's charged really arrives, from the last 6 months: charges
   *  that went through vs. declines never collected. Fewer than 10 charges is
   *  too little to judge, so nothing is taken off (rate 1, known false). */
  successRate(d) {
    var t = d.today;
    var ok = payCount(d.PAY.filter(function (p) { return p.day >= t - 182 && p.day <= t; }));
    var lost = d.FAIL.filter(function (f) { return f.rec < 0 && f.day >= t - 182 && f.day <= t; }).length;
    var n = ok + lost;
    return n < 10 ? { rate: 1, known: false, n: n } : { rate: ok / n, known: true, n: n };
  }
  facts(d) {
    if (this._facts && this._facts.d === d) return this._facts;
    var t = d.today;
    var activeClub = d.E.filter(function (e) { return e.type === 'club' && (e.status === 0 || e.status === 3); });
    var lastAtt = function (e) { var a = e.att.slice(-2); var off = sum(a, function (x) { return x.off; }); return off ? sum(a, function (x) { return x.att; }) / off : 1; };
    var openFails = d.FAIL.filter(function (f) { return f.rec < 0; });
    var overdue = d.SCH.filter(function (s) { return s.st === 1; });
    var upcoming = d.SCH.filter(function (s) { return s.st === 0 && s.day > t && s.day <= t + 90; });
    var expiring = d.C.filter(function (c) { return c.exp >= t && c.exp <= t + 45 && c.enr.some(function (e) { return (e.status === 0 || e.status === 3) && e.next.length; }); });
    var risk = activeClub.filter(function (e) { return lastAtt(e) < 0.4; });
    var f = { d: d, activeClub: activeClub, lastAtt: lastAtt, openFails: openFails, overdue: overdue, upcoming: upcoming, expiring: expiring, risk: risk };
    this._facts = f; return f;
  }
  segments(d) {
    var t = d.today;
    var seg = { new: [], active: [], risk: [], sleeping: [], lost: [] };
    var F = this.facts(d);
    var riskSet = {}; F.risk.forEach(function (e) { riskSet[e.c] = 1; }); F.openFails.forEach(function (f) { riskSet[f.e.c] = 1; }); F.expiring.forEach(function (c) { riskSet[c.i] = 1; });
    d.C.forEach(function (c) {
      var active = c.enr.some(function (e) { return e.status === 0 || e.status === 3; });
      if (c.first >= t - 30) seg.new.push(c);
      else if (riskSet[c.i]) seg.risk.push(c);
      else if (active || c.last >= t - 60) seg.active.push(c);
      else if (c.last >= t - 180) seg.sleeping.push(c);
      else seg.lost.push(c);
    });
    return seg;
  }

  // ---------- modules ----------
  today(d, r, go) {
    var self = this, t = d.today, F = this.facts(d);
    var now = new Date(EPOCH + t * DAY), mi = mOf(t), monthEnd = dayOf(now.getUTCFullYear(), now.getUTCMonth() + 1, 1) - 1;
    var inMonth = d.PAY.filter(function (p) { return p.mi === mi; });
    var lastMonthSame = d.PAY.filter(function (p) { return p.mi === mi - 1 && new Date(EPOCH + p.day * DAY).getUTCDate() <= now.getUTCDate(); });
    var expected = d.EXP.filter(function (s) { return s.day >= t && s.day <= monthEnd; });
    var ovAmt = sum(F.overdue, function (s) { return s.amt; }) + sum(F.openFails, function (f) { return f.amt; });
    var yesterday = d.PAY.filter(function (p) { return p.day === t - 1; });
    var todayDue = d.EXP.filter(function (s) { return s.day === t + 1; });
    var monthFails = d.FAIL.filter(function (f) { return mOf(f.day) === mi || mOf(f.day) === mi - 1; });
    var recovered = monthFails.filter(function (f) { return f.rec >= 0; });
    var next30 = d.EXP.filter(function (s) { return s.day >= t && s.day <= monthAhead(t); });
    var rate = this.successRate(d);
    var realistic = sum(next30, function (s) { return s.amt; }) * rate.rate;
    var mtd = sum(inMonth, function (p) { return p.net; }), lmtd = sum(lastMonthSame, function (p) { return p.net; });
    var cards = [];
    cards.push(this.card({ title: 'סיכום הבוקר', sub: dLabel(t), body: this.text([
      (payCount(yesterday) ? ['אתמול נכנסו ', { text: money(sum(yesterday, function (p) { return p.net; })), b: true }, ' מ' + cnt(payCount(yesterday), 'תשלום אחד', 'תשלומים') + (fees(yesterday).known ? ' (עמלות Stripe ' + money2(fees(yesterday).fee) + ')' : '') + '. '] : ['אתמול לא נכנסו תשלומים. ']).concat(todayDue.length ? ['מחר ייגבו אוטומטית ', { text: money(sum(todayDue, function (s) { return s.amt; })), b: true }, ' מ' + cnt(todayDue.length, 'לקוח אחד', 'לקוחות') + '.'] : ['מחר לא מתוכננים חיובים אוטומטיים.']),
      lmtd ? ['מתחילת החודש נכנסו ', { text: money(mtd), b: true }, ', ', { text: (mtd >= lmtd ? '▲ ' : '▼ ') + pct(Math.abs(mtd - lmtd), lmtd), color: mtd >= lmtd ? 'var(--ins-green)' : 'var(--ins-red)' }, ' לעומת ' + money(lmtd) + ' באותם ימים בחודש שעבר.' + (fees(inMonth).known ? ' אחרי עמלות Stripe נשארו ' + money2(mtd - fees(inMonth).fee) + '.' : '')] : ['מתחילת החודש נכנסו ', { text: money(mtd), b: true }, '. ' + (fees(inMonth).known ? 'אחרי עמלות Stripe נשארו ' + money2(mtd - fees(inMonth).fee) + '. ' : '') + 'באותם ימים בחודש שעבר לא נכנס כסף, אז אין עם מה להשוות.'],
      (function () { var w = []; if (F.openFails.length) w.push({ text: F.openFails.length + ' חיובים שנכשלו', pick: go('collect') }); if (F.overdue.length) w.push({ text: F.overdue.length + ' תשלומים באיחור', pick: go('collect') }); if (d.hasAtt && F.risk.length) w.push({ text: F.risk.length + ' חברי מועדון שהפסיקו להגיע', pick: go('clients', { segment: 'risk' }) }); if (d.hasExp && F.expiring.length) w.push({ text: F.expiring.length + ' כרטיסים שפגים בקרוב', pick: go('collect') }); if (!w.length) return ['אין כרגע חיובים שנכשלו או תשלומים באיחור.']; var out = ['מחכים לך: ']; w.forEach(function (x, i) { if (i) out.push(i === w.length - 1 ? ' ו־' : ', '); out.push(x); }); out.push('.'); return out; })()
    ]) }));
    cards.push(this.card({ body: this.kpis([
      { label: 'נכנס החודש', value: money(mtd), note: cnt(payCount(inMonth), 'תשלום אחד', 'תשלומים', 'אין תשלומים עדיין') + ' · אחרי החזרים' + (fees(inMonth).known ? ' · ' + feeLine(inMonth) : ''), tone: 'green', pick: go('explore', { measure: 'net', by: 'type' }) },
      // Stripe's fees this month: share of what came in, and last month's.
      (function () { var fm = fees(inMonth), lm = d.PAY.filter(function (p) { return p.mi === mi - 1; }), fl = fees(lm); return { label: 'עמלות Stripe החודש', value: fm.known ? money2(fm.fee) : '—', note: fm.known ? (mtd ? Math.round(fm.fee / mtd * 1000) / 10 + '% מההכנסה' : '') + (fl.known ? ' · בחודש שעבר ' + money2(fl.fee) : '') : 'עוד אין עמלות ידועות החודש', tone: 'gray', pick: go('explore', { measure: 'fees', by: 'type' }) }; })(),
      { label: 'צפוי עד סוף החודש', value: money(sum(expected, function (s) { return s.amt; })), note: cnt(expected.length, 'חיוב אחד מתוכנן', 'חיובים מתוכננים', 'אין חיובים מתוכננים עד סוף החודש'), tone: 'purple', pick: go('collect') },
      { label: 'באיחור / נכשל', value: money(ovAmt), note: cnt(F.overdue.length + F.openFails.length, 'תשלום פתוח אחד', 'תשלומים פתוחים', 'אין תשלומים פתוחים'), tone: 'orange', pick: go('collect') },
      { label: 'צפי לחודש הקרוב', value: money(realistic), note: next30.length ? (rate.known ? 'מתוך ' + money(sum(next30, function (s) { return s.amt; })) + ' מתוכננים · ' + Math.round(rate.rate * 100) + '% מהחיובים עוברים' : cnt(next30.length, 'חיוב אחד מתוכנן', 'חיובים מתוכננים') + ' עד ' + dLabel(monthAhead(t))) : 'אין חיובים מתוכננים עד ' + dLabel(monthAhead(t)), tone: 'gray' },
      { label: 'חיובים שנכשלו והוחזרו', value: monthFails.length ? pct(recovered.length, monthFails.length) : 'אין', note: monthFails.length ? recovered.length + ' מתוך ' + monthFails.length + ' בחודשיים האחרונים' : 'לא היו חיובים שנכשלו בחודשיים האחרונים', tone: 'gray', pick: go('collect') }
    ]) }));
    // needs you
    var todo = [];
    F.openFails.slice().sort(function (a, b) { return b.day - a.day; }).slice(0, 3).forEach(function (f) { var c = d.C[f.e.c]; todo.push({ tone: 'red', title: 'החיוב נכשל · ' + c.name + ' · ' + money(f.amt), sub: d.P[f.e.p].name + ' · ' + dLabel(f.day), actions: [{ label: 'כרטיס לקוח', pick: function () { self.setState({ client: c.i }); } }, { label: 'כרטיס אחר', pick: self.doAct('כרטיס אחר', self.schAct('retry', f, d)) }, { label: 'לנסות שוב', pick: self.doAct('לנסות שוב', self.schAct('retry', f, d)) }] }); });
    F.overdue.slice(0, 2).forEach(function (s) { var c = d.C[s.e.c]; todo.push({ tone: 'orange', title: 'באיחור ' + Math.max(1, t - s.day) + ' ימים · ' + c.name + ' · ' + money(s.amt), sub: d.P[s.e.p].name, actions: [{ label: 'רישום תשלום', pick: self.doAct('רישום תשלום', self.schAct('manual', s, d)) }] }); });
    d.DIS.filter(function (x) { return x.st === 0 && !x.sent; }).forEach(function (x) { var it = self.disputeItem(d, x); it.title = 'מחלוקת בבנק · ' + it.title; todo.push(it); });
    F.expiring.slice(0, 2).forEach(function (c) { todo.push({ tone: 'gray', title: 'הכרטיס פג ב־' + dLabel(c.exp) + ' · ' + c.name, sub: 'יש לו עוד תשלומים מתוכננים', actions: [{ label: 'בקשת כרטיס חדש', pick: self.doAct('בקשת כרטיס חדש', { type: 'cardLink', userId: c.id }) }] }); });
    var stuck = d.E.filter(function (e) { return e.status === 0 && e.type !== 'club' && e.pays.length === 0; })[0];
    if (stuck) todo.push({ tone: 'gray', title: 'ההרשמה לא הושלמה · ' + d.C[stuck.c].name, sub: d.P[stuck.p].name + ' · הקישור נשלח לפני ' + Math.max(1, t - stuck.start) + ' ימים', actions: [{ label: 'שליחת הקישור שוב', pick: self.doAct('שליחת הקישור שוב', { type: 'enrollment', enrollmentId: stuck.id }) }] });
    if (!todo.length) todo.push({ tone: 'green', title: 'אין כרגע מה לטפל בו', sub: 'אין חיובים שנכשלו, תשלומים באיחור, מחלוקות בבנק או הרשמות שנתקעו' });
    var todoCount = todo.length - (todo[0].tone === 'green' ? 1 : 0);
    cards.push(this.card({ title: 'דורש טיפול', sub: cnt(todoCount, 'פריט אחד', 'פריטים', 'הכול בסדר'), span: 'wide', body: this.list(todo, 'לכל הגבייה ←', go('collect')) }));
    // opportunities
    var fun = d.FUN.filter(function (f) { return f.mi >= mi - 1; });
    var started = sum(fun, function (f) { return f.started; });
    var paidRecent = d.E.filter(function (e) { return e.start >= dayOf(Math.floor((mi - 1) / 12), (mi - 1) % 12, 1); }).length;
    var courseDone = d.C.filter(function (c) { return c.enr.some(function (e) { return e.type === 'course' && e.status === 1; }) && !c.enr.some(function (e) { return e.type === 'program'; }); });
    var cancelledClub = d.E.filter(function (e) { return e.type === 'club' && e.status === 2 && e.end >= t - 90; });
    var fans = F.activeClub.filter(function (e) { return F.lastAtt(e) >= 0.8 && !d.C[e.c].enr.some(function (x) { return x.type === 'course' || x.type === 'program'; }); });
    var opp = [
      { n: Math.max(0, started - paidRecent), tone: 'purple', title: Math.max(0, started - paidRecent) + ' התחילו הרשמה ולא סיימו', sub: 'בחודשיים האחרונים · השם והמייל שמורים' },
      { n: courseDone.length, tone: 'purple', title: courseDone.length + ' סיימו קורס ועוד לא בתוכנית ההכשרה', sub: 'הצעד הטבעי הבא' },
      { n: d.hasAtt ? fans.length : 0, tone: 'purple', title: fans.length + ' חברי מועדון פעילים מאוד בלי קורס', sub: 'מגיעים ל־80% מהמפגשים ומעלה' },
      { n: cancelledClub.length, tone: 'purple', title: cancelledClub.length + ' עזבו את המועדון ב־90 יום', sub: 'מייל "מתגעגעים" עם חודש במתנה' }
    ].filter(function (o) { return o.n > 0; });
    if (opp.length) cards.push(this.card({ title: 'הזדמנויות', sub: 'כסף שמחכה על השולחן', span: 'narrow', body: this.list(opp) }));
    // forecast chart: 12 weeks back (actual) + 12 weeks ahead (scheduled)
    // Money in counts up to today, including today (this week's bar too);
    // money expected counts from today on.
    var series = [], totAct = 0, totExp = 0, top = 0, inWin = [];
    for (var w = -11; w < 12; w++) {
      var s0 = t + w * 7, s1 = s0 + 6;
      var wk = d.PAY.filter(function (p) { return p.day >= s0 && p.day <= s1 && p.day <= t; }); inWin = inWin.concat(wk);
      var act = sum(wk, function (p) { return p.net; });
      var exp = sum(d.EXP.filter(function (s) { return s.day >= s0 && s.day <= s1 && s.day >= t; }), function (s) { return s.amt; });
      totAct += act; totExp += exp; if (act + exp > top) top = act + exp;
      var tipParts = [];
      if (act || w < 0) tipParts.push('נכנס ' + money(act) + (fees(wk).known ? ' (עמלות ' + money2(fees(wk).fee) + ')' : ''));
      if (exp || w >= 0) tipParts.push('צפוי ' + money(exp));
      series.push({ label: w % 4 === 0 ? (w === 0 ? 'היום' : dLabel(s0).slice(0, -3)) : '', tip: 'שבוע מ־' + dLabel(s0) + ': ' + tipParts.join(' · '), segs: [{ v: act, color: '#2f9e64' }, { v: exp, color: '#b7a4d6' }] });
    }
    var flowSummary = this.text([
      totAct || totExp
        ? ['נכנסו ', { text: money(totAct), b: true, color: '#2f9e64' }, ' ב־12 השבועות האחרונים' + (fees(inWin).known ? ' (מתוכם ' + money2(fees(inWin).fee) + ' עמלות Stripe)' : '') + ', וצפויים ', { text: money(totExp), b: true }, ' ב־12 הבאים. השבוע הגבוה: ', { text: money(top), b: true }, '. העבירו את העכבר על עמודה לסכום של השבוע.']
        : ['אין עדיין תשלומים ב־12 השבועות האחרונים ואין תשלומים מתוכננים ב־12 הבאים.'],
    ]);
    cards.push(this.card({ title: 'תזרים: 12 שבועות אחורה ו־12 קדימה', sub: 'ירוק נכנס · סגול צפוי לפי מה שמתוכנן', body: [flowSummary, this.bars(series, { h: 170 })] }));
    return { title: '', cards: cards };
  }

  explore(d, r) {
    var self = this, st = this.state;
    var MEAS = [['net', 'הכנסה נטו'], ['gross', 'תשלומים שהתקבלו'], ['refunds', 'החזרים'], ['fees', 'עמלות Stripe'], ['kept', 'נשאר אחרי עמלות'], ['failed', 'חיובים שנכשלו'], ['newEnr', 'הרשמות חדשות'], ['clients', 'לקוחות משלמים'], ['avg', 'ממוצע לתשלום']];
    var BYS = [['product', 'מוצר'], ['type', 'סוג מוצר'], ['plan', 'אופן תשלום'], ['source', 'מקור הלקוח'], ['campaign', 'קמפיין'], ['newret', 'לקוח חדש / חוזר'], ['country', 'מדינה'], ['city', 'עיר'], ['coach', 'מלווה'], ['method', 'אמצעי תשלום']];
    var GR = [['week', 'שבוע־שבוע'], ['month', 'חודש־חודש'], ['quarter', 'רבעון־רבעון']];
    var k = st.measure, by = st.by;
    var keyOf = function (rec) {
      var e = rec.e, c = d.C[e.c];
      if (by === 'product') return e.p; if (by === 'type') return e.type; if (by === 'plan') return e.plan; if (by === 'source') return c.src; if (by === 'campaign') return c.camp;
      if (by === 'newret') return c.first >= r.s ? 0 : 1; if (by === 'country') return d.cities[c.city][1]; if (by === 'city') return c.city; if (by === 'coach') return e.coach; return rec.method === undefined ? 0 : rec.method;
    };
    var labelOf = function (g) {
      if (by === 'product') return d.P[g].name; if (by === 'type') return TYPE_HE[g] || g; if (by === 'plan') return PLAN_HE[g]; if (by === 'source') return d.sources[g]; if (by === 'campaign') return d.campaigns[g];
      if (by === 'newret') return ['לקוח חדש בתקופה', 'לקוח חוזר'][g]; if (by === 'country') return g; if (by === 'city') return d.cities[g][0]; if (by === 'coach') return +g < 0 ? 'בלי מלווה' : d.coaches[g]; return ['כרטיס', 'ידני'][g];
    };
    var pass = function (rec) { for (var i = 0; i < st.filters.length; i++) { var f = st.filters[i]; if (String(f.fk(rec)) !== String(f.v)) return false; } return true; };
    var recs, prevRecs;
    var inR = function (day, a, b) { return day >= a && day <= b; };
    if (k === 'failed') { recs = d.FAIL.filter(function (x) { return inR(x.day, r.s, r.e) && pass(x); }); prevRecs = d.FAIL.filter(function (x) { return inR(x.day, r.ps, r.pe) && pass(x); }); }
    else if (k === 'newEnr') { var asRec = function (e) { return { day: e.start, e: e, amt: 1 }; }; recs = d.E.filter(function (e) { return inR(e.start, r.s, r.e); }).map(asRec).filter(pass); prevRecs = d.E.filter(function (e) { return inR(e.start, r.ps, r.pe); }).map(asRec).filter(pass); }
    else { recs = d.PAY.filter(function (p) { return inR(p.day, r.s, r.e) && pass(p); }); prevRecs = d.PAY.filter(function (p) { return inR(p.day, r.ps, r.pe) && pass(p); }); }
    var val = function (list) {
      if (k === 'net') return sum(list, function (p) { return p.net; }); if (k === 'gross') return sum(list, function (p) { return p.amt; }); if (k === 'refunds') return sum(list, function (p) { return p.ref; });
      if (k === 'fees') return sum(list, function (p) { return p.fee; }); if (k === 'kept') return sum(list, function (p) { return p.kept; });
      if (k === 'failed') return sum(list, function (p) { return p.amt; }); if (k === 'newEnr') return list.length;
      if (k === 'clients') { var s = {}; list.forEach(function (p) { s[p.e.c] = 1; }); return Object.keys(s).length; }
      return payCount(list) ? sum(list, function (p) { return p.net; }) / payCount(list) : 0;
    };
    // Fees and what's left after them are money too; fees are small, so in cents.
    var isMoney = ['net', 'gross', 'refunds', 'fees', 'kept', 'failed', 'avg'].indexOf(k) >= 0, additive = ['clients', 'avg'].indexOf(k) < 0;
    var fmt = function (v) { return k === 'fees' ? money2(v) : isMoney ? money(v) : int(v); };
    var grain = st.grain;
    var bOf = function (day) { if (grain === 'week') return Math.floor((day + 1) / 7); var mi = mOf(day); return grain === 'quarter' ? Math.floor(mi / 3) : mi; };
    var bLab = function (b) { if (grain === 'week') return dLabel(b * 7 - 1).slice(0, -3); if (grain === 'quarter') return 'Q' + (b % 4 + 1) + ' ' + String(Math.floor(b / 4)).slice(2); return mLabel(b); };
    var lo = bOf(r.s), hi = bOf(r.e), keys = []; for (var b = lo; b <= hi; b++) keys.push(b);
    var gmap = groupBy(recs, keyOf);
    var groups = Object.keys(gmap).map(function (g) { return { k: g, list: gmap[g], v: val(gmap[g]) }; }).sort(function (a, b) { return b.v - a.v; });
    if (groups.length > 9) { var rest = groups.slice(8), all = []; rest.forEach(function (g) { all = all.concat(g.list); }); var restKeys = {}; rest.forEach(function (g) { restKeys[g.k] = 1; }); groups = groups.slice(0, 8).concat([{ k: '__rest', list: all, v: val(all), rest: restKeys }]); }
    var restKeys = (groups.filter(function (g) { return g.rest; })[0] || {}).rest || {};
    var gk = function (rec) { var g = String(keyOf(rec)); return restKeys[g] ? '__rest' : g; };
    groups.forEach(function (g, i) { g.color = COLORS[i % COLORS.length]; g.label = g.k === '__rest' ? 'שאר' : labelOf(g.k); });
    var prevG = groupBy(prevRecs, gk);
    var cells = groupBy(recs, function (x) { return gk(x) + '|' + bOf(x.day); });
    var byB = groupBy(recs, function (x) { return bOf(x.day); });
    var drill = st.drill;
    var openDrill = function (g, b) { return function () { self.setState({ drill: { g: String(g), b: b }, sel: {} }); }; };
    var deltaTxt = function (a, p) { if (!p) return { t: a ? 'חדש' : '—', c: 'hsl(var(--muted-foreground))' }; var x = (a - p) / Math.abs(p) * 100; return { t: (x >= 0.5 ? '▲ ' : x <= -0.5 ? '▼ ' : '— ') + Math.abs(x).toFixed(0) + '%', c: x >= 0.5 ? 'var(--ins-green)' : x <= -0.5 ? 'var(--ins-red)' : 'hsl(var(--muted-foreground))' }; };
    var addFilter = function (g) { return function () { if (g === '__rest') return; var label = pick(BYS, by) + ': ' + labelOf(g); var f = st.filters.concat([{ fk: keyOf, v: g, label: label }]); self.setState({ filters: f, drill: null, by: by === 'product' ? 'source' : 'product' }); }; };

    var curV = val(recs), prevV = val(prevRecs), hd = deltaTxt(curV, prevV);
    var cards = [];
    // sentence
    var mk = function (name, before, opts, cur) {
      var open = st.menu === name;
      return { before: before, value: pick(opts, cur), open: open, toggle: function () { self.setState({ menu: open ? null : name }); },
        options: opts.map(function (o) { var on = o[0] === cur; return { label: o[1], style: 'min-height: 38px; padding: 0 12px; border: 0; border-radius: 8px; text-align: start; background: ' + (on ? 'hsl(var(--primary) / 0.1)' : 'hsl(var(--card))') + '; font-weight: ' + (on ? '700' : '500') + '; font-size: 14px; font-family: inherit; color: ' + (on ? 'hsl(var(--primary))' : 'hsl(var(--foreground))') + '; cursor: pointer;', pick: function () { var p = { menu: null, drill: null, sel: {} }; p[name] = o[0]; self.setState(p); } }; }) };
    };
    cards.push(this.card({ body: { isSentence: true, chips: [mk('measure', '', MEAS, k), mk('by', 'לפי', BYS, by), mk('grain', 'ב' + r.label + ',', GR, grain)],
      filters: st.filters.map(function (f, i) { return { label: f.label, remove: function () { var x = st.filters.slice(); x.splice(i, 1); self.setState({ filters: x, drill: null }); } }; }),
      hint: st.filters.length ? '' : 'טיפ: לחיצה על צבע במקרא מסננת לפיו ומפרקת שוב' } }));
    // headline + movers
    var parts = [[{ text: money(0).slice(0, 0) + fmt(curV), b: true }, ' ' + pick(MEAS, k) + ' ב' + r.label + ' · ', { text: hd.t + ' לעומת התקופה שלפני (' + fmt(prevV) + ')', color: hd.c }]];
    if (additive) {
      var diffs = groups.map(function (g) { return { g: g, diff: g.v - val(prevG[g.k] || []) }; });
      var ups = diffs.filter(function (x) { return x.diff > 0; }).sort(function (a, b) { return b.diff - a.diff; }).slice(0, 2);
      var downs = diffs.filter(function (x) { return x.diff < 0; }).sort(function (a, b) { return a.diff - b.diff; }).slice(0, 1);
      ups.forEach(function (x) { parts.push(['▲ ', { text: x.g.label, pick: openDrill(x.g.k, 'all') }, ' עלה ב־' + fmt(x.diff) + (curV - prevV > 0 ? ' · ' + pct(x.diff, curV - prevV) + ' מהעלייה' : '')]); });
      downs.forEach(function (x) { parts.push(['▼ ', { text: x.g.label, pick: openDrill(x.g.k, 'all') }, ' ירד ב־' + fmt(Math.abs(x.diff))]); });
    }
    cards.push(this.card({ title: 'מה הזיז את המספר', span: 'wide', body: this.text(parts) }));
    // chart
    var series = keys.map(function (b) {
      var segs = additive ? groups.map(function (g) { return { v: val(cells[g.k + '|' + b] || []), color: g.color }; }) : [{ v: val(byB[b] || []), color: 'hsl(var(--primary))' }];
      return { label: keys.length > 18 ? (b % 2 ? '' : bLab(b)) : bLab(b), tip: bLab(b) + ': ' + fmt(val(byB[b] || [])), segs: segs, pick: openDrill('all', b), on: drill && drill.g === 'all' && drill.b === b };
    });
    var legend = groups.map(function (g) { return { label: g.label, sw: 'width: 11px; height: 11px; border-radius: 3px; background: ' + g.color + ';', pick: addFilter(g.k) }; });
    cards.push(this.card({ title: pick(MEAS, k) + ' לפי ' + pick(BYS, by), sub: 'לחיצה על עמודה פותחת אותה', span: 'wide', body: this.bars(series, { legend: legend }) }));
    // table
    var cols = keys.slice(-8);
    var rows = groups.map(function (g) {
      var dl = deltaTxt(g.v, val(prevG[g.k] || []));
      var first = by === 'product' && g.k !== '__rest' ? { text: g.label, pick: function () { self.setState({ tab: 'products', product: +g.k, drill: null }); } } : { text: g.label, bold: true };
      return { cells: [first].concat(cols.map(function (b) { var v = val(cells[g.k + '|' + b] || []); return { text: v ? fmt(v) : '—', pick: openDrill(g.k, b), on: drill && drill.g === String(g.k) && drill.b === b }; }), [{ text: fmt(g.v), pick: openDrill(g.k, 'all'), bold: true, on: drill && drill.g === String(g.k) && drill.b === 'all' }, { text: dl.t, color: dl.c }]) };
    });
    rows.push({ foot: true, cells: [{ text: 'סה״כ', bold: true }].concat(cols.map(function (b) { return { text: fmt(val(byB[b] || [])) }; }), [{ text: fmt(curV), bold: true }, { text: hd.t, color: hd.c }]) });
    cards.push(this.card({ title: 'הטבלה', sub: (keys.length > 8 ? '8 התקופות האחרונות · ' : '') + 'לחיצה על מספר פותחת את האנשים שמאחוריו', span: 'wide', body: this.table([pick(BYS, by)].concat(cols.map(bLab), ['סה״כ', 'מול התקופה שלפני']), rows) }));
    // drill
    if (drill) {
      var dl2 = recs.filter(function (x) { return (drill.g === 'all' || gk(x) === drill.g) && (drill.b === 'all' || bOf(x.day) === drill.b); });
      var byC = groupBy(dl2, function (x) { return x.e.c; });
      var people = Object.keys(byC).map(function (c) { var l = byC[c]; return { c: +c, v: val(l), n: payCount(l), last: l.reduce(function (a, b) { return a.day > b.day ? a : b; }) }; }).sort(function (a, b) { return b.v - a.v; });
      this._drillPeople = people.slice(0, 80).map(function (p) { return p.c; });
      var gLabel = drill.g === 'all' ? 'הכול' : (groups.filter(function (g) { return String(g.k) === drill.g; })[0] || {}).label;
      var nSel = Object.keys(st.sel).length;
      cards.splice(1, 0, this.card({ title: 'מאחורי המספר: ' + gLabel + ' · ' + (drill.b === 'all' ? r.label : bLab(drill.b)), sub: fmt(val(dl2)), span: 'narrow', strong: true, sticky: true, body: {
        isDrill: true,
        pills: [{ text: int(dl2.length) + ' רשומות' }, { text: int(people.length) + ' לקוחות' }, { text: int(people.filter(function (p) { return d.C[p.c].first >= r.s; }).length) + ' חדשים' }],
        people: people.slice(0, 80).map(function (p) { var c = d.C[p.c]; return { name: c.name, value: fmt(p.v), sub: d.P[p.last.e.p].name + ' · ' + dLabel(p.last.day) + ' · ' + d.sources[c.src], open: function () { self.setState({ client: p.c }); }, checked: !!st.sel[p.c], toggle: function () { var s = Object.assign({}, self.state.sel); if (s[p.c]) delete s[p.c]; else s[p.c] = true; self.setState({ sel: s }); } }; }),
        more: people.length > 80 ? 'מוצגים 80 מתוך ' + int(people.length) : int(people.length) + ' לקוחות',
        selNote: nSel ? 'נבחרו ' + nSel + ' לקוחות' : 'סמנו לקוחות כדי לפעול',
        selectAll: function () { var s = {}; (self._drillPeople || []).forEach(function (c) { s[c] = true; }); self.setState({ sel: s }); },
        actions: [['ייצוא ל־Excel', '']].map(function (a, i) { return { label: a[0], pick: function () { var ids = Object.keys(self.state.sel).map(Number); if (!ids.length) return self.toast('סמנו קודם לקוחות.'); if (self.onAction) return self.onAction({ type: 'exportPeople', clients: ids }); self.toast('בקרוב: ' + a[0]); }, style: 'min-height: 40px; border-radius: 9px; border: 0; background: hsl(var(--background)); color: hsl(var(--foreground)); font-weight: 700; font-size: 13px; font-family: inherit; cursor: pointer;' }; })
      } }));
    }
    return { title: '', cards: cards };
  }

  products(d, r, go) {
    var self = this, st = this.state;
    if (st.product !== null && st.product !== undefined) return this.product(d, r, st.product);
    var rows = d.P.map(function (p) {
      var pays = d.PAY.filter(function (x) { return x.e.p === p.i; });
      var cur = sum(pays.filter(function (x) { return x.day >= r.s && x.day <= r.e; }), function (x) { return x.net; });
      var prev = sum(pays.filter(function (x) { return x.day >= r.ps && x.day <= r.pe; }), function (x) { return x.net; });
      var enr = d.E.filter(function (e) { return e.p === p.i; });
      var active = enr.filter(function (e) { return e.status === 0 || e.status === 3; }).length;
      var newE = enr.filter(function (e) { return e.start >= r.s && e.start <= r.e; }).length;
      var fails = d.FAIL.filter(function (f) { return f.e.p === p.i && f.day >= r.s; });
      var failRate = pays.length ? fails.length / Math.max(1, pays.filter(function (x) { return x.day >= r.s; }).length + fails.length) : 0;
      var growth = prev ? (cur - prev) / prev : null;
      var health = Math.max(0, Math.min(100, Math.round(60 + (growth || 0) * 60 - failRate * 200)));
      return { p: p, cur: cur, prev: prev, active: active, newE: newE, health: health, growth: growth };
    }).sort(function (a, b) { return b.cur - a.cur; });
    var total = sum(rows, function (x) { return x.cur; });
    var cards = [];
    // Growth only where there was income before to compare with.
    var comparable = rows.filter(function (x) { return x.growth !== null; });
    var best = comparable.slice().sort(function (a, b) { return b.growth - a.growth; })[0], worst = comparable.slice().sort(function (a, b) { return a.growth - b.growth; })[0];
    cards.push(this.card({ title: 'בשורה התחתונה', span: 'full', body: this.text([
      [{ text: rows[0].p.name, pick: go('products', { product: rows[0].p.i }) }, ' מביא הכי הרבה כסף: ', { text: money(rows[0].cur), b: true }, ' (' + pct(rows[0].cur, total) + ' מההכנסה ב' + r.label + ').'],
      comparable.length > 1
        ? [best.growth >= 0 ? 'הכי צומח: ' : 'הכי פחות ירד: ', { text: best.p.name, pick: go('products', { product: best.p.i }) }, ' ', { text: (best.growth >= 0 ? '▲ ' : '▼ ') + Math.abs(Math.round(best.growth * 100)) + '%', color: best.growth >= 0 ? 'var(--ins-green)' : 'var(--ins-red)' }, (worst.growth < 0 ? '. הכי נחלש: ' : '. הכי איטי: '), { text: worst.p.name, pick: go('products', { product: worst.p.i }) }, ' ', { text: (worst.growth < 0 ? '▼ ' : '▲ ') + Math.abs(Math.round(worst.growth * 100)) + '%', color: worst.growth < 0 ? 'var(--ins-red)' : 'var(--ins-green)' }, ' לעומת התקופה שלפני.']
        : comparable.length === 1
          ? [{ text: best.p.name, pick: go('products', { product: best.p.i }) }, ' ', { text: (best.growth >= 0 ? '▲ ' : '▼ ') + Math.abs(Math.round(best.growth * 100)) + '%', color: best.growth >= 0 ? 'var(--ins-green)' : 'var(--ins-red)' }, ' לעומת התקופה שלפני. לשאר המוצרים לא היו הכנסות אז, אז אין עם מה להשוות.']
          : ['בתקופה שלפני לא היו הכנסות, אז אין עדיין עם מה להשוות.']
    ]) }));
    cards.push(this.card({ title: 'כל המוצרים', sub: 'לחיצה על מוצר פותחת את כל המספרים שלו', body: this.table(['מוצר', 'סוג', 'הכנסה ב' + r.label, 'מול התקופה שלפני', 'הרשמות חדשות', 'פעילים עכשיו', 'בריאות'], rows.map(function (x) {
      var g = x.prev ? Math.round(x.growth * 100) : null;
      return { cells: [{ text: x.p.name, pick: go('products', { product: x.p.i }) }, TYPE_HE[x.p.type], { text: money(x.cur), bold: true }, { text: g === null ? 'חדש' : (g >= 0 ? '▲ ' : '▼ ') + Math.abs(g) + '%', color: g === null ? 'hsl(var(--muted-foreground))' : g >= 0 ? 'var(--ins-green)' : 'var(--ins-red)' }, int(x.newE), int(x.active), { text: x.health + '/100', color: x.health >= 70 ? 'var(--ins-green)' : x.health >= 50 ? 'var(--ins-orange)' : 'var(--ins-red)', bold: true }] };
    })) }));
    return { title: 'מוצרים', subtitle: 'כל מוצר: כמה הוא מכניס, האם הוא צומח, ומי קונה אותו', cards: cards };
  }

  product(d, r, pi) {
    var self = this, st = this.state, p = d.P[pi], t = d.today, F = this.facts(d);
    var enr = d.E.filter(function (e) { return e.p === pi; });
    var pays = d.PAY.filter(function (x) { return x.e.p === pi; });
    var inP = pays.filter(function (x) { return x.day >= r.s && x.day <= r.e; }), inPrev = pays.filter(function (x) { return x.day >= r.ps && x.day <= r.pe; });
    var cur = sum(inP, function (x) { return x.net; }), prev = sum(inPrev, function (x) { return x.net; });
    var clients = {}; enr.forEach(function (e) { clients[e.c] = (clients[e.c] || 0) + 1; });
    var nClients = Object.keys(clients).length;
    var life = sum(pays, function (x) { return x.net; });
    var mi = mOf(t), cards = [];
    var dPct = prev ? Math.round((cur - prev) / prev * 100) : 0;
    var k = [
      { label: 'הכנסה ב' + r.label, value: money(cur), note: (prev ? (dPct >= 0 ? '▲ ' : '▼ ') + Math.abs(dPct) + '% לעומת התקופה שלפני' : '') + (fees(inP).known ? (prev ? ' · ' : '') + feeLine(inP) : ''), noteColor: dPct >= 0 ? 'var(--ins-green)' : 'var(--ins-red)' },
      { label: 'לקוחות', value: int(nClients), note: int(enr.filter(function (e) { return e.start >= r.s; }).length) + ' הרשמות חדשות בתקופה' },
      { label: 'לקוח מכניס בממוצע', value: money(nClients ? life / nClients : 0), note: 'מאז ההשקה' }
    ];
    if (p.type === 'club') {
      var active = enr.filter(function (e) { return e.status === 0 || e.status === 3; });
      // What comes in each month: members who aren't paused and have a charge
      // coming, each at their own next charge (their price, after a discount).
      // A member with nothing to charge (free, or paid outside) adds nothing.
      var nextCharge = function (e) {
        var up = d.EXP.filter(function (s) { return s.e === e && s.day >= t; }).sort(function (a, b) { return a.day - b.day; })[0];
        return up ? up.amt : 0;
      };
      var paying = enr.filter(function (e) { return e.status === 0 && nextCharge(e) > 0; });
      var mrr = sum(paying, nextCharge);
      var startOf = function (m) { return enr.filter(function (e) { return mOf(e.start) < m && (e.status !== 2 || mOf(e.end) >= m); }).length; };
      var churned3 = enr.filter(function (e) { return e.status === 2 && e.end >= t - 90; }).length;
      var base3 = startOf(mi - 2) || 1;
      var avgAtt = active.length ? sum(active, function (e) { return F.lastAtt(e); }) / active.length : 0;
      k.push({ label: 'חברים פעילים', value: int(active.length), note: 'הכנסה חודשית קבועה ' + money(mrr), tone: 'purple' });
      k.push({ label: 'עוזבים בחודש', value: (churned3 / 3 / base3 * 100).toFixed(1) + '%', note: churned3 + ' עזבו ב־90 יום' });
      k.push({ label: 'מגיעים למפגשים', value: Math.round(avgAtt * 100) + '%', note: 'ממוצע בחודשיים האחרונים' });
    } else if (p.type === 'program' || p.type === 'course') {
      var sch = d.SCH.filter(function (s) { return s.e.p === pi; });
      k.push({ label: 'עוד ייכנס מתשלומים', value: money(sum(sch.filter(function (s) { return s.st === 0; }), function (s) { return s.amt; })), note: sch.filter(function (s) { return s.st === 0; }).length + ' תשלומים מתוכננים', tone: 'purple' });
      k.push({ label: 'באיחור', value: money(sum(sch.filter(function (s) { return s.st === 1; }), function (s) { return s.amt; })), note: sch.filter(function (s) { return s.st === 1; }).length + ' תשלומים', tone: 'orange' });
      k.push({ label: 'סיימו', value: pct(enr.filter(function (e) { return e.status === 1; }).length, enr.length), note: enr.filter(function (e) { return e.status === 2; }).length + ' ביטלו' });
    } else if (p.type === 'coaching') {
      var ses = d.SES.filter(function (s) { return s.e.p === pi && s.day >= r.s && s.day <= r.e; });
      k.push({ label: 'מפגשים שהתקיימו', value: int(ses.filter(function (s) { return s.st === 0; }).length), note: ses.filter(function (s) { return s.st === 2; }).length + ' לא הגיעו · ' + ses.filter(function (s) { return s.st === 1; }).length + ' בוטלו', tone: 'purple' });
      k.push({ label: 'חבילות פעילות', value: int(enr.filter(function (e) { return e.status === 0; }).length), note: 'כל מפגש נגבה כשהוא מתקיים' });
    } else {
      k.push({ label: 'קנו שוב משהו', value: pct(Object.keys(clients).filter(function (c) { return d.C[c].enr.length > 1; }).length, nClients), note: 'אחרי ' + TYPE_HE[p.type] + ' זו', tone: 'purple' });
    }
    cards.push(this.card({ body: this.kpis(k) }));
    // 12 months
    var series = [];
    for (var m = mi - 11; m <= mi; m++) { (function (m) { var v = sum(pays.filter(function (x) { return x.mi === m; }), function (x) { return x.net; }); var ne = enr.filter(function (e) { return mOf(e.start) === m; }).length; series.push({ label: mLabel(m), tip: mLabel(m) + ': ' + money(v) + ' · ' + ne + ' הרשמות', segs: [{ v: v, color: m === mi ? '#9b86c4' : 'hsl(var(--primary))' }] }); })(m); }
    cards.push(this.card({ title: 'הכנסה חודש־חודש', sub: '12 החודשים האחרונים', span: 'wide', body: this.bars(series, { h: 170 }) }));
    // funnel
    var fun = d.FUN.filter(function (f) { return f.p === pi && f.mi >= mOf(r.s); });
    var visits = sum(fun, function (f) { return f.visits; }), started = sum(fun, function (f) { return f.started; });
    var paid = enr.filter(function (e) { return e.start >= r.s; }).length;
    cards.push(this.card({ title: 'מביקור בדף ועד תשלום', sub: r.label, span: 'narrow', body: this.meters([
      { name: 'ביקרו בדף', value: int(visits), v: visits, color: '#9b86c4' },
      { name: 'התחילו הרשמה', value: int(started) + ' · ' + pct(started, visits), v: started, color: '#7a5ea8' },
      { name: 'שילמו', value: int(paid) + ' · ' + pct(paid, started), v: paid, color: 'hsl(var(--primary))' }
    ]) }));
    // sources
    var bySrc = groupBy(enr.filter(function (e) { return e.start >= r.s; }), function (e) { return d.C[e.c].src; });
    cards.push(this.card({ title: 'מאיפה הלקוחות הגיעו', sub: 'הרשמות ב' + r.label, span: 'narrow', body: this.meters(Object.keys(bySrc).map(function (s) { return { name: d.sources[s], value: int(bySrc[s].length), v: bySrc[s].length, color: '#3b78c4' }; }).sort(function (a, b) { return b.v - a.v; })) }));
    // insight + what next
    var nextBuy = {}, withNext = 0;
    Object.keys(clients).forEach(function (c) { var mine = d.C[c].enr.filter(function (e) { return e.p === pi; })[0]; var after = d.C[c].enr.filter(function (e) { return e.p !== pi && e.start > mine.start; }).sort(function (a, b) { return a.start - b.start; })[0]; if (after) { withNext++; nextBuy[after.p] = (nextBuy[after.p] || 0) + 1; } });
    cards.push(this.card({ title: 'מה הם קנו אחר כך', sub: withNext + ' מתוך ' + nClients + ' קנו עוד מוצר', span: 'narrow', body: this.meters(Object.keys(nextBuy).map(function (q) { return { name: d.P[q].name, value: pct(nextBuy[q], withNext), v: nextBuy[q], color: '#2f9e64', pick: function () { self.setState({ product: +q }); } }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 5)) }));
    if (p.type === 'club') {
      // attendance vs leaving
      var hi = enr.filter(function (e) { var a = e.att; var off = sum(a, function (x) { return x.off; }); return off && sum(a, function (x) { return x.att; }) / off >= 0.5; });
      var lo = enr.filter(function (e) { var a = e.att; var off = sum(a, function (x) { return x.off; }); return off && sum(a, function (x) { return x.att; }) / off < 0.5; });
      var leftRate = function (l) { return l.length ? l.filter(function (e) { return e.status === 2; }).length / l.length : 0; };
      if (d.hasAtt) cards.push(this.card({ title: 'תובנה', span: 'wide', body: this.text([
        ['חברים שמגיעים ', { text: 'למחצית מהמפגשים או פחות', b: true }, ' עוזבים ', { text: (leftRate(lo) / Math.max(0.01, leftRate(hi))).toFixed(1) + ' פעמים יותר', b: true, color: 'var(--ins-red)' }, ' (' + pct(lo.filter(function (e) { return e.status === 2; }).length, lo.length) + ' מול ' + pct(hi.filter(function (e) { return e.status === 2; }).length, hi.length) + ').'],
        ['כרגע ', { text: F.risk.filter(function (e) { return e.p === pi; }).length + ' חברים', pick: function () { self.setState({ tab: 'clients', segment: 'risk', product: null }); } }, ' לא הגיעו לרוב המפגשים בחודשיים האחרונים. כדאי לפנות אליהם עכשיו.']
      ]) }));
      // cohorts
      var cohRows = [];
      for (var cm = mi - 6; cm <= mi - 1; cm++) { (function (cm) { var joined = enr.filter(function (e) { return mOf(e.start) === cm; }); if (!joined.length) return; var cells = [{ text: mLabel(cm) + ' · ' + joined.length, bold: true }]; for (var n = 1; n <= 6; n++) { if (cm + n > mi) { cells.push(''); continue; } var stay = joined.filter(function (e) { return e.status !== 2 || mOf(e.end) >= cm + n; }).length; var v = Math.round(stay / joined.length * 100); cells.push({ text: v + '%', color: v >= 85 ? 'var(--ins-green)' : v >= 70 ? 'var(--ins-orange)' : 'var(--ins-red)', bold: true }); } cohRows.push({ cells: cells }); })(cm); }
      cards.push(this.card({ title: 'מי נשאר: לפי חודש ההצטרפות', sub: 'אחוז שעדיין חברים אחרי כל חודש', span: 'half', body: this.table(['הצטרפו ב־', 'חודש 1', '2', '3', '4', '5', '6'], cohRows) }));
      // what if
      var act2 = paying.length;
      var wiPrice = st.wiPrice == null ? p.price : st.wiPrice;
      var curMrr = mrr, newMrr = Math.max(0, act2 - st.wiLeave) * wiPrice;
      var step = function (field, dlt) { return function () { var o = {}; var cur = field === 'wiPrice' ? wiPrice : self.state[field]; o[field] = Math.max(0, Math.round((cur + dlt) * 100) / 100); self.setState(o); }; };
      cards.push(this.card({ title: 'מה יקרה אם…', sub: 'שינוי מחיר', span: 'half', body: this.list([
        { tone: 'gray', title: 'מחיר חודשי: ' + money(wiPrice), sub: 'היום ' + money(p.price), actions: [{ label: '− ' + money(5), pick: step('wiPrice', -5) }, { label: '+ ' + money(5), pick: step('wiPrice', 5) }] },
        { tone: 'gray', title: 'כמה יעזבו בגלל השינוי: ' + st.wiLeave, sub: 'מתוך ' + act2 + ' חברים משלמים', actions: [{ label: '− 5', pick: step('wiLeave', -5) }, { label: '+ 5', pick: step('wiLeave', 5) }] },
        { tone: newMrr >= curMrr ? 'green' : 'red', title: 'הכנסה חודשית: ' + money(curMrr) + ' → ' + money(newMrr), sub: (newMrr >= curMrr ? '+' : '−') + money(Math.abs(newMrr - curMrr)).replace('−', '') + ' בחודש · ' + money(Math.abs(newMrr - curMrr) * 12).replace('−', '') + ' בשנה' }
      ]) }));
    }
    // top clients
    var byC = groupBy(pays, function (x) { return x.e.c; });
    var top = Object.keys(byC).map(function (c) { return { c: d.C[c], v: sum(byC[c], function (x) { return x.net; }) }; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 8);
    cards.push(this.card({ title: 'הלקוחות של המוצר', sub: 'לפי כמה הכניסו', span: 'half', body: this.table(['לקוח', 'מקור', 'עיר', 'הכניס'], top.map(function (x) { return { cells: [{ text: x.c.name, pick: function () { self.setState({ client: x.c.i }); } }, d.sources[x.c.src], d.cities[x.c.city][0], { text: money(x.v), bold: true }] }; })) }));
    return { title: p.name, subtitle: TYPE_HE[p.type] + ' · ' + money(p.price) + (p.type === 'club' ? ' לחודש' : '') + ' · ' + int(enr.length) + ' הרשמות מאז ההשקה', back: true, cards: cards };
  }

  clients(d, r, go) {
    var self = this, st = this.state, t = d.today;
    var seg = this.segments(d);
    var defs = [['new', 'חדשים', '30 יום ראשונים', 'green'], ['active', 'פעילים', 'קנו או במנוי פעיל', 'purple'], ['risk', 'בסיכון', 'חיוב נכשל, כרטיס פג, או לא מגיעים', 'red'], ['sleeping', 'רדומים', 'לא קנו 2–6 חודשים', 'orange'], ['lost', 'אבודים', 'לא קנו מעל חצי שנה', 'gray']];
    var cards = [];
    // The tiles filter the list below; the same tile again shows everyone.
    cards.push(this.card({ body: this.kpis(defs.map(function (x) { var l = seg[x[0]]; var on = st.segment === x[0]; return { label: x[1] + (on ? ' · מסונן' : ''), value: int(l.length), note: money(sum(l, function (c) { return c.life; })) + ' הכניסו · ' + x[2], tone: x[3], pick: function () { self.setState({ segment: on ? null : x[0], clientPage: 0 }); } }; })) }));
    // How much clients are worth (and by source): under the tiles, above the list.
    // value distribution
    var bands = [[0, 100], [100, 500], [500, 1500], [1500, 5000], [5000, 1e9]];
    cards.push(this.card({ title: 'כמה לקוח שווה', sub: 'כל הלקוחות לפי כמה הכניסו', span: 'narrow', body: this.meters(bands.map(function (b) { var n = d.C.filter(function (c) { return c.life >= b[0] && c.life < b[1]; }).length; return { name: b[1] > 1e8 ? money(5000) + ' ומעלה' : money(b[0]) + '–' + money(b[1]), value: int(n), v: n }; })) }));
    // by source: value
    var bySrc = groupBy(d.C, function (c) { return c.src; });
    if (d.sources.length > 1) cards.push(this.card({ title: 'מאיזה מקור מגיעים הלקוחות הכי שווים', sub: 'ממוצע הכנסה ללקוח', span: 'narrow', body: this.meters(Object.keys(bySrc).map(function (s) { var l = bySrc[s]; return { name: d.sources[s] + ' · ' + l.length, value: money(sum(l, function (c) { return c.life; }) / l.length), v: sum(l, function (c) { return c.life; }) / l.length, color: '#3b78c4', pick: go('explore', { by: 'source', measure: 'net' }) }; }).sort(function (a, b) { return b.v - a.v; })) }));
    var cur = st.segment || null;
    var isNew = {}; seg.new.forEach(function (c) { isNew[c.i] = 1; });
    var inSeg = cur ? {} : null; if (cur) seg[cur].forEach(function (c) { inSeg[c.i] = 1; });
    var why = function (c) {
      var F = self.facts(d);
      if (F.openFails.some(function (f) { return f.e.c === c.i; })) return 'החיוב האחרון נכשל';
      if (F.expiring.indexOf(c) >= 0) return 'הכרטיס פג ב־' + dLabel(c.exp);
      return 'לא הגיע לרוב המפגשים בחודשיים האחרונים';
    };
    // every client: search, then open the card. New clients first, in green.
    var qy = (st.search || '').trim();
    var found = d.C.filter(function (c) { return (!inSeg || inSeg[c.i]) && (!qy || c.name.indexOf(qy) >= 0 || d.cities[c.city][0].indexOf(qy) >= 0); })
      .sort(function (a, b) { return (isNew[b.i] ? 1 : 0) - (isNew[a.i] ? 1 : 0) || b.life - a.life; });
    var newShown = found.filter(function (c) { return isNew[c.i]; }).length;
    var title = cur ? pick(defs, cur) + ' · ' + int(found.length) + ' לקוחות' : 'כל הלקוחות';
    var sub = (cur ? 'לחיצה שוב על הריבוע מציגה את כולם' : int(found.length) + ' לקוחות') + (newShown && cur !== 'new' ? ' · ' + cnt(newShown, 'לקוח חדש אחד מסומן', 'חדשים מסומנים') + ' בירוק ומופיעים ראשונים' : '');
    cards.push(this.card({ title: title, sub: sub, body: { isSearch: true, value: st.search || '', placeholder: 'חיפוש לפי שם או עיר', onSearch: function (e) { self.setState({ search: e && e.target ? e.target.value : '', clientPage: 0 }); } } }));
    // 20 a page.
    var PER = 10, pages = Math.max(1, Math.ceil(found.length / PER)), page = Math.min(st.clientPage || 0, pages - 1);
    // The portal's usual pagination row (TabPagination): Page X of Y, Previous / Next.
    var pager = pages > 1 ? { isPager: true, page: page + 1, total: found.length, pageSize: PER, onPage: function (n) { self.setState({ clientPage: n - 1 }); } } : null;
    cards.push(this.card({ body: [this.table(['לקוח', 'עיר', 'מקור', 'רכישות', cur === 'risk' ? 'למה בסיכון' : 'קנייה אחרונה', 'הכניס', 'עמלות Stripe'], found.slice(page * PER, (page + 1) * PER).map(function (c) {
      var last = c.enr.slice().sort(function (a, b) { return b.start - a.start; })[0];
      var fresh = !!isNew[c.i];
      return { hl: fresh ? 'var(--ins-green-bg)' : '', cells: [{ text: (fresh ? 'חדש · ' : '') + c.name, pick: function () { self.setState({ client: c.i }); } }, d.cities[c.city][0] === 'לא ידוע' ? '—' : d.cities[c.city][0], d.sources[c.src], int(c.enr.length), cur === 'risk' ? why(c) : last ? d.P[last.p].name.slice(0, 28) + ' · ' + dLabel(last.start) : '—', { text: money(c.life), bold: true }, c.fees ? money2(c.fees) : '—'] };
    }))].concat(pager ? [pager] : []) }));
    return { title: 'לקוחות', subtitle: 'מי חדש, מי פעיל, מי בסיכון, ואת מי אפשר להחזיר', cards: cards };
  }

  collect(d, r) {
    var self = this, t = d.today, F = this.facts(d);
    var fails = d.FAIL.filter(function (f) { return f.day >= r.s && f.day <= r.e; });
    var rec = fails.filter(function (f) { return f.rec >= 0; });
    // Each card charge is one attempt. A charge that failed and was collected
    // later is already among the card payments, so only the still-open
    // failures are added; the collected ones are first-time failures too.
    var attempts = payCount(d.PAY.filter(function (p) { return p.day >= r.s && p.day <= r.e && p.method === 0; })) + fails.filter(function (f) { return f.rec < 0; }).length;
    var avgDays = rec.length ? sum(rec, function (f) { return f.rec - f.day; }) / rec.length : 0;
    var cards = [];
    cards.push(this.card({ body: this.kpis([
      { label: 'חיובים שעברו בפעם הראשונה', value: pct(attempts - fails.length, attempts), note: int(fails.length) + ' נכשלו מתוך ' + int(attempts), tone: 'green' },
      { label: 'נכשלו ואז הצליחו', value: pct(rec.length, fails.length), note: 'בממוצע אחרי ' + avgDays.toFixed(1) + ' ימים', tone: 'purple' },
      { label: 'עדיין פתוח', value: money(sum(F.openFails, function (f) { return f.amt; }) + sum(F.overdue, function (s) { return s.amt; })), note: (F.openFails.length + F.overdue.length) + ' תשלומים', tone: 'orange' },
      d.hasExp && { label: 'כרטיסים שפגים ב־45 יום', value: int(F.expiring.length), note: 'לקוחות עם עוד תשלומים', tone: 'gray' },
      { label: 'מחלוקות שצריך לענות', value: int(d.DIS.filter(function (x) { return x.st === 0 && !x.sent; }).length), note: d.DIS.length + ' בסך הכול', tone: d.DIS.some(function (x) { return x.st === 0 && !x.sent; }) ? 'red' : 'gray' }
    ]) }));
    // aging
    var ages = [[1, 7], [8, 30], [31, 60], [61, 9999]];
    var open = F.openFails.map(function (f) { return { age: t - f.day, amt: f.amt }; }).concat(F.overdue.map(function (s) { return { age: t - s.day, amt: s.amt }; }));
    cards.push(this.card({ title: 'כמה זמן החוב פתוח', sub: 'ככל שמחכים, קשה יותר לגבות', span: 'narrow', body: this.meters(ages.map(function (a) { var l = open.filter(function (x) { return x.age >= a[0] && x.age <= a[1]; }); return { name: a[1] > 999 ? 'מעל 60 יום' : a[0] + '–' + a[1] + ' ימים', value: money(sum(l, function (x) { return x.amt; })) + ' · ' + l.length, v: sum(l, function (x) { return x.amt; }), color: a[0] > 30 ? '#c2452e' : '#e08a2b' }; })) }));
    // failures per month
    var mi = mOf(t), series = [];
    for (var m = mi - 11; m <= mi; m++) { (function (m) { var l = d.FAIL.filter(function (f) { return mOf(f.day) === m; }); var ok = l.filter(function (f) { return f.rec >= 0; }); series.push({ label: mLabel(m), tip: mLabel(m) + ': ' + l.length + ' נכשלו · ' + ok.length + ' הוחזרו', segs: [{ v: ok.length, color: '#2f9e64' }, { v: l.length - ok.length, color: '#c2452e' }] }); })(m); }
    cards.push(this.card({ title: 'חיובים שנכשלו, חודש־חודש', sub: 'ירוק: נגבה בסוף · אדום: עדיין לא', span: 'wide', body: this.bars(series, { h: 160 }) }));
    var items = F.openFails.slice().sort(function (a, b) { return b.amt - a.amt; }).slice(0, 6).map(function (f) { var c = d.C[f.e.c]; return { tone: 'red', title: c.name + ' · ' + money(f.amt), sub: d.P[f.e.p].name + ' · נכשל ב־' + dLabel(f.day), actions: [{ label: 'כרטיס אחר', pick: self.doAct('כרטיס אחר', self.schAct('retry', f, d)) }, { label: 'לנסות שוב', pick: self.doAct('לנסות שוב', self.schAct('retry', f, d)) }] }; });
    cards.push(this.card({ title: 'לגבות עכשיו', sub: 'הסכומים הגדולים קודם', span: 'wide', body: this.list(items, 'לכל ' + F.openFails.length + ' החיובים ←', function () { self.setState({ allSt: 'failed', allN: 50 }); }) }));
    if (d.hasExp) cards.push(this.card({ title: 'כרטיסים שפגים בקרוב', span: 'narrow', body: this.list(F.expiring.slice(0, 5).map(function (c) { return { tone: 'gray', title: c.name, sub: 'פג ב־' + dLabel(c.exp), actions: [{ label: 'בקשת כרטיס', pick: self.doAct('בקשת כרטיס', { type: 'cardLink', userId: c.id }) }] }; }), '') }));
    var rank = function (x) { return x.st === 0 && !x.sent ? 0 : x.st === 0 || x.st === 3 ? 1 : 2; };
    var dis = d.DIS.slice().sort(function (a, b) { return rank(a) - rank(b) || b.day - a.day; });
    cards.push(this.card({ title: 'מחלוקות בבנק', sub: dis.length + ' בסך הכול', span: 'half', body: this.list(dis.length ? dis.map(function (x) { return self.disputeItem(d, x); }) : [{ tone: 'gray', title: 'אין מחלוקות', sub: 'כשלקוח יפתח מחלוקת בבנק היא תופיע כאן' }]) }));
    cards.push(this.allPayments(d, r));
    cards.push(this.card({ title: 'ייצוא', span: 'half', body: this.list([
      { tone: 'gray', title: 'כל תנועות הכסף בתקופה', sub: 'תשלומים, החזרים, נכשלו, באיחור · לפי הסינון שבחרתם', actions: [{ label: 'Excel', pick: self.doAct('Excel', { type: 'exportMoves' }) }] },
      { tone: 'gray', title: 'תשלומים מתוכננים', sub: 'מה ייגבה ומתי', actions: [{ label: 'Excel', pick: self.doAct('Excel', { type: 'exportPlanned' }) }] }
    ]) }));
    return { title: 'גבייה', subtitle: 'כמה עובר, מה נתקע, ומה לגבות עכשיו', cards: cards };
  }

  marketing(d, r, go) {
    var self = this;
    var fun = d.FUN.filter(function (f) { return f.mi >= mOf(r.s) && f.mi <= mOf(r.e); });
    var enrP = d.E.filter(function (e) { return e.start >= r.s && e.start <= r.e; });
    var rows = d.sources.map(function (s, si) {
      var f = fun.filter(function (x) { return x.s === si; });
      var visits = sum(f, function (x) { return x.visits; }), started = sum(f, function (x) { return x.started; });
      var paidE = enrP.filter(function (e) { return d.C[e.c].src === si; });
      var rev = sum(d.PAY.filter(function (p) { return p.day >= r.s && p.day <= r.e && d.C[p.e.c].src === si; }), function (p) { return p.net; });
      var cl = d.C.filter(function (c) { return c.src === si && c.first >= r.s && c.first <= r.e; });
      return { s: s, si: si, visits: visits, started: started, paid: paidE.length, rev: rev, perVisit: visits ? rev / visits : 0, ltv: cl.length ? sum(cl, function (c) { return c.life; }) / cl.length : 0 };
    }).sort(function (a, b) { return b.rev - a.rev; });
    var best = rows.slice().sort(function (a, b) { return b.perVisit - a.perVisit; })[0];
    var cards = [];
    cards.push(this.card({ title: 'בשורה התחתונה', body: this.text([
      [{ text: rows[0].s, b: true }, ' מביא הכי הרבה כסף (' + money(rows[0].rev) + '), אבל ', { text: best.s, b: true }, ' מביא הכי הרבה ', { text: money(best.perVisit) + ' לכל ביקור', b: true, color: 'var(--ins-green)' }, '.'],
      ['כל המספרים כאן מתחברים: ביקור בדף ← הרשמה ← תשלום ← כמה הלקוח הכניס מאז.']
    ]) }));
    cards.push(this.card({ title: 'ממקור ועד כסף', sub: r.label, body: this.table(['מקור', 'ביקורים', 'התחילו הרשמה', 'שילמו', 'המרה', 'הכנסה', 'הכנסה לביקור', 'לקוח חדש שווה'], rows.map(function (x) { return { cells: [{ text: x.s, pick: go('explore', { by: 'product', filters: [{ fk: function (rec) { return d.C[rec.e.c].src; }, v: x.si, label: 'מקור: ' + x.s }] }) }, int(x.visits), int(x.started), int(x.paid), pct(x.paid, x.visits), { text: money(x.rev), bold: true }, money(x.perVisit), money(x.ltv)] }; })) }));
    var camp = d.campaigns.map(function (cn, ci) { var cl = d.C.filter(function (c) { return c.camp === ci && c.first >= r.s && c.first <= r.e; }); return { name: cn, v: sum(cl, function (c) { return c.life; }), n: cl.length }; }).sort(function (a, b) { return b.v - a.v; });
    cards.push(this.card({ title: 'קמפיינים', sub: 'כמה הכניסו הלקוחות שכל קמפיין הביא', span: 'half', body: this.meters(camp.map(function (c) { return { name: c.name + ' · ' + c.n, value: money(c.v), v: c.v, color: '#c2457a' }; })) }));
    var byP = groupBy(fun, function (f) { return f.p; });
    cards.push(this.card({ title: 'המרה לפי מוצר', sub: 'מתוך מי שהתחיל הרשמה, כמה שילמו', span: 'half', body: this.meters(Object.keys(byP).map(function (p) { var st2 = sum(byP[p], function (f) { return f.started; }); var paid = enrP.filter(function (e) { return e.p === +p; }).length; return { name: d.P[p].name, value: pct(paid, st2), v: st2 ? paid / st2 : 0, pick: go('products', { product: +p }) }; }).sort(function (a, b) { return b.v - a.v; })) }));
    return { title: 'שיווק ומקורות', subtitle: 'מאיפה מגיעים הלקוחות, ומי מהם שווה הכי הרבה', cards: cards };
  }

  coaching(d, r) {
    var self = this, t = d.today;
    var ses = d.SES.filter(function (s) { return s.day >= r.s && s.day <= r.e; });
    var rows = d.coaches.map(function (name, ci) {
      var l = ses.filter(function (s) { return s.coach === ci; });
      var held = l.filter(function (s) { return s.st === 0; }).length, no = l.filter(function (s) { return s.st === 2; }).length;
      var cl = {}; l.forEach(function (s) { cl[s.e.c] = 1; });
      return { name: name, held: held, no: no, cancel: l.filter(function (s) { return s.st === 1; }).length, rev: sum(l, function (s) { return s.charged; }), clients: Object.keys(cl).length };
    }).sort(function (a, b) { return b.rev - a.rev; });
    var ending = d.E.filter(function (e) { return e.type === 'coaching' && e.status === 0 && e.next.length <= 1; });
    var cards = [];
    cards.push(this.card({ body: this.kpis([
      { label: 'מפגשים שהתקיימו', value: int(sum(rows, function (x) { return x.held; })), note: r.label, tone: 'purple' },
      { label: 'נגבה על מפגשים', value: money(sum(rows, function (x) { return x.rev; })), note: 'כל מפגש נגבה כשהוא מתקיים', tone: 'green' },
      { label: 'לא הגיעו', value: pct(sum(rows, function (x) { return x.no; }), sum(rows, function (x) { return x.held + x.no; })), note: int(sum(rows, function (x) { return x.no; })) + ' מפגשים', tone: 'orange' },
      { label: 'חבילות שנגמרות', value: int(ending.length), note: 'נשאר מפגש אחד או אף אחד', tone: 'gray' }
    ]) }));
    cards.push(this.card({ title: 'המלווים', sub: r.label, span: 'wide', body: this.table(['מלווה', 'לקוחות', 'מפגשים', 'לא הגיעו', 'בוטלו', 'נגבה'], rows.map(function (x) { return { cells: [{ text: x.name, bold: true }, int(x.clients), int(x.held), { text: pct(x.no, x.held + x.no), color: x.no / Math.max(1, x.held + x.no) > 0.12 ? 'var(--ins-red)' : 'hsl(var(--foreground))' }, int(x.cancel), { text: money(x.rev), bold: true }] }; })) }));
    cards.push(this.card({ title: 'חבילות שנגמרות', sub: 'הציעו עוד מפגשים לפני שנגמר', span: 'narrow', body: this.list(ending.slice(0, 5).map(function (e) { return { tone: 'purple', title: d.C[e.c].name, sub: d.P[e.p].name + ' · ' + d.coaches[e.coach], actions: [{ label: 'הצעת עוד מפגשים', pick: self.doAct('הצעת עוד מפגשים', { type: 'coaching', enrollmentId: e.id }) }] }; }), ending.length > 5 ? 'לכל ' + ending.length + ' ←' : '', self.doAct('', { type: 'go', href: '/admin/coaching' })) }));
    return { title: 'ליווי ומלווים', subtitle: 'מפגשים, הגעה, וכמה כל מלווה מכניס', cards: cards };
  }

  client(d, r, go, ci) {
    var self = this, st = this.state, c = d.C[ci], t = d.today, F = this.facts(d);
    var enr = c.enr.slice().sort(function (a, b) { return b.start - a.start; });
    var pays = [], fails = [], sch = [];
    enr.forEach(function (e) { pays = pays.concat(e.pays); fails = fails.concat(e.fails); sch = sch.concat(e.next); });
    var refunds = sum(pays, function (p) { return p.ref; });
    var openDebt = sum(fails.filter(function (f) { return f.rec < 0; }), function (f) { return f.amt; }) + sum(sch.filter(function (s) { return s.st === 1; }), function (s) { return s.amt; });
    var upcoming = sch.filter(function (s) { return s.st === 0; });
    var seg = this.segments(d), segName = '—';
    [['new', 'חדש'], ['active', 'פעיל'], ['risk', 'בסיכון'], ['sleeping', 'רדום'], ['lost', 'אבוד']].forEach(function (x) { if (seg[x[0]].indexOf(c) >= 0) segName = x[1]; });
    var cards = [];
    cards.push(this.card({ body: this.kpis([
      { label: 'הכניס מאז ומעולם', value: money(c.life), note: (refunds ? 'אחרי ' + money(refunds) + ' החזרים' : 'בלי החזרים') + (fees(pays).known ? ' · ' + feeLine(pays) : ''), tone: 'green' },
      { label: 'רכישות', value: int(enr.length), note: enr.filter(function (e) { return e.status === 0 || e.status === 3; }).length + ' פעילות עכשיו', tone: 'purple' },
      { label: 'עוד ייכנס', value: money(sum(upcoming, function (s) { return s.amt; })), note: upcoming.length + ' חיובים מתוכננים', tone: 'gray' },
      { label: 'פתוח / באיחור', value: money(openDebt), note: openDebt ? 'יש מה לגבות' : 'הכול שולם', tone: openDebt ? 'orange' : 'gray' },
      { label: 'מצב', value: segName, note: c.email || '', tone: segName === 'בסיכון' ? 'red' : 'gray' }
    ]) }));
    // recommended next step
    var hasType = function (ty) { return enr.some(function (e) { return e.type === ty; }); };
    var club = enr.filter(function (e) { return e.type === 'club' && (e.status === 0 || e.status === 3); })[0];
    var tip;
    if (fails.some(function (f) { return f.rec < 0; })) tip = ['יש חיוב שנכשל ולא נגבה. ', { text: 'לנסות שוב או לבקש כרטיס אחר', b: true }, '.'];
    else if (club && F.lastAtt(club) < 0.4) tip = ['במועדון, אבל לא הגיע לרוב המפגשים בחודשיים האחרונים. ', { text: 'שיחה אישית', b: true }, ' לפני שיעזוב.'];
    else if (enr.some(function (e) { return e.type === 'course' && e.status === 1; }) && !hasType('program')) tip = ['סיים קורס התמחות ועוד לא בתוכנית ההכשרה: ', { text: 'הצעה לתוכנית ההכשרה', b: true }, '.'];
    else if (club && F.lastAtt(club) >= 0.8 && !hasType('course')) tip = ['פעיל מאוד במועדון ובלי קורס: ', { text: 'הצעה לקורס התמחות', b: true }, '.'];
    else if (c.last < t - 180) tip = ['לא קנה כלום מעל חצי שנה: ', { text: 'מייל "מתגעגעים"', b: true }, '.'];
    else tip = ['לקוח פעיל. ', { text: 'שום דבר דחוף', b: true }, '.'];
    cards.push(this.card({ title: 'הצעד הבא המומלץ', span: 'wide', stretch: true, body: this.text([tip]) }));
    cards.push(this.card({ title: 'פעולות', span: 'narrow', stretch: true, body: this.list([{ tone: 'white', title: c.name, sub: d.cities[c.city][0] + ' · ' + d.sources[c.src], actions: [{ label: 'חיוב כרטיס', pick: self.doAct('חיוב כרטיס', { type: 'chargeCard', clientId: c.id, clientName: c.name, clientEmail: c.email }) }] }]) }));
    // every purchase
    var panel = this.movePanel(d, c) || this.enrPanel(d, c);
    if (panel) cards.splice(1, 0, panel);
    cards.push(this.card({ title: 'כל הרכישות', sub: 'לחיצה על רכישה פותחת את הפעולות שלה', body: this.table(['מוצר', 'סוג', 'התחיל', 'אופן תשלום', 'מצב', 'שולם', 'עמלות Stripe', 'עוד ייכנס', 'מלווה'], enr.map(function (e) {
      var paid = sum(e.pays, function (p) { return p.net; }), rest = sum(e.next.filter(function (s) { return s.st === 0; }), function (s) { return s.amt; });
      var stc = e.status === 2 ? 'var(--ins-red)' : e.status === 0 ? 'var(--ins-green)' : e.status === 3 ? 'var(--ins-orange)' : 'hsl(var(--muted-foreground))';
      return { cells: [{ text: d.P[e.p].name, on: st.enrSel === e.i, pick: function () { self.setState({ enrSel: e.i, move: null }); } }, TYPE_HE[e.type], dLabel(e.start), PLAN_HE[e.plan], { text: STATUS_HE[e.status], color: stc, bold: true }, { text: money(paid), bold: true }, fees(e.pays).known ? money2(fees(e.pays).fee) : '—', rest ? money(rest) : '—', e.coach >= 0 ? d.coaches[e.coach] : '—'] };
    }).concat([{ foot: true, cells: [{ text: 'סה״כ', bold: true }, '', '', '', '', { text: money(c.life), bold: true }, fees(pays).known ? money2(fees(pays).fee) : '—', money(sum(upcoming, function (s) { return s.amt; })), ''] }])) }));
    // every money movement
    var ev = [];
    pays.forEach(function (p) { if (!p.refundOnly) ev.push({ t: 'pay', i: p.i, day: p.day, prod: d.P[p.e.p].name, kind: 'תשלום', amt: p.amt, note: (p.method ? 'ידני' : 'כרטיס') + (p.feeKnown && p.fee ? ' · עמלת Stripe ' + money2(p.fee) : ''), color: 'var(--ins-green)' }); if (p.ref) ev.push({ t: 'refund', i: p.i, day: p.day, prod: d.P[p.e.p].name, kind: 'החזר', amt: -p.ref, note: 'הוחזר ללקוח', color: 'hsl(var(--muted-foreground))' }); });
    fails.forEach(function (f) { ev.push({ t: 'fail', i: f.i, day: f.day, prod: d.P[f.e.p].name, kind: 'נכשל', amt: f.amt, note: f.rec >= 0 ? 'נגבה ב־' + dLabel(f.rec) : 'עדיין פתוח', color: f.rec >= 0 ? 'var(--ins-orange)' : 'var(--ins-red)' }); });
    sch.forEach(function (s) { ev.push({ t: 'sch', i: s.i, day: s.day, prod: d.P[s.e.p].name, kind: s.st === 3 ? 'בעיבוד' : s.st === 2 ? 'מושהה' : s.st ? 'באיחור' : 'מתוכנן', amt: s.amt, note: s.st === 3 ? 'מתעדכן בעוד כמה שניות' : s.st === 2 ? 'התשלומים מושהים' : s.st ? Math.max(1, t - s.day) + ' ימים' : 'ייגבה אוטומטית', color: s.st === 3 ? '#3b78c4' : s.st === 2 ? 'hsl(var(--muted-foreground))' : s.st ? 'var(--ins-red)' : 'hsl(var(--primary))' }); });
    ev.sort(function (a, b) { return b.day - a.day; });
    cards.push(this.card({ title: 'כל תנועות הכסף', sub: int(ev.length) + ' תנועות' + (ev.length > 30 ? ' · מוצגות 30 האחרונות' : ''), span: 'wide', body: this.table(['תאריך', 'מוצר', 'מה', 'סכום', 'פרטים'], ev.slice(0, 30).map(function (x) { var on = st.move && st.move.t === x.t && st.move.i === x.i; return { cells: [{ text: dLabel(x.day) + ' ←', on: on, pick: function () { self.setState({ move: { t: x.t, i: x.i }, enrSel: null }); } }, x.prod.slice(0, 34), { text: x.kind, color: x.color, bold: true }, { text: money(x.amt), bold: true }, x.note] }; })) }));
    // coaching sessions and club attendance
    var ses = d.SES.filter(function (s) { return s.e.c === ci; }).sort(function (a, b) { return b.day - a.day; });
    if (ses.length) cards.push(this.card({ title: 'מפגשי ליווי', sub: ses.filter(function (s) { return s.st === 0; }).length + ' התקיימו · ' + ses.filter(function (s) { return s.st === 2; }).length + ' לא הגיע', span: 'narrow', body: this.table(['תאריך', 'מלווה', 'מצב', 'נגבה'], ses.slice(0, 10).map(function (s) { return { cells: [dLabel(s.day), d.coaches[s.coach], { text: ['התקיים', 'בוטל', 'לא הגיע'][s.st], color: ['var(--ins-green)', 'hsl(var(--muted-foreground))', 'var(--ins-red)'][s.st], bold: true }, s.charged ? money(s.charged) : '—'] }; })) }));
    var att = []; enr.forEach(function (e) { e.att.forEach(function (a) { att.push(a); }); });
    if (att.length) cards.push(this.card({ title: 'הגעה למפגשי המועדון', sub: '6 החודשים האחרונים', span: 'narrow', body: this.meters(att.slice(-6).reverse().map(function (a) { return { name: mLabel(a.mi), value: a.att + ' מתוך ' + a.off, v: a.att, color: a.att / a.off < 0.5 ? '#c2452e' : '#2f9e64' }; })) }));
    var ct = new Date(EPOCH + c.first * DAY);
    return { title: c.name, subtitle: d.cities[c.city].join(', ') + ' · הגיע מ' + d.sources[c.src] + ' (' + d.campaigns[c.camp] + ') · לקוח מאז ' + HM[ct.getUTCMonth()] + ' ' + ct.getUTCFullYear(), back: true, cards: cards };
  }

  // A money movement, opened: every action that fits its state (what the
  // Planned / Done drawers, Attention and the refund dialog do today).
  movePanel(d, c) {
    var self = this, mv = this.state.move, t = d.today;
    if (!mv) return null;
    var A = function (label) { var act = actFor(label); return act ? { label: label, pick: self.doAct(label, act) } : null; };
    var actFor = function (label) {
      var refund = { type: 'refund', refundId: rec.refundId, amount: rec.amt, refunded: rec.ref, userName: c.name, productName: d.P[rec.e.p].name };
      return ({
        'פתיחה ב־Stripe': rec.intent ? { type: 'stripe', intent: rec.intent } : null,
        'החזר חלקי': refund, 'החזר מלא': refund,
        // Needs a portal account: not offered for someone who paid without one.
        'קישור לעדכון כרטיס': c.id ? { type: 'cardLink', userId: c.id, enrollmentId: rec.e.id } : null,
        'רישום תשלום ידני': self.schAct('manual', rec, d),
        'כרטיס אחר': self.schAct('retry', rec, d), 'לנסות שוב': self.schAct('retry', rec, d),
        'שינוי תוכנית התשלומים': { type: 'restructure', enrollmentId: rec.e.id },
        'שינוי מועד': self.schAct('adjust', rec, d),
        'שינוי הכרטיס לתשלומים הבאים': { type: 'changeCard', scheduleId: rec.id, userName: c.name },
        'לחייב עכשיו': self.schAct(late ? 'retry' : 'chargeNow', rec, d)
      })[label] || null;
    };
    var rec, title, sub, tone, actions, late;
    if (mv.t === 'pay' || mv.t === 'refund') {
      rec = d.PAY[mv.i]; if (!rec || rec.e.c !== c.i) return null;
      var left = rec.amt - rec.ref;
      title = (mv.t === 'refund' ? 'החזר · ' + money(rec.ref) : 'תשלום · ' + money(rec.amt)) + ' · ' + dLabel(rec.day);
      sub = d.P[rec.e.p].name + ' · ' + (rec.method ? 'נרשם ידנית' : 'כרטיס') + (rec.ref ? ' · הוחזרו ' + money(rec.ref) : '') + (rec.intent ? ' · ' + rec.intent : '');
      tone = mv.t === 'refund' ? 'gray' : 'green';
      actions = left > 0 ? [A('פתיחה ב־Stripe', 'נפתח ב־Stripe.'), A('החזר חלקי', 'נפתח חלון החזר: סכום (עד ' + money(left) + ') וסיבה.'), A('החזר מלא', 'נפתח חלון החזר מלא של ' + money(left) + ' עם סיבה.')] : [A('פתיחה ב־Stripe', 'נפתח ב־Stripe.')];
    } else if (mv.t === 'fail') {
      rec = d.FAIL[mv.i]; if (!rec || rec.e.c !== c.i) return null;
      title = 'חיוב שנכשל · ' + money(rec.amt) + ' · ' + dLabel(rec.day);
      sub = d.P[rec.e.p].name + ' · ' + (rec.rec >= 0 ? 'נגבה בסוף ב־' + dLabel(rec.rec) : 'עדיין לא נגבה') + (rec.reason ? ' · סיבה: ' + rec.reason : '') + (rec.tries ? ' · ' + rec.tries + ' ניסיונות' : '');
      tone = rec.rec >= 0 ? 'gray' : 'red';
      actions = rec.rec >= 0 ? [A('פתיחה ב־Stripe', 'נפתח ב־Stripe.')] : [A('קישור לעדכון כרטיס', 'נשלח ללקוח קישור לעדכון הכרטיס.'), A('רישום תשלום ידני', 'נפתח רישום תשלום: אמצעי, אסמכתא, הערות.'), A('כרטיס אחר', 'נפתח חלון חיוב: בחירת כרטיס והסכמת הלקוח.'), A('לנסות שוב', 'נפתח חלון "לנסות שוב": בחירת כרטיס והסכמת הלקוח.')];
    } else {
      rec = d.SCH[mv.i]; if (!rec || rec.e.c !== c.i) return null;
      late = rec.st === 1;
      title = (late ? 'באיחור ' + Math.max(1, t - rec.day) + ' ימים' : 'מתוכנן ל־' + dLabel(rec.day)) + ' · ' + money(rec.amt);
      sub = d.P[rec.e.p].name + ' · ' + PLAN_HE[rec.e.plan] + (late ? ' · לא נגבה' : rec.st === 2 ? ' · מושהה' : ' · ייגבה אוטומטית');
      tone = late ? 'orange' : 'purple';
      if (rec.st === 3) { title = 'החיוב בעיבוד · ' + money(rec.amt); sub = d.P[rec.e.p].name + ' · מתעדכן בעוד כמה שניות'; tone = 'gray'; actions = []; }
      else actions = [].concat(rec.e.id ? [A('שינוי תוכנית התשלומים')] : []).concat([A('שינוי מועד', 'נפתח שינוי מועד לתשלום הזה.'), A('שינוי הכרטיס לתשלומים הבאים', 'נפתחה בחירת כרטיס ברירת מחדל.'), A('רישום תשלום ידני', 'נפתח רישום תשלום: אמצעי, אסמכתא, הערות.')]).concat(late ? [A('לחייב עכשיו', 'נפתח חלון חיוב: בחירת כרטיס והסכמת הלקוח.')] : [A('לחייב עכשיו', 'נפתח חלון חיוב: בחירת כרטיס והסכמת הלקוח.')]);
    }
    return this.card({ title: 'התנועה שנבחרה', sub: 'כל הפעולות שמתאימות לה', strong: true, body: this.list([{ tone: tone, title: title, sub: sub, actions: actions }], 'סגירה', function () { self.setState({ move: null }); }) });
  }

  // A purchase (enrollment), opened: what the enrollment drawer and the
  // coaching package drawer do today, plus pause / resume.
  enrPanel(d, c) {
    var self = this, ei = this.state.enrSel;
    if (ei === null || ei === undefined) return null;
    var e = d.E[ei]; if (!e || e.c !== c.i) return null;
    var A = function (label) { var act = actFor(label); return act ? { label: label, pick: self.doAct(label, act) } : null; };
    var enrAct = e.id ? { type: 'enrollment', enrollmentId: e.id } : null;
    var actFor = function (label) {
      if (label === 'פרטי תוכנית התשלומים') return e.id ? { type: 'enrollment', enrollmentId: e.id } : null;
      if (label === 'חידוש התשלומים') return { type: 'resume', enrollmentId: e.id };
      if (label === 'השהיית התשלומים') return { type: 'pause', enrollmentId: e.id };
      if (label === 'המחיר בהגדרות') return d.P[e.p].id ? { type: 'go', href: '/admin/payments/products/' + d.P[e.p].id } : null;
      if (e.type === 'coaching' && ['הורדת החוזה', 'ביטול החבילה', 'הצעת מפגשים נוספים', 'ניסיון חוזר לחיוב מפגש', 'המפגש התקיים (גבייה)'].indexOf(label) >= 0) return e.id ? { type: 'coaching', enrollmentId: e.id } : null;
      return enrAct;
    };
    var paused = e.next.some(function (s) { return s.st === 2; });
    var paid = sum(e.pays, function (p) { return p.net; });
    var items = [{ tone: 'purple', title: d.P[e.p].name + ' · ' + STATUS_HE[e.status], sub: 'התחיל ' + dLabel(e.start) + ' · ' + PLAN_HE[e.plan] + ' · שולם ' + money(paid) + (fees(e.pays).known ? ' (עמלות Stripe ' + money2(fees(e.pays).fee) + ')' : '') + (e.next.length ? ' · עוד ' + e.next.length + ' חיובים מתוכננים' : ''),
      actions: [{ label: 'לעמוד המוצר', pick: function () { self.setState({ tab: 'products', product: e.p, client: null, enrSel: null }); } }, A('פרטי תוכנית התשלומים', 'נפתחו כל התשלומים של ההרשמה, עם תאריכים וסכומים.')] }];
    var money_ = !e.id ? [] : [A('שליחת הקישור שוב', 'נפתח שליחת קישור ההרשמה, עם בחירת שפה.'), A('איפוס ההרשמה', 'נפתח איפוס: אפשר לאפס חתימה ו/או תשלום.')];
    if (e.id && (e.status === 0 || e.status === 3)) money_ = money_.concat([paused ? A('חידוש התשלומים', 'התשלומים חודשו.') : A('השהיית התשלומים', 'התשלומים הושהו עד שתחדשו.'), A('ביטול עם החזר', 'נפתח ביטול: סיבה וסכום החזר (עד ' + money(paid) + '). התשלומים הבאים מתבטלים.')]);
    if (money_.length) items.push({ tone: 'gray', title: 'ההרשמה', sub: 'קישור, איפוס, השהיה וביטול', actions: money_ });
    if (e.type === 'coaching') items.push({ tone: 'gray', title: 'חבילת הליווי', sub: 'כל מפגש נגבה כשהוא מתקיים', actions: [A('הורדת החוזה', 'יורד החוזה החתום כ־PDF.'), A('ביטול החבילה', 'החבילה בוטלה.'), A('הצעת מפגשים נוספים', 'נפתחה הצעה: מספר מפגשים, מחיר או מתנה, והודעה. הלקוח מאשר בפורטל.'), A('ניסיון חוזר לחיוב מפגש', 'החיוב של המפגש נשלח שוב.'), A('המפגש התקיים (גבייה)', 'המפגש סומן כהתקיים, והכרטיס חויב.')] });
    if (e.type === 'club') items.push({ tone: 'gray', title: 'המנוי', sub: 'מחיר נוכחי ' + money(d.P[e.p].price) + ' · המחיר נקבע במוצר', actions: [A('המחיר בהגדרות', 'עובר להגדרות כסף → מוצרים ומחירים.')] });
    return this.card({ title: 'הרכישה שנבחרה', sub: 'כל הפעולות שלה', strong: true, body: this.list(items, 'סגירה', function () { self.setState({ enrSel: null }); }) });
  }

  // Money settings: products and prices, payment plans, PDF template,
  // Keap history (until it is switched off), auto-detect rules.
  settings(d, r, go) {
    var self = this;
    var G = function (label, href) { return { label: label, pick: self.doAct(label, { type: 'go', href: href }) }; };
    var MODEL = ['תשלום אחד', 'בתשלומים', 'מנוי חודשי', 'לפי מפגש'];
    var cards = [];
    var real = d.P.filter(function (p) { return p.id; });
    cards.push(this.card({ title: 'מוצרים ומחירים', sub: 'לחיצה על מוצר פותחת את אשף העריכה', body: this.table(['מוצר', 'סוג', 'מחיר', 'פעילים', 'קישור להרשמה'], real.map(function (p) {
      var active = d.E.filter(function (e) { return e.p === p.i && (e.status === 0 || e.status === 3); }).length;
      return { cells: [{ text: p.name, pick: self.doAct('עריכה', { type: 'go', href: '/admin/payments/products/' + p.id }) }, TYPE_HE[p.type], money(p.price), int(active), { text: 'העתקה', pick: self.doAct('העתקה', { type: 'copy', path: '/enroll/product/' + p.id }) }] };
    })) }));
    cards.push(this.card({ title: 'הגדרות', span: 'half', body: this.list([
      { tone: 'gray', title: 'מוצרים', sub: 'כל המוצרים, מחירים ואופן תשלום', actions: [G('מוצר חדש', '/admin/payments/products/new'), G('פתיחה', '/admin/payments/products')] },
      { tone: 'gray', title: 'תוכניות תשלום', sub: 'תבניות שאפשר לבחור במוצר', actions: [G('תוכנית חדשה', '/admin/payments/plans/new'), G('פתיחה', '/admin/payments/plans')] },
      { tone: 'gray', title: 'קופונים', sub: 'קודי הנחה שהלקוח מקליד בשלב התשלום', actions: [G('פתיחה', '/admin/payments/coupons')] },
      { tone: 'gray', title: 'תבנית PDF לחשבונית וללוח התשלומים', sub: 'פרטי הארגון, מיתוג ולוגו, תחתית העמוד', actions: [G('פתיחה', '/admin/payments/pdf-template')] }
    ]) }));
    cards.push(this.card({ title: 'היסטוריית Keap', sub: 'ארכיון לקריאה בלבד, עד שנפסיק את Keap', span: 'half', body: this.list([
      { tone: 'gray', title: 'הזמנות ותשלומים מ־Keap', sub: 'חיפוש לפי שם, מייל, טלפון או מספר הזמנה', actions: [G('פתיחה', '/admin/payments/keap-history')] }
    ]) }));
    return { title: 'הגדרות כסף', subtitle: 'מוצרים ומחירים, תוכניות תשלום, תבנית ה־PDF וההיסטוריה מ־Keap', cards: cards };
  }

  // The Sales tab draws itself (SalesTab.tsx, with its own data: Keap and IPS).
  sales() { return { cards: [] }; }

  ask(d, r, go) {
    var self = this, st = this.state, t = d.today, mi = mOf(t), F = this.facts(d);
    var Q = [
      ['month', 'כמה הכנסנו החודש לעומת החודש שעבר?'],
      ['grow', 'איזה מוצר צומח הכי מהר?'],
      ['next30', 'כמה כסף צפוי להיכנס בחודש הקרוב?'],
      ['risk', 'מי בסיכון לעזוב את המועדון?']
    ];
    if (!d.hasAtt) Q = Q.filter(function (q) { return q[0] !== 'risk'; });
    var ans = null;
    if (st.q === 'month') { var now = new Date(EPOCH + t * DAY); var a = sum(d.PAY.filter(function (p) { return p.mi === mi; }), function (p) { return p.net; }), b = sum(d.PAY.filter(function (p) { return p.mi === mi - 1 && new Date(EPOCH + p.day * DAY).getUTCDate() <= now.getUTCDate(); }), function (p) { return p.net; }); var inM = d.PAY.filter(function (p) { return p.mi === mi; }); ans = { big: money(a), text: (b ? 'מתחילת החודש, לעומת ' + money(b) + ' באותם ימים בחודש שעבר (' + (a >= b ? 'עלייה' : 'ירידה') + ' של ' + pct(Math.abs(a - b), b) + ').' : 'מתחילת החודש. באותם ימים בחודש שעבר לא נכנס כסף, אז אין עם מה להשוות.') + (fees(inM).known ? ' ' + feeLine(inM) + '.' : '') }; }
    if (st.q === 'grow') { var g = d.P.map(function (p) { var c = sum(d.PAY.filter(function (x) { return x.e.p === p.i && x.mi >= mi - 2; }), function (x) { return x.net; }), q = sum(d.PAY.filter(function (x) { return x.e.p === p.i && x.mi >= mi - 5 && x.mi <= mi - 3; }), function (x) { return x.net; }); return { p: p, g: q ? (c - q) / q : 0, c: c }; }).sort(function (a, b) { return b.g - a.g; })[0]; ans = { big: g.p.name, text: 'עלה ב־' + Math.round(g.g * 100) + '% ב־3 החודשים האחרונים לעומת ה־3 שלפני (' + money(g.c) + ').' }; }
    if (st.q === 'source' && d.sources.length > 1) { var bs = groupBy(d.C, function (c) { return c.src; }); var best = Object.keys(bs).map(function (s) { return { s: d.sources[s], v: sum(bs[s], function (c) { return c.life; }) / bs[s].length, n: bs[s].length }; }).sort(function (a, b) { return b.v - a.v; })[0]; ans = { big: best.s, text: 'לקוח שמגיע מ' + best.s + ' מכניס בממוצע ' + money(best.v) + ' (' + best.n + ' לקוחות).' }; }
    if (st.q === 'next30') { var n30 = d.EXP.filter(function (s) { return s.day >= t && s.day <= monthAhead(t); }); var plan = sum(n30, function (s) { return s.amt; }); var sr = this.successRate(d); ans = { big: money(plan * sr.rate), text: 'עד ' + dLabel(monthAhead(t)) + ' מתוכננים ' + money(plan) + ' מ' + cnt(n30.length, 'חיוב אחד', 'חיובים', 'אפס חיובים') + '. ' + (sr.known ? 'בחצי השנה האחרונה ' + Math.round(sr.rate * 100) + '% מהחיובים עברו, אז כנראה ייכנסו בערך ' + money(plan * sr.rate) + '.' : 'עוד אין מספיק חיובים כדי לדעת כמה מהם נכשלים (' + cnt(sr.n, 'חיוב אחד', 'חיובים', 'אף חיוב') + ' בחצי השנה האחרונה), אז זה הסכום המלא.') }; }
    if (st.q === 'risk') { ans = { big: F.risk.length + ' חברים', text: 'הם לא הגיעו לרוב המפגשים בחודשיים האחרונים. חברים כאלה עוזבים פי כמה יותר. הרשימה המלאה בלשונית לקוחות → בסיכון.' }; }
    if (st.q === 'price') { var club = d.P.filter(function (p) { return p.type === 'club'; })[0]; var act = d.E.filter(function (e) { return e.p === club.i && (e.status === 0 || e.status === 3); }).length; ans = { big: '+' + money((act - 5) * 40 - act * club.price).replace('−', '') + ' לחודש', text: 'ל' + club.name + ' יש ' + act + ' חברים פעילים. גם אם 5 יעזבו בגלל המחיר, ההכנסה החודשית תעלה מ־' + money(act * club.price) + ' ל־' + money((act - 5) * 40) + '.' }; }
    var cards = [this.card({ title: 'שאלו את המערכת', sub: 'בחרו שאלה', body: { isAsk: true, questions: Q.map(function (q) { var on = st.q === q[0]; return { label: q[1], on: on, pick: function () { self.setState({ q: q[0] }); }, style: 'min-height: 40px; padding: 0 14px; border-radius: 999px; border: 1px solid ' + (on ? 'hsl(var(--primary))' : 'hsl(var(--border))') + '; background: ' + (on ? 'hsl(var(--primary))' : 'hsl(var(--card))') + '; color: ' + (on ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground))') + '; font-weight: ' + (on ? '600' : '500') + '; font-size: 14px; font-family: inherit; cursor: pointer;' }; }), hasAnswer: !!ans, q: ans ? pick(Q, st.q) : '', big: ans ? ans.big : '', answer: ans ? ans.text : '' } })];
    return { title: 'שאלה', subtitle: 'תשובה מהירה במילים, מהנתונים עצמם', cards: cards };
  }

  renderVals() {
    var self = this, st = this.state, d = st.d;
    var go = function (tab, extra) { return function () { self.setState(Object.assign({ tab: tab, drill: null, sel: {}, menu: null, client: null, move: null, enrSel: null, wiPrice: null, allN: 50 }, tab === 'products' ? {} : { product: null }, extra || {})); }; };
    var base = { loading: !d, ready: !!d, loadingNote: st.err ? 'שגיאה בטעינה: ' + st.err : 'טוענים את הנתונים…', toast: st.toast, hasToast: !!st.toast, act: { back: function () { if (self.state.client !== null && self.state.client !== undefined) self.setState({ client: null, move: null, enrSel: null }); else self.setState({ product: null }); } },
      headerActions: [['חיוב כרטיס', 'נפתח חלון "חיוב כרטיס": לקוח, כרטיס, סכום, עבור מה, שיוך להרשמה, והסכמת הלקוח.', true], ['רישום תשלום מחוץ לתוכנית', 'נפתח רישום תשלום ידני: לקוח, סכום, אמצעי (העברה, מזומן, צ׳ק), אסמכתא, שיוך להרשמה.', false]].map(function (a) { return { label: a[0], pick: function () { if (self.onAction) self.onAction({ type: a[2] ? 'chargeCard' : 'recordStandalone' }); }, style: BTN(a[2]) }; }) };
    if (!d) return base;
    var r = this.range(d);
    var F = this.facts(d);
    var tabsDef = [['today', 'היום'], ['sales', 'מכירות'], ['explore', 'חקירה חופשית'], ['products', 'מוצרים'], ['clients', 'לקוחות'], ['collect', 'גבייה'], ['coaching', 'ליווי'], ['ask', 'שאלה'], ['settings', 'הגדרות כסף']];
    var badge = { today: F.openFails.length + F.overdue.length, collect: F.openFails.length };
    if (d.sources.length > 1) tabsDef.splice(6, 0, ['marketing', 'שיווק ומקורות']);
    var tabs = tabsDef.map(function (x) { var on = st.tab === x[0]; return { label: x[1], hasBadge: !!badge[x[0]] && x[0] === 'today', badge: badge[x[0]] || 0, pick: go(x[0]), style: 'flex: none; min-height: 44px; padding: 0 14px; border: 0; background: none; font-weight: ' + (on ? '700' : '600') + '; font-size: 14px; font-family: inherit; color: ' + (on ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))') + '; box-shadow: ' + (on ? 'inset 0 -3px 0 hsl(var(--primary))' : 'none') + '; cursor: pointer; display: inline-flex; align-items: center;' }; });
    var periods = PERIODS_DEF.map(function (p) { var on = st.period === p[0]; return { label: p[1], pick: function () { self.setState({ period: p[0], drill: null }); }, on: on, style: PILL(on) }; });
    var inClient = st.client !== null && st.client !== undefined;
    var mod = inClient ? this.client(d, r, go, st.client) : this[st.tab](d, r, go);
    return Object.assign(base, {
      note: (d.sample ? 'נתוני דוגמה · ' : '') + int(d.C.length) + ' לקוחות · ' + int(d.E.length) + ' רכישות · ' + int(d.PAY.length) + ' תשלומים',
      isSales: !inClient && st.tab === 'sales',
      tabs: tabs, periods: periods, cards: mod.cards, title: mod.title || '', subtitle: mod.subtitle || '', hasTitle: !!mod.title, hasBack: !!mod.back, backLabel: inClient ? 'חזרה' : 'לכל המוצרים'
    });
  }
}
var PERIODS_DEF = [['month', 'החודש'], ['90d', '90 יום'], ['12m', '12 חודשים'], ['ytd', 'השנה'], ['all', 'מההשקה']];
