'use client';

import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAdminLanguage } from '@/context/AppContext';
import { useToast } from '@/components/ui/use-toast';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AgreementTick, CardPicker, cardName, useSavedCards } from './chargeParts';

/** The client the charge is for. */
export type ChargeClient = { id: string; email: string; first_name?: string | null; last_name?: string | null };

type EnrollmentHit = {
  id: string;
  product_name: string;
  currency: string;
  paid_amount: number;
  total_amount: number;
};

// The platform's dropdown can't hold an empty value, so "not linked" is this.
const NO_ENROLLMENT = '__none';
const field = 'min-h-[48px] w-full rounded-xl border bg-card px-3.5 text-[15px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20';
const errorText = 'text-sm font-medium text-red-700 dark:text-red-400';

function displayName(c: ChargeClient) {
  return [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;
}

function initials(c: ChargeClient) {
  const parts = [c.first_name, c.last_name].filter(Boolean) as string[];
  return (parts.length ? parts.map((p) => p[0]) : [c.email[0] ?? '?']).join('').slice(0, 2).toUpperCase();
}

function newRequestId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

/**
 * "Charge a card": a one-off amount to a client's saved card, after the
 * client agreed. Opened from the Payments page (choose the client) or from a
 * client's Payments section (the client is already filled in).
 */
export function ChargeCardDialog({
  open,
  client: fixedClient,
  onClose,
  onCharged,
}: {
  open: boolean;
  /** Already known when opened from the client's own panel. */
  client?: ChargeClient | null;
  onClose: () => void;
  onCharged: () => void;
}) {
  const { t, direction, language } = useAdminLanguage();
  const { toast } = useToast();

  const [client, setClient] = useState<ChargeClient | null>(fixedClient ?? null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ChargeClient[]>([]);
  const [searching, setSearching] = useState(false);
  const [enrollments, setEnrollments] = useState<EnrollmentHit[]>([]);
  const [cardId, setCardId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [what, setWhat] = useState('');
  const [enrollmentId, setEnrollmentId] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState(newRequestId);

  // A fresh window each time it opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setClient(fixedClient ?? null);
      setQuery('');
      setHits([]);
      setEnrollments([]);
      setCardId(null);
      setAmount('');
      setWhat('');
      setEnrollmentId('');
      setAgreed(false);
      setTried(false);
      setBusy(false);
      setRequestId(newRequestId());
    }
  }

  const cards = useSavedCards(open && client ? `/api/admin/users/${client.id}/payment-methods` : null);
  const chosenCard = cards.cards.find((c) => c.id === cardId) ?? cards.cards.find((c) => c.is_default) ?? cards.cards[0] ?? null;
  const currency = cards.currency ?? 'USD';
  const locale = language === 'he' ? 'he-IL' : 'en-US';

  // Find a client by email (Payments page only).
  useEffect(() => {
    if (!open || client || query.trim().length < 3) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/admin/users/search?email=${encodeURIComponent(query.trim())}`, { signal: ctrl.signal });
        const j = await res.json();
        setHits((j.users as ChargeClient[]) ?? []);
      } catch (e) {
        if ((e as Error)?.name !== 'AbortError') setHits([]);
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [open, client, query]);

  // The client's enrollments, to count the charge toward one.
  useEffect(() => {
    if (!open || !client) return;
    let alive = true;
    fetch(`/api/admin/payments/enrollments-by-user?user_id=${encodeURIComponent(client.id)}`)
      .then((res) => res.json())
      .then((j) => {
        if (alive) setEnrollments((j.enrollments as EnrollmentHit[]) ?? []);
      })
      .catch(() => {
        if (alive) setEnrollments([]);
      });
    return () => {
      alive = false;
    };
  }, [open, client]);

  const money = (n: number, c = currency) => {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: c }).format(n || 0);
    } catch {
      return String(n);
    }
  };

  const value = Number(amount);
  const name = client ? displayName(client) : t('admin.payments.charge.theClient', 'The client');
  const problems = {
    client: !client ? t('admin.payments.charge.needClient', 'Choose the client.') : null,
    card: client && !cards.loading && !chosenCard ? t('admin.payments.charge.needCard', 'There is no saved card to charge.') : null,
    amount: !(value > 0) ? t('admin.payments.charge.needAmount', 'Type an amount above zero.') : null,
    what: !what.trim() ? t('admin.payments.charge.needWhat', 'Say what the charge is for.') : null,
    agreed: !agreed ? t('admin.payments.charge.agreeFirst', 'Tick this once the client has agreed.') : null,
  };
  const ready = !Object.values(problems).some(Boolean) && !cards.loading;
  const show = (p: string | null) => (tried ? p : null);

  const charge = async () => {
    setTried(true);
    if (!ready || !client || !chosenCard) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/payments/charge-card', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: client.id,
          payment_method_id: chosenCard.id,
          amount: value,
          description: what.trim(),
          enrollment_id: enrollmentId || null,
          client_agreed: true,
          request_id: requestId,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) throw new Error(j.error || `HTTP ${res.status}`);
      toast({
        title: t('common.success', 'Success'),
        description: t('admin.payments.charge.charged', 'Charged {amount} to {card}.')
          .replace('{amount}', money(value))
          .replace('{card}', cardName(chosenCard)),
      });
      onCharged();
      onClose();
    } catch (err) {
      toast({
        title: t('admin.payments.charge.failedTitle', 'The card was not charged'),
        description: (err as Error).message,
        variant: 'destructive',
      });
      // A new attempt is a new charge request (the first one didn't go through).
      setRequestId(newRequestId());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent dir={direction} className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader className="text-start">
          <DialogTitle>{t('admin.payments.charge.title', 'Charge a card')}</DialogTitle>
          <DialogDescription>
            {t('admin.payments.charge.description', "Charge an amount to a client's saved card, after the client agreed.")}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 flex flex-col gap-4">
          {/* Client */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="charge-client" className="text-sm font-semibold">
              {t('admin.payments.charge.client', 'Client')}
            </label>
            {client ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/30 px-3 py-2">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-bold text-primary" aria-hidden>
                  {initials(client)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <b className="truncate text-[15px]">{displayName(client)}</b>
                  <span className="truncate text-[13px] text-muted-foreground">{client.email}</span>
                </span>
                {!fixedClient && (
                  <button
                    type="button"
                    onClick={() => {
                      setClient(null);
                      setQuery('');
                      setCardId(null);
                      setEnrollmentId('');
                    }}
                    aria-label={t('admin.payments.charge.otherClient', 'Choose another client')}
                    className="grid h-11 w-11 place-items-center rounded-lg hover:bg-muted"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
            ) : (
              <>
                <input
                  id="charge-client"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (e.target.value.trim().length < 3) setHits([]);
                  }}
                  placeholder={t('admin.payments.charge.clientSearch', 'Search by email (at least 3 letters)…')}
                  className={`${field} ${show(problems.client) ? 'border-red-400' : 'border-border'}`}
                />
                {searching && <p className="text-[13px] text-muted-foreground">{t('common.searching', 'Searching…')}</p>}
                {!searching && hits.length > 0 && (
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-border">
                    {hits.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setClient(c);
                          setHits([]);
                        }}
                        className="flex min-h-[44px] w-full flex-col px-3 py-2 text-start hover:bg-muted"
                      >
                        <span className="text-sm font-semibold">{displayName(c)}</span>
                        <span className="text-[13px] text-muted-foreground">{c.email}</span>
                      </button>
                    ))}
                  </div>
                )}
                {show(problems.client) && <p className={errorText}>{problems.client}</p>}
              </>
            )}
          </div>

          {/* Card */}
          {client && (
            <CardPicker
              cards={cards.cards}
              value={chosenCard?.id ?? null}
              onChange={setCardId}
              loading={cards.loading}
              failed={cards.error !== null}
              clientName={name}
            />
          )}

          {/* Amount */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="charge-amount" className="text-sm font-semibold">
              {t('admin.payments.charge.amount', 'Amount')}
            </label>
            <div
              className={`flex min-h-[48px] items-center gap-2 rounded-xl border bg-card px-3.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 ${
                show(problems.amount) ? 'border-red-400' : 'border-border'
              }`}
            >
              <input
                id="charge-amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="min-w-0 flex-1 bg-transparent text-[17px] font-semibold outline-none"
              />
              <span className="text-[13px] text-muted-foreground">{currency}</span>
            </div>
            {show(problems.amount) && <p className={errorText}>{problems.amount}</p>}
          </div>

          {/* What it is for */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="charge-what" className="text-sm font-semibold">
              {t('admin.payments.charge.what', 'What is it for')}
            </label>
            <input
              id="charge-what"
              value={what}
              maxLength={300}
              onChange={(e) => setWhat(e.target.value)}
              placeholder={t('admin.payments.charge.whatPlaceholder', 'e.g. Extra coaching session, 24 Nov')}
              className={`${field} ${show(problems.what) ? 'border-red-400' : 'border-border'}`}
            />
            {show(problems.what) ? (
              <p className={errorText}>{problems.what}</p>
            ) : (
              <span className="text-[13px] text-muted-foreground">
                {t('admin.payments.charge.whatHint', "The client sees this on the card receipt.")}
              </span>
            )}
          </div>

          {/* Enrollment (optional) */}
          {client && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="charge-enrollment" className="text-sm font-semibold">
                {t('admin.payments.charge.enrollment', 'Count it toward an enrollment')}{' '}
                <span className="font-normal text-muted-foreground">{t('admin.payments.charge.optional', '(optional)')}</span>
              </label>
              <Select value={enrollmentId || NO_ENROLLMENT} onValueChange={(v) => setEnrollmentId(v === NO_ENROLLMENT ? '' : v)}>
                <SelectTrigger id="charge-enrollment" dir={direction}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent dir={direction}>
                  <SelectItem value={NO_ENROLLMENT}>{t('admin.payments.charge.notLinked', 'Not linked to an enrollment')}</SelectItem>
                  {enrollments.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {t('admin.payments.charge.enrollmentOption', '{product} · {paid} of {total} paid')
                        .replace('{product}', e.product_name)
                        .replace('{paid}', money(Number(e.paid_amount), e.currency || currency))
                        .replace('{total}', money(Number(e.total_amount), e.currency || currency))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <AgreementTick clientName={name} checked={agreed} onChange={setAgreed} error={show(problems.agreed)} />
        </div>

        <DialogFooter className="mt-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-border bg-card px-4 font-semibold hover:bg-muted"
          >
            {t('common.cancel', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={charge}
            disabled={busy}
            aria-disabled={!ready}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 font-bold text-primary-foreground ${
              ready ? 'bg-primary hover:bg-primary/90' : 'cursor-not-allowed bg-primary/40'
            }`}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {value > 0
              ? t('admin.payments.charge.chargeButton', 'Charge {amount}').replace('{amount}', money(value))
              : t('admin.payments.charge.chargeEmpty', 'Charge')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
