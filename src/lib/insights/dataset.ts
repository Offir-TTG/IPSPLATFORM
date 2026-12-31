import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { unlinkedRowId } from '@/lib/payments/unlinkedPayments';
import { getBusinessCurrency } from '@/lib/tenant/currency';
import { readMemberPrice } from '@/lib/payments/subscriptionPrice';
import { chargeAmount, readDiscount } from '@/lib/payments/discount';

/**
 * The data behind the admin's Money center (/admin/payments), in one compact
 * shape the page computes everything from: products, clients, enrollments,
 * payments (with refunds), declined charges (and whether they were collected
 * later), upcoming and late charges, coaching sessions and disputes.
 *
 * Rows are arrays (small to send); each list has a parallel list of the real
 * ids so the page's actions call the existing routes (charge, retry, refund,
 * record a payment, change a date…).
 *
 * Days are counted from 2018-01-01 (UTC), like the page expects.
 */
const EPOCH = Date.UTC(2018, 0, 1);
const DAY = 86400000;
/**
 * The day number of a date, in the business's own time zone: a payment at
 * 9pm in New York is that day, not the next one (as it is in UTC). A plain
 * date (YYYY-MM-DD, e.g. a scheduled date) is that date as it is.
 */
function makeDayOf(timezone: string | null | undefined) {
  let wall: Intl.DateTimeFormat | null = null;
  try { if (timezone) wall = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }); } catch { wall = null; }
  const fromDate = (ymd: string) => Math.floor((Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) - EPOCH) / DAY);
  return (iso: string | null | undefined) => {
    if (!iso) return -1;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fromDate(iso);
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return -1;
    return wall ? fromDate(wall.format(d)) : Math.floor((d.getTime() - EPOCH) / DAY);
  };
}
const monthOfDay = (day: number) => { const d = new Date(EPOCH + day * DAY); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** club | program | course | coaching | consult | lecture | workshop */
function typeOf(p: any): string {
  if (p?.payment_model === 'subscription') return 'club';
  const t = String(p?.type ?? '').toLowerCase();
  if (t === 'session_pack' || t === 'coaching') return 'coaching';
  if (t === 'program') return 'program';
  if (t === 'course') return 'course';
  if (t === 'lecture') return 'lecture';
  if (t === 'consultation' || t === 'consult') return 'consult';
  return 'workshop';
}

/** "14 Main St, Yonkers, NY 10701, USA" → ["Yonkers", "USA"];
 *  "יצחק שמיר, טירת כרמל, ישראל" (street, city, country) → ["טירת כרמל", "ישראל"] */
function placeOf(location: string | null | undefined): [string, string] {
  const parts = String(location ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return ['לא ידוע', 'לא ידוע'];
  const country = parts[parts.length - 1].replace(/\d+/g, '').trim() || 'לא ידוע';
  // US style has a state part ("NY 10701") before the country; otherwise the city is right before it.
  const stateLike = (s: string) => /^[A-Z]{2}(\s*\d{3,})?$/.test(s);
  const city = parts.length >= 4 || (parts.length === 3 && stateLike(parts[1])) ? parts[parts.length - 3] : parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  return [city || 'לא ידוע', country];
}

export async function buildInsightsDataset(db: SupabaseClient, tenantId: string) {
  const { data: tenantRow } = await db.from('tenants').select('timezone').eq('id', tenantId).maybeSingle();
  const dayOf = makeDayOf((tenantRow as any)?.timezone);
  const today = dayOf(new Date().toISOString());
  const [currency, products, enrollments, payments, schedules, sessions, disputes] = await Promise.all([
    getBusinessCurrency(tenantId),
    all<any>((a, b) => db.from('products').select('id, title, type, price, payment_model, payment_plan').eq('tenant_id', tenantId).order('id').range(a, b)),
    all<any>((a, b) => db.from('enrollments').select('id, user_id, product_id, status, created_at, enrolled_at, cancelled_at, completed_at, coach_id, total_amount, wizard_profile_data, next_payment_date, subscription_price, subscription_ends_at, subscription_paused_from, subscription_paused_until, payment_status, discount, payment_plan_id, payment_plan:payment_plans!enrollments_payment_plan_id_fkey(plan_type)').eq('tenant_id', tenantId).order('id').range(a, b)),
    all<any>((a, b) => db.from('payments').select('id, enrollment_id, user_id, amount, refunded_amount, refunded_at, status, paid_at, created_at, payment_method, payment_schedule_id, stripe_payment_intent_id, metadata').eq('tenant_id', tenantId).order('id').range(a, b)),
    all<any>((a, b) => db.from('payment_schedules').select('id, enrollment_id, amount, scheduled_date, paid_date, status, retry_count, last_error, updated_at, payment_number').eq('tenant_id', tenantId).order('id').range(a, b)),
    all<any>((a, b) => db.from('coaching_sessions').select('*').eq('tenant_id', tenantId).order('id').range(a, b)).catch(() => []),
    all<any>((a, b) => db.from('payment_disputes').select('*').eq('tenant_id', tenantId).order('id').range(a, b)).catch(() => []),
  ]);

  // Products (plus one for payments with no enrollment: a card charged by hand).
  const P: any[] = []; const productIds: string[] = []; const pIdx = new Map<string, number>();
  for (const p of products) { pIdx.set(p.id, P.length); productIds.push(p.id); P.push([p.title ?? '', typeOf(p), Number(p.price) || 0]); }
  const looseProduct = () => { if (!pIdx.has('__loose')) { pIdx.set('__loose', P.length); productIds.push(''); P.push(['חיוב חד־פעמי', 'consult', 0]); } return pIdx.get('__loose')!; };

  // Enrollments that are real purchases (not a link still waiting). One
  // still marked pending but already paid is a purchase too, and counts as
  // active (its status code falls back to active below).
  const paidPending = (e: any) => e.status === 'pending' && e.payment_status === 'paid';
  const live = enrollments.filter((e) => (['active', 'completed', 'cancelled', 'suspended'].includes(e.status) || paidPending(e)) && pIdx.has(e.product_id));
  const userIds = new Set<string>(live.map((e) => e.user_id).filter(Boolean));
  payments.forEach((p) => { if (p.user_id) userIds.add(p.user_id); });
  const coachIds = new Set<string>(live.map((e) => e.coach_id).filter(Boolean));
  const people = userIds.size || coachIds.size
    ? await all<any>((a, b) => db.from('users').select('id, email, first_name, last_name, location, created_at').in('id', [...userIds, ...coachIds]).range(a, b))
    : [];
  const person = new Map(people.map((u) => [u.id, u]));
  // The city and country typed at sign-up, for people with no saved location.
  const typedPlace = new Map<string, [string, string]>();
  for (const e of enrollments) {
    const w = e.wizard_profile_data; const city = String(w?.city ?? '').trim();
    if (e.user_id && city && !typedPlace.has(e.user_id)) typedPlace.set(e.user_id, [city, String(w?.country ?? '').trim() || 'לא ידוע']);
  }
  const nameOf = (u: any) => `${u?.first_name ?? ''} ${u?.last_name ?? ''}`.trim() || u?.email || 'לקוח';

  const cities: [string, string][] = []; const cityIdx = new Map<string, number>();
  const C: any[] = []; const clientIds: string[] = []; const clientEmails: string[] = []; const cIdx = new Map<string, number>();
  const clientOf = (uid: string) => {
    if (cIdx.has(uid)) return cIdx.get(uid)!;
    const u = person.get(uid);
    // What they typed at sign-up first (it names the city), else the saved address.
    const place = typedPlace.get(uid) ?? placeOf(u?.location); const key = place.join('|');
    if (!cityIdx.has(key)) { cityIdx.set(key, cities.length); cities.push(place); }
    cIdx.set(uid, C.length); clientIds.push(uid); clientEmails.push(u?.email ?? '');
    // [name, city, source, campaign, firstDay (set below), card expiry (unknown here)]
    C.push([nameOf(u), cityIdx.get(key)!, 0, 0, today, today + 100000]);
    return cIdx.get(uid)!;
  };
  // Someone who enrolled and paid but has no portal account yet: a client
  // made from what they typed in the enrollment form, one per email. No
  // client id, so nothing that needs an account (saved cards, card links) is
  // offered for them; their purchase still opens the enrollment.
  const guestOf = (e: any) => {
    const w = e.wizard_profile_data ?? {};
    const email = String(w.email ?? '').trim().toLowerCase();
    const key = `guest:${email || e.id}`;
    if (cIdx.has(key)) return cIdx.get(key)!;
    const city = String(w.city ?? '').trim();
    const place: [string, string] = city ? [city, String(w.country ?? '').trim() || 'לא ידוע'] : placeOf(null);
    const pk = place.join('|');
    if (!cityIdx.has(pk)) { cityIdx.set(pk, cities.length); cities.push(place); }
    cIdx.set(key, C.length); clientIds.push(''); clientEmails.push(email);
    C.push([`${w.first_name ?? ''} ${w.last_name ?? ''}`.trim() || email || 'לקוח', cityIdx.get(pk)!, 0, 0, today, today + 100000]);
    return cIdx.get(key)!;
  };
  const coaches: string[] = []; const coachIdx = new Map<string, number>();
  const coachOf = (id: string | null) => { if (!id) return -1; if (!coachIdx.has(id)) { coachIdx.set(id, coaches.length); coaches.push(nameOf(person.get(id))); } return coachIdx.get(id)!; };

  const schedByEnr = new Map<string, any[]>();
  schedules.forEach((s) => { const l = schedByEnr.get(s.enrollment_id) ?? []; l.push(s); schedByEnr.set(s.enrollment_id, l); });

  const RECEIVED = ['paid', 'succeeded', 'completed', 'refunded', 'partially_refunded'];
  const hasPayment = new Set<string>(payments.filter((p) => p.enrollment_id && RECEIVED.includes(p.status)).map((p) => p.enrollment_id));
  const E: any[] = []; const enrollmentIds: string[] = []; const eIdx = new Map<string, number>();
  const STATUS: Record<string, number> = { active: 0, completed: 1, cancelled: 2, suspended: 3 };
  for (const e of live) {
    // No account: only a purchase with money received counts (not an open link).
    if (!e.user_id && !hasPayment.has(e.id) && e.payment_status !== 'paid') continue;
    const ci = e.user_id ? clientOf(e.user_id) : guestOf(e);
    const pi = pIdx.get(e.product_id)!;
    const type = P[pi][1];
    const planType = one<any>(e.payment_plan)?.plan_type;
    const n = (schedByEnr.get(e.id) ?? []).length;
    const plan = type === 'club' || planType === 'subscription' ? 2 : type === 'coaching' || planType === 'per_session' ? 3 : n > 1 ? 1 : 0;
    const start = dayOf(e.enrolled_at || e.created_at);
    if (start < C[ci][4]) C[ci][4] = start;
    eIdx.set(e.id, E.length); enrollmentIds.push(e.id);
    E.push([ci, pi, start, STATUS[e.status] ?? 0, dayOf(e.cancelled_at || e.completed_at), plan, coachOf(e.coach_id), Math.round(Number(e.total_amount) || 0)]);
  }
  // A payment with no enrollment gets its own one-off purchase.
  const enrollmentFor = (p: any) => {
    if (p.enrollment_id && eIdx.has(p.enrollment_id)) return eIdx.get(p.enrollment_id)!;
    if (!p.user_id) return -1;
    const ci = clientOf(p.user_id);
    const d = dayOf(p.paid_at || p.created_at);
    if (d < C[ci][4]) C[ci][4] = d;
    const pi = looseProduct();
    E.push([ci, pi, d, 1, -1, 0, -1, Math.round(Number(p.amount) || 0)]); enrollmentIds.push('');
    return E.length - 1;
  };

  // Stripe's fee per payment (read on its own: before the stripe_fee column
  // exists this just comes back empty). null = not known yet.
  const feeById = new Map<string, number>();
  try {
    const fees = await all<any>((a, b) => db.from('payments').select('id, stripe_fee').eq('tenant_id', tenantId).not('stripe_fee', 'is', null).order('id').range(a, b));
    for (const r of fees) feeById.set(r.id, Number(r.stripe_fee) || 0);
  } catch { /* no fee column yet */ }

  // Payments received (refunds on them).
  const PAY: any[] = []; const paymentIds: string[] = []; const refundIds: string[] = []; const intents: string[] = [];
  for (const p of payments) {
    if (!['paid', 'succeeded', 'completed', 'refunded', 'partially_refunded'].includes(p.status)) continue;
    const ei = enrollmentFor(p); if (ei < 0) continue;
    const paidDay = dayOf(p.paid_at || p.metadata?.payment_date || p.created_at);
    const refunded = Number(p.refunded_amount) || 0;
    const manual = p.payment_method && p.payment_method !== 'card' ? 1 : 0;
    // A refund in a later month lowers that month, not the month of the
    // payment: a second row on the refund day, only the refund (flag 1).
    const refundDay = refunded > 0 && p.refunded_at ? dayOf(p.refunded_at) : -1;
    const later = refundDay >= 0 && monthOfDay(refundDay) !== monthOfDay(paidDay);
    const rows: any[][] = [[paidDay, ei, Number(p.amount) || 0, later ? 0 : refunded, manual, feeById.has(p.id) ? feeById.get(p.id)! : null]];
    if (later) rows.push([refundDay, ei, 0, refunded, manual, null, 1]);
    for (const row of rows) {
      PAY.push(row);
      paymentIds.push(p.id);
      // What the refund dialog takes: the schedule row, or the payment itself when it has none.
      refundIds.push(p.payment_schedule_id || unlinkedRowId(p.id));
      intents.push(p.stripe_payment_intent_id ?? '');
    }
  }

  // Declined charges (collected later or still open), and charges still to come.
  const FAIL: any[] = []; const failIds: string[] = []; const SCH: any[] = []; const scheduleIds: string[] = [];
  for (const s of schedules) {
    const ei = eIdx.get(s.enrollment_id); if (ei === undefined) continue;
    const due = dayOf(s.scheduled_date);
    // [day, purchase, amount, collected day (-1 open), attempts, the reason Stripe gave]
    if (s.status === 'failed') { FAIL.push([due, ei, Number(s.amount) || 0, -1, s.retry_count ?? 0, s.last_error ?? '']); failIds.push(s.id); continue; }
    if (s.status === 'paid' && (s.retry_count ?? 0) > 0) { FAIL.push([due, ei, Number(s.amount) || 0, dayOf(s.paid_date), s.retry_count ?? 0, s.last_error ?? '']); failIds.push(s.id); continue; }
    if (['pending', 'adjusted', 'processing', 'overdue', 'paused'].includes(s.status)) {
      // 0 coming, 1 late, 2 paused, 3 being processed
      SCH.push([due, ei, Number(s.amount) || 0, s.status === 'paused' ? 2 : s.status === 'processing' ? 3 : due < today ? 1 : 0]); scheduleIds.push(s.id);
    }
  }

  // Subscription renewals still to come. Stripe isn't asked ahead: each
  // renewal becomes a payment row only when it's charged, so the forecast
  // projects them from the next charge date, every interval, until the end
  // date, skipping a pause. [day, purchase, amount]
  const REN: any[] = [];
  const horizon = today + 7 * 13;
  const productById = new Map(products.map((p) => [p.id, p]));
  for (const e of live) {
    const ei = eIdx.get(e.id); if (ei === undefined) continue;
    const product = productById.get(e.product_id);
    if ((e.status !== 'active' && !paidPending(e)) || product?.payment_model !== 'subscription' || !e.next_payment_date) continue;
    // The member's own price is stored as { amount, plan_id, set_at }, as the
    // renewals read it. Without one: the full price before any discount
    // (total_amount is the first charge, which a discount may have lowered).
    const discount = readDiscount(e.discount);
    const full = readMemberPrice(e.subscription_price, e.payment_plan_id ?? null)?.amount
      ?? (Number(discount?.original_amount ?? e.total_amount ?? product?.price) || 0);
    if (!full) continue;
    // Which charge each renewal is: a discount may cover only the first N.
    const charged = (schedByEnr.get(e.id) ?? []).reduce((n, s) => Math.max(n, Number(s.payment_number) || 0), 0);
    let nth = charged;
    const every = String(one<any>(product?.payment_plan)?.subscription_interval ?? 'monthly');
    const months = every === 'yearly' || every === 'annual' ? 12 : every === 'quarterly' ? 3 : every === 'weekly' ? 0 : 1;
    const ends = e.subscription_ends_at ? dayOf(e.subscription_ends_at) : Infinity;
    const pauseFrom = e.subscription_paused_from ? dayOf(e.subscription_paused_from) : Infinity;
    const pauseUntil = e.subscription_paused_until ? dayOf(e.subscription_paused_until) : -Infinity;
    // A charge already planned as a payment row is counted there, not twice.
    const planned = new Set((schedByEnr.get(e.id) ?? []).filter((s) => s.status !== 'paid').map((s) => dayOf(s.scheduled_date)));
    const first = new Date(e.next_payment_date);
    for (let k = 0; k < 60; k++) {
      const at = new Date(first);
      if (months) at.setUTCMonth(first.getUTCMonth() + k * months); else at.setUTCDate(first.getUTCDate() + k * 7);
      const day = dayOf(at.toISOString());
      if (day > horizon || day > ends) break;
      if (day >= pauseFrom && day <= pauseUntil) continue;
      nth++;
      if (day < today || planned.has(day)) continue;
      const amount = chargeAmount(full, discount, nth);
      if (amount > 0) REN.push([day, ei, amount]);
    }
  }

  // Coaching sessions: held 0, cancelled 1, no-show 2.
  const SES: any[] = [];
  for (const s of sessions) {
    const ei = eIdx.get(s.enrollment_id); if (ei === undefined) continue;
    const st = /no.?show/i.test(s.status) ? 2 : /cancel/i.test(s.status) ? 1 : /held|done|complete/i.test(s.status) ? 0 : -1;
    if (st < 0) continue;
    SES.push([dayOf(s.starts_at || s.scheduled_at || s.created_at), ei, coachOf(s.coach_id ?? null), st, st === 1 ? 0 : Number(s.price ?? s.amount ?? 0)]);
  }

  // Disputes: [day, purchase, amount, state, evidence due day, reason, evidence sent]
  // state: needs a response 0, won 1, lost 2, under review 3, closed 4.
  const DSTATE: Record<string, number> = { needs_response: 0, warning_needs_response: 0, won: 1, lost: 2, under_review: 3, warning_under_review: 3, closed: 4, warning_closed: 4 };
  const DIS: any[] = []; const disputeIds: string[] = []; const disputeStripe: string[] = [];
  for (const x of disputes) {
    const pay = payments.find((p) => p.id === x.payment_id || (x.stripe_payment_intent_id && p.stripe_payment_intent_id === x.stripe_payment_intent_id));
    const ei = pay ? enrollmentFor(pay) : x.enrollment_id && eIdx.has(x.enrollment_id) ? eIdx.get(x.enrollment_id)! : -1;
    if (ei < 0) continue;
    DIS.push([dayOf(x.created_at), ei, Number(x.amount) || 0, DSTATE[x.status] ?? 0, x.evidence_due_date ? dayOf(x.evidence_due_date) : -1, String(x.reason ?? '').replace(/_/g, ' '), x.evidence_submitted ? 1 : 0]);
    disputeIds.push(x.id); disputeStripe.push(x.stripe_dispute_id ?? '');
  }

  return {
    epoch: '2018-01-01', today, sample: false, currency,
    products: P, coaches, sources: ['לא ידוע'], campaigns: ['—'], cities,
    clients: C, enrollments: E, payments: PAY, failures: FAIL, schedules: SCH, renewals: REN, sessions: SES, attendance: [], funnel: [], disputes: DIS,
    ids: { products: productIds, clients: clientIds, clientEmails, enrollments: enrollmentIds, payments: paymentIds, refunds: refundIds, intents, failures: failIds, schedules: scheduleIds, disputes: disputeIds, disputeStripe },
  };
}
