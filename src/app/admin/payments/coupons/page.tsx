'use client';

export const dynamic = 'force-dynamic';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Loader2, PauseCircle, Plus, RefreshCw, Search, Ticket, Trash2, WifiOff } from 'lucide-react';
import { AdminLayout } from '@/components/admin/AdminLayout';
import { useAdminLanguage, useCurrency } from '@/context/AppContext';
import { useToast } from '@/components/ui/use-toast';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  ClearFilters,
  IconButton,
  KpiItem,
  KpiStrip,
  ListCell,
  ListFooter,
  ListPanel,
  ListRow,
  ListRowMain,
  ListSearch,
  ListSkeleton,
  ListState,
  PageTitle,
  QuickPills,
  StatusDot,
  joinedBar,
  joinedSegment,
  kitButton,
  usePagedList,
} from '@/components/admin/notifications/kit';

type Coupon = {
  id: string;
  code: string;
  discount_type: 'percent' | 'amount';
  discount_value: number;
  expires_at: string | null;
  max_uses: number | null;
  product_ids: string[] | null;
  subscription_charges: number | null;
  is_active: boolean;
  created_at: string;
  uses: number;
};
type ProductOption = { id: string; title: string; allow_coupons?: boolean };
type StatusFilter = 'all' | 'working' | 'off';

type Draft = {
  id: string | null;
  code: string;
  discount_type: 'percent' | 'amount';
  discount_value: string;
  expires_at: string;
  max_uses: string;
  allProducts: boolean;
  product_ids: string[];
  everyCharge: boolean;
  subscription_charges: string;
  is_active: boolean;
};

const EMPTY: Draft = {
  id: null,
  code: '',
  discount_type: 'percent',
  discount_value: '',
  expires_at: '',
  max_uses: '',
  allProducts: true,
  product_ids: [],
  everyCharge: true,
  subscription_charges: '3',
  is_active: true,
};

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Coupons: codes clients type in the enrollment's payment step (approved
 * mockup "הנחות: שלוש דרכים", column 3). A product shows the code box only
 * when "Allow coupon codes" is on in its pricing step. Enrollments that used a
 * code keep their discount if the code is later changed or deleted.
 */
export default function CouponsPage() {
  const { t, direction, language } = useAdminLanguage();
  const currency = useCurrency().config?.code ?? 'USD';
  const { toast } = useToast();
  const rtl = direction === 'rtl';

  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');

  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const tRef = useRef({ t, toast });
  tRef.current = { t, toast };

  const load = async () => {
    setLoading(true);
    try {
      const [cRes, pRes] = await Promise.all([fetch('/api/admin/coupons', { cache: 'no-store' }), fetch('/api/admin/products', { cache: 'no-store' })]);
      if (!cRes.ok) throw new Error('coupons');
      setCoupons(await cRes.json());
      const p = pRes.ok ? await pRes.json() : null;
      setProducts(
        (Array.isArray(p?.data) ? p.data : [])
          .filter((x: any) => !['free', 'external', 'per_session'].includes(x.payment_model))
          .map((x: any) => ({ id: x.id, title: x.title, allow_coupons: !!x.allow_coupons })),
      );
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const working = (c: Coupon) =>
    c.is_active && !(c.expires_at && c.expires_at.slice(0, 10) < today()) && !(c.max_uses !== null && c.uses >= c.max_uses);

  const counts = useMemo(
    () => ({ all: coupons.length, working: coupons.filter(working).length, off: coupons.filter((c) => !working(c)).length, uses: coupons.reduce((s, c) => s + c.uses, 0) }),
    [coupons],
  );

  const shown = useMemo(() => {
    const q = search.trim().toUpperCase();
    return coupons.filter((c) => (status === 'all' || (status === 'working' ? working(c) : !working(c))) && (!q || c.code.includes(q)));
  }, [coupons, search, status]);

  const paged = usePagedList(shown, `${search}|${status}`);
  const filtersOn = !!search || status !== 'all';
  const clearFilters = () => {
    setSearch('');
    setStatus('all');
  };
  const num = (n: number) => n.toLocaleString();
  const money = (n: number) => {
    try {
      return new Intl.NumberFormat(language === 'he' ? 'he-IL' : 'en-US', { style: 'currency', currency, maximumFractionDigits: 2 }).format(n);
    } catch {
      return `${n} ${currency}`;
    }
  };
  const dateText = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(language === 'he' ? 'he-IL' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  const valueText = (c: Pick<Coupon, 'discount_type' | 'discount_value'>) => (c.discount_type === 'percent' ? `${Number(c.discount_value)}%` : money(Number(c.discount_value)));
  const productsText = (c: Coupon) =>
    !c.product_ids?.length
      ? t('admin.coupons.allProducts', 'All products')
      : c.product_ids.length === 1
        ? products.find((p) => p.id === c.product_ids![0])?.title ?? t('admin.coupons.oneProduct', '1 product')
        : t('admin.coupons.nProducts', '{n} products').replace('{n}', String(c.product_ids.length));
  const statusText = (c: Coupon) => {
    if (!c.is_active) return { tone: 'grey' as const, text: t('admin.coupons.status.off', 'Turned off') };
    if (c.expires_at && c.expires_at.slice(0, 10) < today()) return { tone: 'grey' as const, text: t('admin.coupons.status.expired', 'Expired') };
    if (c.max_uses !== null && c.uses >= c.max_uses) return { tone: 'orange' as const, text: t('admin.coupons.status.usedUp', 'Used up') };
    return { tone: 'green' as const, text: t('admin.coupons.status.working', 'Working') };
  };

  // ----- The dialog -----
  const openNew = () => {
    setDraft({ ...EMPTY });
    setErrors({});
    setConfirmDelete(false);
  };
  const openEdit = (c: Coupon) => {
    setDraft({
      id: c.id,
      code: c.code,
      discount_type: c.discount_type,
      discount_value: String(Number(c.discount_value)),
      expires_at: c.expires_at ? c.expires_at.slice(0, 10) : '',
      max_uses: c.max_uses ? String(c.max_uses) : '',
      allProducts: !c.product_ids?.length,
      product_ids: c.product_ids ?? [],
      everyCharge: c.subscription_charges === null,
      subscription_charges: c.subscription_charges ? String(c.subscription_charges) : '3',
      is_active: c.is_active,
    });
    setErrors({});
    setConfirmDelete(false);
  };
  const patch = (p: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...p } : d));
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(p)) delete next[k === 'discount_type' ? 'discount_value' : k];
      return next;
    });
  };

  const message = (code: string) =>
    (
      {
        code_required: t('admin.coupons.err.code', 'Enter a code'),
        code_format: t('admin.coupons.err.codeFormat', 'Letters (A–Z), numbers, - or _ only, 2 to 40 characters'),
        code_taken: t('admin.coupons.err.codeTaken', 'There is already a coupon with this code'),
        value_required: t('admin.coupons.err.value', 'Enter the discount (more than 0)'),
        percent_max: t('admin.coupons.err.percentMax', 'A percent discount can be at most 100'),
        max_uses: t('admin.coupons.err.maxUses', 'Enter a number of times, or leave it empty for no limit'),
        charges: t('admin.coupons.err.charges', 'Enter how many charges (1 or more)'),
        product_ids: t('admin.coupons.err.products', 'Choose at least one product'),
      } as Record<string, string>
    )[code] ?? t('admin.coupons.err.save', "The coupon couldn't be saved. Please try again.");

  const save = async () => {
    if (!draft) return;
    // Required fields, before sending.
    const e: Record<string, string> = {};
    if (!draft.code.trim()) e.code = message('code_required');
    else if (!/^[A-Z0-9_-]{2,40}$/.test(draft.code.trim().toUpperCase())) e.code = message('code_format');
    const value = Number(draft.discount_value);
    if (!(value > 0)) e.discount_value = message('value_required');
    else if (draft.discount_type === 'percent' && value > 100) e.discount_value = message('percent_max');
    if (draft.max_uses && !(Number(draft.max_uses) >= 1)) e.max_uses = message('max_uses');
    if (!draft.allProducts && draft.product_ids.length === 0) e.product_ids = message('product_ids');
    if (!draft.everyCharge && !(Number(draft.subscription_charges) >= 1)) e.subscription_charges = message('charges');
    if (Object.keys(e).length) {
      setErrors(e);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(draft.id ? `/api/admin/coupons/${draft.id}` : '/api/admin/coupons', {
        method: draft.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: draft.code,
          discount_type: draft.discount_type,
          discount_value: value,
          expires_at: draft.expires_at || null,
          max_uses: draft.max_uses ? Number(draft.max_uses) : null,
          product_ids: draft.allProducts ? null : draft.product_ids,
          subscription_charges: draft.everyCharge ? null : Number(draft.subscription_charges),
          is_active: draft.is_active,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.field) setErrors({ [data.field]: message(data.error) });
        else toast({ title: message(''), variant: 'destructive' });
        return;
      }
      toast({ title: t('admin.coupons.saved', 'The coupon was saved') });
      setDraft(null);
      void load();
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!draft?.id) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/coupons/${draft.id}`, { method: 'DELETE' });
      if (!res.ok) {
        toast({ title: t('admin.coupons.err.delete', "The coupon couldn't be deleted. Please try again."), variant: 'destructive' });
        return;
      }
      toast({ title: t('admin.coupons.deleted', 'The coupon was deleted') });
      setDraft(null);
      void load();
    } finally {
      setSaving(false);
    }
  };

  const COLS = 'minmax(0,1fr) 120px minmax(0,1.2fr) 110px 120px';
  const createButton = (
    <button type="button" onClick={openNew} className={kitButton.primary}>
      <Plus className="h-4 w-4" aria-hidden />
      {t('admin.coupons.new', 'New coupon')}
    </button>
  );

  let state: ReactNode = undefined;
  if (!loaded || (loading && coupons.length === 0)) state = <ListSkeleton />;
  else if (loadError && coupons.length === 0)
    state = (
      <ListState
        icon={WifiOff}
        tone="red"
        title={t('admin.list.loadError', "We couldn't load the list")}
        text={t('admin.list.loadErrorText', 'The internet connection may have dropped. Nothing was deleted.')}
        action={
          <button type="button" onClick={() => void load()} className={kitButton.primary}>
            {t('admin.list.retry', 'Try again')}
          </button>
        }
      />
    );
  else if (coupons.length === 0)
    state = (
      <ListState
        icon={Ticket}
        title={t('admin.coupons.empty', 'No coupons yet')}
        text={t('admin.coupons.emptyText', 'Create a code, then turn on "Allow coupon codes" in the product\'s pricing step.')}
        action={createButton}
      />
    );
  else if (shown.length === 0)
    state = (
      <ListState
        icon={Search}
        tone="grey"
        title={t('admin.coupons.noMatch', 'No coupons match')}
        text={t('admin.list.noMatchText', 'Clear the search and filters to see the whole list.')}
        action={
          <button type="button" onClick={clearFilters} className={kitButton.secondary}>
            {t('admin.users.filters.clear', 'Clear Filters')}
          </button>
        }
      />
    );

  const field = 'grid gap-1.5';
  const err = (k: string) => (errors[k] ? <p id={`${k}_error`} className="m-0 text-sm font-medium text-destructive">{errors[k]}</p> : null);

  return (
    <AdminLayout>
      <div className="w-full space-y-5 p-4 md:p-6" dir={direction}>
        <PageTitle
          icon={Ticket}
          title={t('admin.coupons.title', 'Coupons')}
          badge={loaded ? num(counts.all) : undefined}
          description={t('admin.coupons.description', 'Discount codes clients type when they pay. Only products with "Allow coupon codes" on show the code box.')}
          actions={createButton}
        />

        <KpiStrip label={t('admin.list.numbers', 'Numbers')}>
          <KpiItem icon={<Ticket />} label={t('admin.coupons.kpi.all', 'All coupons')} value={loaded ? num(counts.all) : '—'} onClick={clearFilters} />
          <KpiItem
            icon={<CheckCircle2 />}
            tone="green"
            label={t('admin.coupons.status.working', 'Working')}
            value={loaded ? num(counts.working) : '—'}
            onClick={() => setStatus((s) => (s === 'working' ? 'all' : 'working'))}
            active={status === 'working'}
            activeNote={t('admin.list.filteredNow', 'Filtered now')}
          />
          <KpiItem
            icon={<PauseCircle />}
            tone="grey"
            label={t('admin.coupons.kpi.off', 'Not working')}
            value={loaded ? num(counts.off) : '—'}
            subtitle={t('admin.coupons.kpi.offSub', 'Off, expired or used up')}
            onClick={() => setStatus((s) => (s === 'off' ? 'all' : 'off'))}
            active={status === 'off'}
            activeNote={t('admin.list.filteredNow', 'Filtered now')}
          />
          <KpiItem icon={<CheckCircle2 />} tone="blue" label={t('admin.coupons.kpi.uses', 'Times used')} value={loaded ? num(counts.uses) : '—'} />
        </KpiStrip>

        <ListPanel
          label={t('admin.coupons.title', 'Coupons')}
          toolbar={
            <>
              <ListSearch
                value={search}
                onChange={setSearch}
                placeholder={t('admin.coupons.search', 'Search by code')}
                clearLabel={t('admin.users.list.clearSearch', 'Clear search')}
              />
              <IconButton label={t('common.refresh', 'Refresh')} onClick={() => void load()} disabled={loading}>
                <RefreshCw className={`h-[18px] w-[18px] ${loading ? 'animate-spin' : ''}`} aria-hidden />
              </IconButton>
            </>
          }
          pills={
            <>
              <QuickPills<StatusFilter>
                label={t('admin.payments.products.status', 'Status')}
                value={status}
                onChange={setStatus}
                options={[
                  { value: 'all', label: t('admin.payments.products.all', 'All'), count: counts.all },
                  { value: 'working', label: t('admin.coupons.status.working', 'Working'), count: counts.working },
                  { value: 'off', label: t('admin.coupons.kpi.off', 'Not working'), count: counts.off },
                ]}
              />
              <span className="shrink-0">
                <ClearFilters show={filtersOn} label={t('admin.users.filters.clear', 'Clear Filters')} onClear={clearFilters} />
              </span>
            </>
          }
          columns={COLS}
          head={[
            t('admin.coupons.col.code', 'Code'),
            t('admin.coupons.col.discount', 'Discount'),
            t('admin.coupons.col.products', 'Products'),
            t('admin.coupons.col.used', 'Used'),
            t('admin.payments.products.status', 'Status'),
          ]}
          state={state}
          footer={
            loaded && shown.length > 0 ? (
              <ListFooter
                showingText={t('admin.users.list.showingRange', 'Showing {from}–{to} of {total}')
                  .replace('{from}', num(paged.start + 1))
                  .replace('{to}', num(paged.start + paged.pageItems.length))
                  .replace('{total}', num(shown.length))}
                pageText={t('admin.users.list.pageOf', 'Page {page} of {pages}').replace('{page}', String(paged.page)).replace('{pages}', String(paged.totalPages))}
                page={paged.page}
                totalPages={paged.totalPages}
                onPage={paged.setPage}
                prevLabel={t('admin.users.list.prevPage', 'Previous page')}
                nextLabel={t('admin.users.list.nextPage', 'Next page')}
                rtl={rtl}
              />
            ) : undefined
          }
        >
          {paged.pageItems.map((c) => {
            const st = statusText(c);
            return (
              <ListRow key={c.id} columns={COLS} onOpen={() => openEdit(c)} label={c.code} rtl={rtl}>
                <ListRowMain
                  lead={
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                      <Ticket className="h-[18px] w-[18px]" aria-hidden />
                    </span>
                  }
                  title={<bdi dir="ltr" className="font-bold tracking-wide">{c.code}</bdi>}
                  sub={
                    c.expires_at
                      ? t('admin.coupons.until', 'Until {date}').replace('{date}', dateText(c.expires_at))
                      : t('admin.coupons.noEnd', 'No end date')
                  }
                />
                <ListCell label={t('admin.coupons.col.discount', 'Discount')}>
                  <span className="font-semibold" dir="ltr">{valueText(c)}</span>
                  {c.subscription_charges && (
                    <span className="block text-[13px] text-muted-foreground">
                      {t('admin.coupons.firstN', 'First {n} charges').replace('{n}', String(c.subscription_charges))}
                    </span>
                  )}
                </ListCell>
                <ListCell label={t('admin.coupons.col.products', 'Products')}>
                  <bdi className="line-clamp-2">{productsText(c)}</bdi>
                </ListCell>
                <ListCell label={t('admin.coupons.col.used', 'Used')}>
                  <span className="tabular-nums">
                    {c.max_uses ? `${num(c.uses)} / ${num(c.max_uses)}` : num(c.uses)}
                  </span>
                </ListCell>
                <ListCell label={t('admin.payments.products.status', 'Status')}>
                  <StatusDot tone={st.tone}>{st.text}</StatusDot>
                </ListCell>
              </ListRow>
            );
          })}
        </ListPanel>
      </div>

      <Dialog open={!!draft} onOpenChange={(open) => !open && !saving && setDraft(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg" dir={direction}>
          {draft && (
            <div className="grid gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <DialogTitle>{draft.id ? t('admin.coupons.edit', 'Edit coupon') : t('admin.coupons.new', 'New coupon')}</DialogTitle>
                  <DialogDescription className="mt-1">
                    {t('admin.coupons.dialogText', 'Enrollments that already used the code keep their discount if you change or delete it.')}
                  </DialogDescription>
                </div>
              </div>

              <div className={field}>
                <Label htmlFor="coupon_code">{t('admin.coupons.col.code', 'Code')} *</Label>
                <Input
                  id="coupon_code"
                  dir="ltr"
                  value={draft.code}
                  onChange={(e) => patch({ code: e.target.value.toUpperCase().replace(/\s/g, '') })}
                  placeholder="ADLER20"
                  maxLength={40}
                  aria-invalid={!!errors.code}
                  aria-describedby={errors.code ? 'code_error' : undefined}
                  className={`font-bold tracking-wide ${errors.code ? 'border-destructive' : ''}`}
                />
                {err('code')}
              </div>

              <div className={field}>
                <Label htmlFor="coupon_value">{t('admin.coupons.col.discount', 'Discount')} *</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={joinedBar} role="group" aria-label={t('admin.coupons.type', 'Kind of discount')}>
                    <button type="button" className={joinedSegment(draft.discount_type === 'percent')} aria-pressed={draft.discount_type === 'percent'} onClick={() => patch({ discount_type: 'percent' })}>
                      {t('admin.coupons.percent', 'Percent %')}
                    </button>
                    <button type="button" className={joinedSegment(draft.discount_type === 'amount')} aria-pressed={draft.discount_type === 'amount'} onClick={() => patch({ discount_type: 'amount' })}>
                      {t('admin.coupons.amount', 'Amount')} ({currency})
                    </button>
                  </span>
                  <Input
                    id="coupon_value"
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.discount_value}
                    onChange={(e) => patch({ discount_value: e.target.value })}
                    aria-invalid={!!errors.discount_value}
                    aria-describedby={errors.discount_value ? 'discount_value_error' : undefined}
                    className={`w-32 ${errors.discount_value ? 'border-destructive' : ''}`}
                  />
                </div>
                {err('discount_value')}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className={field}>
                  <Label htmlFor="coupon_expires">{t('admin.coupons.expires', 'Works until (last day)')}</Label>
                  <Input id="coupon_expires" type="date" value={draft.expires_at} onChange={(e) => patch({ expires_at: e.target.value })} />
                  <span className="text-xs text-muted-foreground">{t('admin.coupons.expiresHint', 'Empty: no end date')}</span>
                </div>
                <div className={field}>
                  <Label htmlFor="coupon_max">{t('admin.coupons.maxUses', 'How many times')}</Label>
                  <Input
                    id="coupon_max"
                    type="number"
                    min="1"
                    step="1"
                    value={draft.max_uses}
                    onChange={(e) => patch({ max_uses: e.target.value })}
                    aria-invalid={!!errors.max_uses}
                    aria-describedby={errors.max_uses ? 'max_uses_error' : undefined}
                    className={errors.max_uses ? 'border-destructive' : ''}
                  />
                  {errors.max_uses ? err('max_uses') : <span className="text-xs text-muted-foreground">{t('admin.coupons.maxUsesHint', 'Empty: no limit')}</span>}
                </div>
              </div>

              <fieldset className={field}>
                <legend className="mb-1.5 text-sm font-medium">{t('admin.coupons.col.products', 'Products')}</legend>
                <span className={joinedBar} role="group">
                  <button type="button" className={joinedSegment(draft.allProducts)} aria-pressed={draft.allProducts} onClick={() => patch({ allProducts: true, product_ids: [] })}>
                    {t('admin.coupons.allProducts', 'All products')}
                  </button>
                  <button type="button" className={joinedSegment(!draft.allProducts)} aria-pressed={!draft.allProducts} onClick={() => patch({ allProducts: false })}>
                    {t('admin.coupons.someProducts', 'Only some')}
                  </button>
                </span>
                {!draft.allProducts && (
                  <div className={`mt-2 max-h-52 overflow-y-auto rounded-lg border p-2 ${errors.product_ids ? 'border-destructive' : 'border-border'}`}>
                    {products.map((p) => {
                      const on = draft.product_ids.includes(p.id);
                      return (
                        <label key={p.id} className="flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-md px-2 hover:bg-muted">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-[hsl(var(--primary))]"
                            checked={on}
                            onChange={() => patch({ product_ids: on ? draft.product_ids.filter((x) => x !== p.id) : [...draft.product_ids, p.id] })}
                          />
                          <bdi className="flex-1 text-sm">{p.title}</bdi>
                          {!p.allow_coupons && <span className="text-[12px] text-muted-foreground">{t('admin.coupons.codesOff', 'codes off in the product')}</span>}
                        </label>
                      );
                    })}
                  </div>
                )}
                {err('product_ids')}
              </fieldset>

              <fieldset className={field}>
                <legend className="mb-1.5 text-sm font-medium">{t('admin.coupons.charges', 'For memberships, the discount is on')}</legend>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={joinedBar} role="group">
                    <button type="button" className={joinedSegment(draft.everyCharge)} aria-pressed={draft.everyCharge} onClick={() => patch({ everyCharge: true })}>
                      {t('admin.coupons.everyCharge', 'Every charge')}
                    </button>
                    <button type="button" className={joinedSegment(!draft.everyCharge)} aria-pressed={!draft.everyCharge} onClick={() => patch({ everyCharge: false })}>
                      {t('admin.coupons.firstCharges', 'The first charges')}
                    </button>
                  </span>
                  {!draft.everyCharge && (
                    <Input
                      type="number"
                      min="1"
                      step="1"
                      value={draft.subscription_charges}
                      onChange={(e) => patch({ subscription_charges: e.target.value })}
                      aria-label={t('admin.coupons.howManyCharges', 'How many charges')}
                      aria-invalid={!!errors.subscription_charges}
                      className={`w-20 ${errors.subscription_charges ? 'border-destructive' : ''}`}
                    />
                  )}
                </div>
                {err('subscription_charges')}
                <span className="text-xs text-muted-foreground">{t('admin.coupons.chargesHint', 'One-time and installment payments always get the discount on the whole price.')}</span>
              </fieldset>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                <div>
                  <p className="m-0 text-sm font-medium">{t('admin.coupons.active', 'The code works')}</p>
                  <p className="m-0 text-xs text-muted-foreground">{t('admin.coupons.activeHint', 'Turn off to stop it without deleting it')}</p>
                </div>
                <Switch checked={draft.is_active} onCheckedChange={(on) => patch({ is_active: on })} aria-label={t('admin.coupons.active', 'The code works')} />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                {draft.id ? (
                  confirmDelete ? (
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      {t('admin.coupons.deleteSure', 'Delete this coupon?')}
                      <button type="button" onClick={remove} disabled={saving} className={`${kitButton.secondary} border-red-300 text-red-700`}>
                        {t('common.delete', 'Delete')}
                      </button>
                      <button type="button" onClick={() => setConfirmDelete(false)} className={kitButton.secondary}>
                        {t('common.cancel', 'Cancel')}
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirmDelete(true)} className={`${kitButton.secondary} text-red-700`}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                      {t('common.delete', 'Delete')}
                    </button>
                  )
                ) : (
                  <span />
                )}
                <span className="flex gap-2">
                  <button type="button" onClick={() => setDraft(null)} disabled={saving} className={kitButton.secondary}>
                    {t('common.cancel', 'Cancel')}
                  </button>
                  <button type="button" onClick={save} disabled={saving} className={kitButton.primary}>
                    {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    {t('common.save', 'Save')}
                  </button>
                </span>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
