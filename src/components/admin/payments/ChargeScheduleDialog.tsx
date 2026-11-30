'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAdminLanguage } from '@/context/AppContext';
import { AgreementTick, CardPicker, useSavedCards } from './chargeParts';

export type ChargeScheduleTarget = {
  kind: 'charge' | 'retry';
  id: string;
  amount: number;
  currency?: string | null;
  user_name?: string | null;
  product_name?: string | null;
  payment_number?: number | null;
};

/**
 * "Charge $250 now?" for one planned payment (Charge Now, or Retry Payment
 * after a decline): choose the card, tick that the client agreed, charge.
 */
export function ChargeScheduleDialog({
  target,
  onClose,
  onCharge,
}: {
  target: ChargeScheduleTarget | null;
  onClose: () => void;
  /** Sends the charge; resolves when it was accepted (the window then closes). */
  onCharge: (target: ChargeScheduleTarget, paymentMethodId: string | undefined) => Promise<boolean>;
}) {
  const { t, direction, language } = useAdminLanguage();
  const open = !!target;
  const cards = useSavedCards(target ? `/api/admin/payments/schedules/${target.id}/payment-methods` : null);
  const [picked, setPicked] = useState<{ for: string; id: string } | null>(null);
  const [agreed, setAgreed] = useState<{ for: string; on: boolean } | null>(null);
  const [showErrors, setShowErrors] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const key = target ? `${target.kind}:${target.id}` : '';
  const cardId = picked?.for === key ? picked.id : cards.cards.find((c) => c.is_default)?.id ?? cards.cards[0]?.id ?? null;
  const isAgreed = agreed?.for === key && agreed.on;
  const errorsOn = showErrors === key;
  const name = target?.user_name || t('admin.payments.charge.theClient', 'The client');
  const locale = language === 'he' || direction === 'rtl' ? 'he-IL' : 'en-US';
  const money = (n: number, c?: string | null) => {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: c || 'USD' }).format(n || 0);
    } catch {
      return String(n);
    }
  };
  const amount = target ? money(Number(target.amount), target.currency) : '';
  const noCard = !cards.loading && (cards.error !== null || cards.cards.length === 0);

  const charge = async () => {
    if (!target) return;
    if (!isAgreed || noCard) {
      setShowErrors(key);
      return;
    }
    setBusy(true);
    try {
      if (await onCharge(target, cardId ?? undefined)) onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent dir={direction} className="max-w-lg">
        <DialogHeader className="text-start">
          <DialogTitle>
            {target?.kind === 'retry'
              ? t('admin.payments.schedules.confirm.retryTitle', 'Try charging {amount} again?').replace('{amount}', amount)
              : t('admin.payments.schedules.confirm.chargeTitle', 'Charge {amount} now?').replace('{amount}', amount)}
          </DialogTitle>
          <DialogDescription>
            {(target?.payment_number
              ? t('admin.payments.charge.scheduleLine', 'Payment {n} of {product} · {name}')
              : t('admin.payments.charge.productLine', '{product} · {name}'))
              .replace('{n}', String(target?.payment_number ?? ''))
              .replace('{product}', target?.product_name ?? '')
              .replace('{name}', target?.user_name ?? '')}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 flex flex-col gap-4">
          <CardPicker
            cards={cards.cards}
            value={cardId}
            onChange={(id) => setPicked({ for: key, id })}
            loading={cards.loading}
            failed={cards.error !== null}
            clientName={name}
          />
          <AgreementTick
            clientName={name}
            checked={isAgreed}
            onChange={(on) => setAgreed({ for: key, on })}
            error={errorsOn && !isAgreed ? t('admin.payments.charge.agreeFirst', 'Tick this once the client has agreed.') : null}
          />
        </div>

        <DialogFooter className="mt-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-border bg-card px-4 font-semibold hover:bg-muted"
          >
            {t('admin.payments.schedules.confirm.notNow', 'Not now')}
          </button>
          <button
            type="button"
            onClick={charge}
            disabled={busy || noCard}
            aria-disabled={!isAgreed}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 font-bold text-primary-foreground ${
              isAgreed && !noCard ? 'bg-primary hover:bg-primary/90' : 'cursor-not-allowed bg-primary/40'
            }`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {target?.kind === 'retry'
              ? t('admin.payments.charge.retryButton', 'Try again: {amount}').replace('{amount}', amount)
              : t('admin.payments.charge.chargeButton', 'Charge {amount}').replace('{amount}', amount)}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
