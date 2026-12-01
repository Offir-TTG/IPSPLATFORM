'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Upload } from 'lucide-react';
import { useAdminLanguage } from '@/context/AppContext';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { kitButton } from '@/components/admin/notifications/kit';

/** One dispute, as GET /api/admin/payments/disputes returns it (its field names). */
export interface Dispute {
  id: string;
  disputeId: string;
  chargeId: string | null;
  amount: number;
  currency: string;
  reason: string;
  status: 'needs_response' | 'under_review' | 'won' | 'lost' | 'closed';
  created: string;
  evidenceDue: string | null;
  evidenceSubmitted: boolean;
  user: { id: string; name: string; email: string } | null;
  product: { id: string; name: string } | null;
  transactionId: string | null;
}

/**
 * Sending evidence for a dispute (to Stripe and the bank): the client's
 * details, a receipt, the product and the communication with them. Moved
 * here from the old Disputes page; the Money center opens it.
 */
export function EvidenceDialog({ dispute, onClose, onSent, date }: { dispute: Dispute | null; onClose: () => void; onSent: () => void; date: (iso?: string | null) => string }) {
  const { t, direction } = useAdminLanguage();
  const { toast } = useToast();
  const [form, setForm] = useState({ customerName: '', customerEmail: '', customerPurchaseIp: '', receiptUrl: '', productDescription: '', customerCommunication: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!dispute) return;
    setForm({
      customerName: dispute.user?.name?.trim() || '',
      customerEmail: dispute.user?.email || '',
      customerPurchaseIp: '',
      receiptUrl: '',
      productDescription: dispute.product?.name || '',
      customerCommunication: '',
    });
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispute?.id]);

  if (!dispute) return null;
  const set = (k: keyof typeof form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    const required = t('admin.payments.plans.wizard.required', 'This field is required.');
    if (!form.customerName.trim()) e.customerName = required;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.customerEmail.trim())) e.customerEmail = t('admin.enrollments.wizard.errEmailFormat', "This email address isn't valid.");
    if (!form.productDescription.trim()) e.productDescription = required;
    if (form.receiptUrl && !/^https?:\/\//i.test(form.receiptUrl.trim())) e.receiptUrl = t('admin.payments.disputes.evidence.errUrl', 'A link starts with https://');
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;
    setSending(true);
    try {
      const response = await fetch(`/api/admin/payments/disputes/${dispute.id}/evidence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: form.customerName.trim(),
          customerEmail: form.customerEmail.trim(),
          customerPurchaseIp: form.customerPurchaseIp.trim() || undefined,
          receiptUrl: form.receiptUrl.trim() || undefined,
          productDescription: form.productDescription.trim(),
          customerCommunication: form.customerCommunication.trim() || undefined,
        }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || 'Failed to submit evidence');
      }
      toast({ title: t('common.success', 'Success'), description: t('admin.payments.disputes.evidenceSuccess', 'Evidence submitted successfully') });
      onSent();
    } catch (error: any) {
      toast({ title: t('common.error', 'Error'), description: error.message || t('admin.payments.disputes.evidenceError', 'Failed to submit evidence'), variant: 'destructive' });
    } finally {
      setSending(false);
    }
  };

  const field = (k: string) => `h-11 w-full rounded-lg border bg-card px-3 text-foreground outline-none focus:border-primary ${errors[k] ? 'border-red-500' : 'border-border'}`;
  const area = (k: string) => `w-full rounded-lg border bg-card px-3 py-2 text-foreground outline-none focus:border-primary ${errors[k] ? 'border-red-500' : 'border-border'}`;
  const err = (k: string) => (errors[k] ? <span className="mt-1 block text-[13px] font-semibold text-red-700 dark:text-red-400">{errors[k]}</span> : null);

  return (
    <Dialog open={!!dispute} onOpenChange={(v) => !v && !sending && onClose()}>
      <DialogContent dir={direction} className="max-w-2xl">
        <DialogHeader className="text-start">
          <DialogTitle className="[font-family:inherit]">{t('admin.payments.disputes.evidence.title', 'Submit Dispute Evidence')}</DialogTitle>
          <DialogDescription>
            {t('admin.payments.disputes.evidence.description', 'Provide evidence to contest the dispute for {user}').replace('{user}', dispute.user?.name || '')}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-3 overflow-y-auto pe-1">
          <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[13.5px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {t('admin.payments.disputes.evidence.deadlineAlert', 'Evidence must be submitted by {date}. Submit comprehensive evidence to increase chances of winning.').replace('{date}', date(dispute.evidenceDue))}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">
                {t('admin.payments.disputes.evidence.customerName', 'Customer Name')} <span className="text-red-600">*</span>
              </span>
              <input value={form.customerName} onChange={(e) => set('customerName', e.target.value)} className={field('customerName')} />
              {err('customerName')}
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">
                {t('admin.payments.disputes.evidence.customerEmail', 'Customer Email')} <span className="text-red-600">*</span>
              </span>
              <input type="email" dir="ltr" value={form.customerEmail} onChange={(e) => set('customerEmail', e.target.value)} className={field('customerEmail')} />
              {err('customerEmail')}
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">{t('admin.payments.disputes.evidence.customerPurchaseIp', 'Customer Purchase IP')}</span>
              <input
                dir="ltr"
                value={form.customerPurchaseIp}
                onChange={(e) => set('customerPurchaseIp', e.target.value)}
                placeholder={t('admin.payments.disputes.evidence.customerPurchaseIpPlaceholder', 'e.g., 192.168.1.1')}
                className={field('customerPurchaseIp')}
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-semibold">{t('admin.payments.disputes.evidence.receiptUrl', 'Receipt URL')}</span>
              <input
                type="url"
                dir="ltr"
                value={form.receiptUrl}
                onChange={(e) => set('receiptUrl', e.target.value)}
                placeholder={t('admin.payments.disputes.evidence.receiptUrlPlaceholder', 'https://...')}
                className={field('receiptUrl')}
              />
              {err('receiptUrl')}
            </label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">
              {t('admin.payments.disputes.evidence.productDescription', 'Product Description')} <span className="text-red-600">*</span>
            </span>
            <textarea
              rows={3}
              value={form.productDescription}
              onChange={(e) => set('productDescription', e.target.value)}
              placeholder={t('admin.payments.disputes.evidence.productDescriptionPlaceholder', 'Detailed description of the product/service provided')}
              className={area('productDescription')}
            />
            {err('productDescription')}
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">{t('admin.payments.disputes.evidence.customerCommunication', 'Customer Communication')}</span>
            <textarea
              rows={4}
              value={form.customerCommunication}
              onChange={(e) => set('customerCommunication', e.target.value)}
              placeholder={t('admin.payments.disputes.evidence.customerCommunicationPlaceholder', 'Any email exchanges, support tickets, or other communications with the customer')}
              className={area('customerCommunication')}
            />
          </label>
          <p className="text-[13px] text-muted-foreground">{t('admin.payments.disputes.evidence.onceNote', 'Evidence is sent to Stripe and the bank. It can be sent once, so check it before sending.')}</p>
        </div>
        <DialogFooter className="gap-2">
          <button type="button" onClick={onClose} disabled={sending} className={kitButton.secondary}>
            {t('common.cancel', 'Cancel')}
          </button>
          <button type="button" onClick={() => void submit()} disabled={sending} className={kitButton.primary}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" aria-hidden />}
            {t('admin.payments.disputes.evidence.submit', 'Submit Evidence')}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
