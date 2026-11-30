'use client';

import { useEffect, useState } from 'react';
import { CreditCard, Loader2 } from 'lucide-react';
import { useAdminLanguage } from '@/context/AppContext';

/**
 * The pieces both charge windows share: the client's saved cards to choose
 * from, and the "the client agreed" tick that must be on before charging.
 */

export type SavedCard = {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  is_default: boolean;
};

const BRAND: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  discover: 'Discover',
  diners: 'Diners Club',
  jcb: 'JCB',
  unionpay: 'UnionPay',
};

export function cardName(c: Pick<SavedCard, 'brand' | 'last4'>): string {
  return `${BRAND[c.brand] ?? c.brand.charAt(0).toUpperCase() + c.brand.slice(1)} •••• ${c.last4}`;
}

/**
 * Loads saved cards from `url` (null: nothing to load yet). The default card
 * comes first and starts chosen.
 */
export function useSavedCards(url: string | null) {
  const [state, setState] = useState<{ url: string | null; cards: SavedCard[]; currency: string | null; error: string | null; loading: boolean }>({
    url: null,
    cards: [],
    currency: null,
    error: null,
    loading: false,
  });
  useEffect(() => {
    if (!url) return;
    let alive = true;
    setState({ url, cards: [], currency: null, error: null, loading: true });
    fetch(url, { cache: 'no-store' })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) throw new Error(j.error || 'load failed');
        const list: SavedCard[] = (j.cards ?? j.payment_methods ?? []).map((pm: any) =>
          pm.card
            ? { id: pm.id, brand: pm.card.brand, last4: pm.card.last4, exp_month: pm.card.exp_month, exp_year: pm.card.exp_year, is_default: !!pm.is_default }
            : pm,
        );
        list.sort((a, b) => Number(b.is_default) - Number(a.is_default));
        setState({ url, cards: list, currency: j.currency ?? null, error: null, loading: false });
      })
      .catch((e) => {
        if (alive) setState({ url, cards: [], currency: null, error: String(e?.message ?? e), loading: false });
      });
    return () => {
      alive = false;
    };
  }, [url]);
  return url && state.url === url ? state : { url, cards: [] as SavedCard[], currency: null, error: null, loading: !!url };
}

const box = 'flex min-h-[56px] cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5';

export function CardPicker({
  cards,
  value,
  onChange,
  loading,
  failed,
  clientName,
  error,
}: {
  cards: SavedCard[];
  value: string | null;
  onChange: (id: string) => void;
  loading: boolean;
  failed?: boolean;
  clientName: string;
  error?: string | null;
}) {
  const { t } = useAdminLanguage();
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 text-sm font-semibold">{t('admin.payments.charge.cardLabel', 'Charge this card')}</legend>
      {loading ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t('admin.payments.charge.loadingCards', 'Loading the saved cards…')}
        </p>
      ) : failed ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {t('admin.payments.charge.cardsFailed', "The saved cards couldn't be loaded. Close this window and try again.")}
        </p>
      ) : cards.length === 0 ? (
        <p className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
          {t('admin.payments.charge.noCards', '{name} has no saved card yet.').replace('{name}', clientName)}
        </p>
      ) : (
        cards.map((c) => {
          const on = value === c.id;
          return (
            <label key={c.id} className={`${box} ${on ? 'border-2 border-primary bg-primary/5' : 'border border-border bg-card'}`}>
              <input
                type="radio"
                name="charge-card"
                checked={on}
                onChange={() => onChange(c.id)}
                className="m-0 h-5 w-5 accent-primary"
              />
              <CreditCard className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-[15px]">{cardName(c)}</b>
                <span className="text-[13px] text-muted-foreground">
                  {t('admin.payments.charge.expires', 'Expires {date}').replace(
                    '{date}',
                    `${String(c.exp_month).padStart(2, '0')}/${String(c.exp_year).slice(-2)}`,
                  )}
                </span>
              </span>
              {c.is_default && (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                  {t('admin.payments.charge.defaultCard', 'Default card')}
                </span>
              )}
            </label>
          );
        })
      )}
      {error && <p className="text-sm font-medium text-red-700 dark:text-red-400">{error}</p>}
    </fieldset>
  );
}

export function AgreementTick({
  clientName,
  checked,
  onChange,
  error,
}: {
  clientName: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  error?: string | null;
}) {
  const { t } = useAdminLanguage();
  return (
    <div className="flex flex-col gap-1.5">
      <label
        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ${
          error ? 'border-red-400 bg-red-50 dark:bg-red-950/40' : 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40'
        }`}
      >
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="m-0 mt-0.5 h-5 w-5 shrink-0 accent-primary"
        />
        <span className="flex flex-col gap-1">
          <b className="text-[15px]">{t('admin.payments.charge.agreed', '{name} agreed to this charge').replace('{name}', clientName)}</b>
          <span className="text-[13px] text-amber-900 dark:text-amber-200">
            {t('admin.payments.charge.agreedHint', 'By phone or in person. Your name and the time are saved with the payment.')}
          </span>
        </span>
      </label>
      {error && <p className="text-sm font-medium text-red-700 dark:text-red-400">{error}</p>}
    </div>
  );
}
