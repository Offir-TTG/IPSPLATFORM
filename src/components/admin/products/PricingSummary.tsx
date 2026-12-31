'use client';

/**
 * The product wizard's pricing step: the side column "What the client pays"
 * (approved mockup "שלב מחיר: הפריסה החדשה"). It follows what is set on the
 * left: the price, the payment type and its terms, a sale, and coupon codes.
 * The same numbers as the payment engine (deposit, payments, rounding on the
 * last one).
 */
import { Info } from 'lucide-react';
import type { PaymentModel, PaymentPlanConfig } from '@/types/product';

type T = (key: string, fallback: string) => string;

export interface PricingSummaryProps {
  mode: 'custom' | 'template';
  model: PaymentModel;
  price: number;
  plan: PaymentPlanConfig;
  /** YYYY-MM-DD, the first payment date when set. */
  startDate?: string;
  /** Pay per session: the price of one session, and how many (0 = not set). */
  sessionPrice: number | null;
  sessionCount: number;
  /** Several options: how many plans the client chooses from. */
  templateCount: number;
  sale?: { price: number | null | undefined; endsAt?: string | null; label?: string | null };
  allowCoupons?: boolean;
  /** Existing enrollments that keep their own terms. */
  stats?: { active: number; pending: number } | null;
  currency: string;
  language: string;
  t: T;
}

function dueDate(start: Date, i: number, frequency: string, customDays?: number) {
  const d = new Date(start);
  if (frequency === 'monthly') d.setMonth(d.getMonth() + i);
  else d.setDate(d.getDate() + i * (frequency === 'weekly' ? 7 : frequency === 'biweekly' ? 14 : customDays || 30));
  return d;
}

export function PricingSummary(p: PricingSummaryProps) {
  const { t } = p;
  const locale = p.language === 'he' ? 'he-IL' : 'en-US';
  const money = (n: number) => {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: p.currency, maximumFractionDigits: Math.round(n * 100) % 100 ? 2 : 0 }).format(n);
    } catch {
      return `${p.currency} ${n.toFixed(2)}`;
    }
  };
  const shortDate = (d: Date) => d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const longDate = (s: string) => new Date(`${s.slice(0, 10)}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });

  const price = Number(p.price) || 0;
  const saleOn = !!p.sale?.price && p.sale.price > 0 && p.sale.price < price && !(p.sale.endsAt && p.sale.endsAt.slice(0, 10) < new Date().toISOString().slice(0, 10));

  // What the client pays, by type.
  let headline: string | null = null;
  let sub: string | null = null;
  let rows: { label: string; amount: string; strong?: boolean }[] = [];

  if (p.mode === 'template') {
    headline = price > 0 ? money(price) : null;
    sub =
      p.templateCount > 1
        ? t('products.summary.clientChooses', 'The client chooses from {n} options').replace('{n}', String(p.templateCount))
        : p.templateCount === 1
          ? t('products.summary.onePlan', 'One payment plan, from your existing plans')
          : t('products.summary.choosePlans', 'Choose the options the client will see');
  } else if (p.model === 'free') {
    headline = t('products.payment_model.free', 'Free');
    sub = t('products.pricing.cards.freeText', 'No payment.');
  } else if (p.model === 'external') {
    headline = t('products.payment_model.external', 'Paid outside the portal');
    sub = t('products.summary.externalSub', 'Nothing is charged here. Clients are enrolled from the admin.');
  } else if (p.model === 'per_session') {
    const each = Number(p.sessionPrice) || 0;
    headline = each > 0 ? `${money(each)}` : null;
    sub = t('products.summary.perSession', 'Per session, charged after it is held. Nothing upfront.');
    if (each > 0 && p.sessionCount > 0)
      rows = [{ label: t('products.summary.sessionsTotal', '{n} sessions').replace('{n}', String(p.sessionCount)), amount: money(each * p.sessionCount), strong: true }];
  } else if (p.model === 'subscription') {
    const interval = p.plan.subscription_interval || 'monthly';
    const per =
      ({
        weekly: t('enrollment.wizard.compact.per.weekly', 'per week'),
        monthly: t('enrollment.wizard.compact.per.monthly', 'per month'),
        quarterly: t('products.summary.perQuarter', 'every three months'),
        annually: t('enrollment.wizard.compact.per.yearly', 'per year'),
      } as Record<string, string>)[interval] ?? '';
    headline = price > 0 ? money(price) : null;
    sub = `${per} · ${t('products.summary.untilCancelled', 'until cancelled')}`;
    const trial = p.plan.trial_days || 0;
    if (price > 0)
      rows = [
        trial > 0
          ? { label: t('products.summary.trial', '{n} days free, then the first charge').replace('{n}', String(trial)), amount: money(price), strong: true }
          : { label: t('products.summary.today', 'Today, when enrolling'), amount: money(price), strong: true },
      ];
  } else if (p.model === 'deposit_then_plan') {
    const plan = p.plan;
    const deposit =
      plan.deposit_type === 'fixed' ? Math.min(price, plan.deposit_amount || 0) : plan.deposit_type === 'percentage' ? (price * (plan.deposit_percentage || 0)) / 100 : 0;
    const count = Math.max(1, plan.installments || 1);
    const rest = Math.max(0, price - deposit);
    const each = Math.round((rest / count) * 100) / 100;
    const last = Math.round((rest - each * (count - 1)) * 100) / 100;
    const start = p.startDate ? new Date(`${p.startDate}T00:00:00`) : new Date();
    headline = price > 0 ? money(price) : null;
    if (price > 0) {
      if (deposit > 0) rows.push({ label: t('products.summary.today', 'Today, when enrolling'), amount: money(deposit), strong: true });
      const shown = Math.min(count, 6);
      for (let i = 0; i < shown; i++) {
        rows.push({
          label: t('products.summary.paymentN', 'Payment {n} · {date}').replace('{n}', String(i + 1)).replace('{date}', shortDate(dueDate(start, i, plan.frequency || 'monthly', plan.custom_frequency_days))),
          amount: money(i === count - 1 ? last : each),
        });
      }
      if (count > shown) rows.push({ label: t('products.summary.morePayments', 'and {n} more payments').replace('{n}', String(count - shown)), amount: '' });
    }
  } else {
    headline = price > 0 ? money(price) : null;
    if (price > 0) rows = [{ label: t('products.summary.today', 'Today, when enrolling'), amount: money(price), strong: true }];
  }

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-border bg-card p-4" aria-live="polite">
        <h3 className="m-0 text-sm font-bold text-muted-foreground [font-family:inherit]" suppressHydrationWarning>
          {t('products.summary.title', 'What the client pays')}
        </h3>
        {headline ? (
          <p className="m-0 mt-1.5 text-[26px] font-extrabold leading-tight tabular-nums">{headline}</p>
        ) : (
          <p className="m-0 mt-1.5 text-sm text-muted-foreground" suppressHydrationWarning>
            {t('products.summary.noPrice', 'Enter the price to see it here')}
          </p>
        )}
        {sub && <p className="m-0 mt-1 text-[13.5px] text-muted-foreground">{sub}</p>}
        {rows.length > 0 && (
          <dl className="m-0 mt-3 space-y-1.5 border-t border-border pt-3 text-sm">
            {rows.map((r, i) => (
              <div key={i} className="flex justify-between gap-3">
                <dt className={r.strong ? 'font-semibold' : 'text-muted-foreground'}>{r.label}</dt>
                <dd className={`m-0 tabular-nums ${r.strong ? 'font-bold' : ''}`}>{r.amount}</dd>
              </div>
            ))}
          </dl>
        )}
        {saleOn && (
          <p className="m-0 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <b>{p.sale?.label || t('products.discounts.sale', 'Sale price')}:</b> {money(Number(p.sale?.price))}
            {p.sale?.endsAt ? ` · ${t('admin.coupons.until', 'Until {date}').replace('{date}', longDate(p.sale.endsAt))}` : ''}
          </p>
        )}
        {p.allowCoupons && (
          <p className="m-0 mt-2 text-[13px] text-muted-foreground" suppressHydrationWarning>
            {t('products.summary.couponsOn', 'Clients can enter a coupon code')}
          </p>
        )}
      </section>

      {p.stats && (p.stats.active > 0 || p.stats.pending > 0) && (
        <div className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            <span className="block font-bold" suppressHydrationWarning>
              {t('products.planCards.onlyNew', 'Changes here apply only to new enrollments')}
            </span>
            <span suppressHydrationWarning>
              {[
                p.stats.active > 0
                  ? t('products.payment_plans.active_enrollments_using_plans', 'Active enrollments using current plans: {count}').replace('{count}', String(p.stats.active))
                  : '',
                p.stats.pending > 0 ? t('products.payment_plans.pending_invitations', 'Pending invitations: {count}').replace('{count}', String(p.stats.pending)) : '',
                t('products.planCards.keepTerms', 'They keep their own terms.'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
