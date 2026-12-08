'use client';

import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
import { useAdminLanguage } from '@/context/AppContext';

type Plan = {
  send: number;
  skipped: { signed_in: number; inactive: number; no_email: number; not_found: number };
  days: number;
  link_base: string;
  preview: { subject: string; html: string } | null;
};

/**
 * "Send portal invitation" for one person or many. Asks the server first who
 * would get it and why the others won't, shows that and the email, then sends.
 * Enrollments and payments don't change.
 */
export function PortalInviteDialog({
  open,
  onOpenChange,
  userIds,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userIds: string[];
  /** After sending: clear the selection and refresh. */
  onSent: () => void;
}) {
  const { t, direction } = useAdminLanguage();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loadError, setLoadError] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [sending, setSending] = useState(false);

  const errorFor = (code?: string) =>
    code === 'not_ready'
      ? t('admin.users.invite.notReady', 'Invitations need a database update first (portal_invitations). Nothing was sent.')
      : code === 'too_many'
        ? t('admin.users.invite.tooMany', 'Up to 300 people at a time. Narrow the filter and send in parts.')
        : code === 'no_template'
          ? t('admin.users.invite.noTemplate', 'The "Portal invitation" email template is missing or off (Emails › Templates).')
          : t('admin.users.invite.error', 'The invitations could not be sent. Try again.');

  // Each time it opens: who would get it.
  const key = open ? userIds.join(',') : '';
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    setPlan(null);
    setLoadError('');
    setShowPreview(false);
    (async () => {
      try {
        const response = await fetch('/api/admin/tenant/users/portal-invite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_ids: key.split(','), dry_run: true }),
        });
        const result = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (response.ok && result.success) setPlan(result.data);
        else setLoadError(errorFor(result.code));
      } catch {
        if (!cancelled) setLoadError(errorFor());
      }
    })();
    return () => {
      cancelled = true;
    };
    // errorFor only reads translations
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const send = async () => {
    setSending(true);
    try {
      const response = await fetch('/api/admin/tenant/users/portal-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_ids: userIds }),
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result.success) {
        const { sent, failed } = result.data as { sent: number; failed: number };
        if (failed) toast.warning(t('admin.users.invite.partly', 'Sent to {sent}. {failed} could not be sent.').replace('{sent}', String(sent)).replace('{failed}', String(failed)));
        else toast.success(t('admin.users.invite.sent', 'Invitation sent to {count}').replace('{count}', String(sent)));
        onOpenChange(false);
        onSent();
      } else {
        toast.error(errorFor(result.code));
      }
    } catch {
      toast.error(errorFor());
    } finally {
      setSending(false);
    }
  };

  const skippedTotal = plan ? plan.skipped.signed_in + plan.skipped.inactive + plan.skipped.no_email + plan.skipped.not_found : 0;
  const isLive = plan ? /^https:\/\/portal\.iparentingschool\.com$/i.test(plan.link_base) : true;
  const skipLine = (n: number, text: string) =>
    n > 0 && (
      <li>
        · {n} {text}
      </li>
    );

  return (
    <AlertDialog open={open} onOpenChange={(v) => !sending && onOpenChange(v)}>
      <AlertDialogContent dir={direction} className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <AlertDialogHeader className="text-start">
          <AlertDialogTitle>{t('admin.users.invite.title', 'Send portal invitation')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('admin.users.invite.description', 'Each person gets an email with a button to choose a password and sign in to the portal.')}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {!plan && !loadError && (
          <div className="flex min-h-[120px] items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
          </div>
        )}
        {loadError && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{loadError}</p>}

        {plan && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center gap-3 rounded-xl bg-primary/10 px-4 py-3">
              <span className="text-3xl font-extrabold tabular-nums text-primary">{plan.send}</span>
              <span className="text-base font-semibold">{t('admin.users.invite.willGet', 'will get an invitation')}</span>
            </div>

            {skippedTotal > 0 && (
              <div>
                <p className="font-semibold">{t('admin.users.invite.wontGet', "{count} won't get it:").replace('{count}', String(skippedTotal))}</p>
                <ul className="mt-1 space-y-0.5 text-muted-foreground">
                  {skipLine(plan.skipped.signed_in, t('admin.users.invite.skipSignedIn', 'already signed in to the portal'))}
                  {skipLine(plan.skipped.inactive, t('admin.users.invite.skipInactive', 'inactive or suspended'))}
                  {skipLine(plan.skipped.no_email, t('admin.users.invite.skipNoEmail', 'have no email address'))}
                  {skipLine(plan.skipped.not_found, t('admin.users.invite.skipNotFound', 'not found in this school'))}
                </ul>
              </div>
            )}

            <ul className="space-y-1.5 rounded-xl border border-border p-3">
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden />
                {t('admin.users.invite.noPayment', "Enrollments and payments don't change. Nobody is asked to pay.")}
              </li>
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden />
                {t('admin.users.invite.validFor', 'The link works for {days} days. You can send again any time.').replace('{days}', String(plan.days))}
              </li>
              <li className="flex gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" aria-hidden />
                {t('admin.users.invite.language', "Sent in each person's language (Hebrew when none is set).")}
              </li>
            </ul>

            {!isLive && (
              <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                {t('admin.users.invite.testLinks', 'Test copy: the links point to {address}, not the live portal. Send only to yourself from here.').replace('{address}', plan.link_base)}
              </p>
            )}

            {plan.preview && (
              <div>
                <button type="button" onClick={() => setShowPreview((v) => !v)} aria-expanded={showPreview} className="min-h-10 font-semibold text-primary underline-offset-2 hover:underline">
                  {showPreview ? t('admin.users.invite.hidePreview', 'Hide the email') : t('admin.users.invite.showPreview', 'Preview the email')}
                </button>
                {showPreview && (
                  <div className="mt-2 overflow-hidden rounded-xl border border-border">
                    <p className="border-b border-border bg-muted/40 px-3 py-2 text-[13px]">
                      <span className="text-muted-foreground">{t('admin.users.invite.subject', 'Subject')}: </span>
                      <bdi className="font-semibold">{plan.preview.subject}</bdi>
                    </p>
                    {/* Sandboxed: the email's HTML can't run anything here. */}
                    <iframe title={t('admin.users.invite.showPreview', 'Preview the email')} srcDoc={plan.preview.html} sandbox="" className="h-[420px] w-full bg-white" />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel disabled={sending}>{t('admin.users.deactivate.cancel', 'Cancel')}</AlertDialogCancel>
          <button
            type="button"
            onClick={send}
            disabled={sending || !plan || plan.send === 0}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {plan && plan.send === 0
              ? t('admin.users.invite.nobody', 'Nobody to send to')
              : t('admin.users.invite.sendTo', 'Send to {count}').replace('{count}', String(plan?.send ?? ''))}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
