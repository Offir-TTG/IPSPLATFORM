'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAdminLanguage, useCurrency } from '@/context/AppContext';
import { Product, ProductFormData, PaymentModel, ProductType, PaymentPlanConfig } from '@/types/product';
import { ContentSelector } from '@/components/products/ContentSelector';
import { PaymentPlanConfig as PaymentPlanConfigComponent } from '@/components/products/PaymentPlanConfig';
import { DocuSignConfig } from '@/components/products/DocuSignConfig';
import { PaymentPlanSelector } from '@/components/products/PaymentPlanSelector';
import { EmailTemplateSelector } from '@/components/products/EmailTemplateSelector';
import { SaveBar, saveBarText, useLeaveGuard } from '@/components/admin/notifications/kit';
import { SubscriptionPriceSection } from './SubscriptionPriceSection';
import { CoachingServiceFields } from './CoachingServiceFields';
import { ProductImageField } from './ProductImageField';
import { ProductDiscountFields } from './ProductDiscountFields';
import { PricingSummary } from './PricingSummary';
import { emailsForForm, emailsForSave } from '@/lib/enroll/noEmail';
import { PLAN_TONE } from '@/components/admin/plans/planFormat';
import { EMPTY_FUTURE_PRICE, FuturePriceFields, checkFuturePrice, type FuturePriceDraft } from './FuturePriceFields';
import {
  Plus,
  Edit,
  Trash2,
  Link2,
  Package,
  DollarSign,
  Search,
  ArrowLeft,
  BookOpen,
  GraduationCap,
  Video,
  Users,
  Star,
  FileSignature,
  Grid3x3,
  Calendar,
  Sparkles,
  XCircle,
  Info,
  Check,
  X,
} from 'lucide-react';


// Name and description first; completion, access and on/off have their own step.
const STEP_IDS = ['basic', 'details', 'content', 'pricing', 'emails', 'integrations'] as const;
type StepId = (typeof STEP_IDS)[number];

/** The custom payment types, as cards: picture, name, one line on how it charges. */
const CUSTOM_MODELS: { model: PaymentModel; picture: 'one_time' | 'deposit' | 'subscription' | 'per_session' | 'free' | 'external'; name: [string, string]; text: [string, string] }[] = [
  { model: 'one_time', picture: 'one_time', name: ['products.pricing.one_time', 'One-time Payment'], text: ['products.pricing.cards.oneTimeText', 'The full price at enrollment.'] },
  { model: 'deposit_then_plan', picture: 'deposit', name: ['products.pricing.deposit_installments', 'Deposit + Installments'], text: ['products.pricing.cards.depositText', 'A deposit at enrollment, the rest in installments.'] },
  { model: 'subscription', picture: 'subscription', name: ['products.pricing.subscription', 'Subscription'], text: ['products.pricing.cards.subscriptionText', 'Charged again every period until cancelled.'] },
  { model: 'per_session', picture: 'per_session', name: ['admin.payments.plans.form.perSession', 'Pay per session'], text: ['admin.payments.plans.wizard.perSessionText', 'Nothing upfront: the card is saved, and each session is charged when it is held.'] },
  { model: 'free', picture: 'free', name: ['products.payment_model.free', 'Free'], text: ['products.pricing.cards.freeText', 'No payment.'] },
  { model: 'external', picture: 'external', name: ['products.payment_model.external', 'Paid outside the portal'], text: ['products.pricing.cards.externalText', 'Payment is handled elsewhere (e.g. Keap). No price here, nothing is charged.'] },
];

/** Free and "paid outside the portal" products have no price. */
const hasNoPrice = (model: PaymentModel) => model === 'free' || model === 'external';

/** A sale price that is on must be more than 0 and lower than the price. */
function checkSalePrice(data: ProductFormData, t: (key: string, fallback: string) => string): string | null {
  if (hasNoPrice(data.payment_model) || data.payment_model === 'per_session') return null;
  if (data.sale_price === null || data.sale_price === undefined) return null;
  if (!(data.sale_price > 0)) return t('products.discounts.saleRequired', 'Enter the sale price, or turn the sale off');
  if (data.price && data.sale_price >= data.price) return t('products.discounts.saleLower', 'The sale price must be lower than the price');
  return null;
}

/** Which step each check belongs to, so Save can open the step with the problem. */
const ERROR_STEP: Record<string, StepId> = {
  title: 'basic',
  program_id: 'content',
  course_id: 'content',
  contains_courses: 'content',
  session_count: 'content',
  price: 'pricing',
  sale_price: 'pricing',
  session_amount: 'pricing',
  deposit_type: 'pricing',
  deposit_percentage: 'pricing',
  deposit_amount: 'pricing',
  installments: 'pricing',
  subscription_interval: 'pricing',
  payment_plans: 'pricing',
  future_amount: 'pricing',
  future_date: 'pricing',
  future_applies: 'pricing',
  signature_template_id: 'integrations',
  confirmation_template: 'emails',
};

/**
 * Creating or editing a product, step by step on its own page (it used to
 * be a dialog with tabs). Every field, check and saving rule is the same as
 * before: Continue stops on a step with something missing and says why by
 * the field; Save checks every step and opens the first one with a problem.
 * Saving is in the floating bar that appears once something changes.
 */
export function ProductWizard({ product, onSave, t }: {
  product: Product | null;
  /** Saves; resolves true when it worked, so the bar can settle. */
  onSave: (product: ProductFormData) => Promise<boolean>;
  t: (key: string, fallback: string) => string;
}) {
  const { direction } = useAdminLanguage();
  const isRtl = direction === 'rtl';
  // Every price is in the business currency (Organization settings); the server sets it on save.
  const businessCurrency = useCurrency().config?.code ?? product?.currency ?? 'USD';
  const [formData, setFormData] = useState<ProductFormData>({
    type: 'course',
    title: '',
    description: '',
    payment_model: 'one_time',
    price: 0,
    currency: 'USD',
    payment_plan: {},
    requires_signature: false,
    completion_benefit: '',
    completion_description: '',
    access_duration: '',
    access_description: '',
    is_active: true,
  });

  // Payment plan selection state
  const [useTemplates, setUseTemplates] = useState(false);

  // Payment configuration mode: 'custom' or 'template'
  const [configMode, setConfigMode] = useState<'custom' | 'template'>('custom');
  // A future membership price for a new product (scheduled once it is created).
  const [futurePrice, setFuturePrice] = useState<FuturePriceDraft>(EMPTY_FUTURE_PRICE);
  // Subscription plans (id -> own price or null, and how often), to know when the product is a membership.
  const [subscriptionPlans, setSubscriptionPlans] = useState<Map<string, { amount: number | null; frequency: string }>>(new Map());
  // Per-session plans (id -> price per session): a product on one costs its sessions × that price.
  const [sessionPlans, setSessionPlans] = useState<Map<string, number>>(new Map());
  // Read again when the admin comes back to this tab, so a plan price changed
  // on the Payment plans page shows here without leaving the product.
  useEffect(() => {
    const loadPlans = () =>
      void fetch('/api/admin/payments/plans', { cache: 'no-store' })
        .then((r) => r.json())
        .then((plans: any[]) => {
          const list = Array.isArray(plans) ? plans : [];
          setSubscriptionPlans(
            new Map(list.filter((p) => p.plan_type === 'subscription').map((p) => [p.id, { amount: Number(p.subscription_amount) > 0 ? Number(p.subscription_amount) : null, frequency: p.subscription_frequency || 'monthly' }])),
          );
          setSessionPlans(new Map(list.filter((p) => p.plan_type === 'per_session' && Number(p.session_amount) > 0).map((p) => [p.id, Number(p.session_amount)])));
        })
        .catch(() => undefined);
    loadPlans();
    const onVisible = () => document.visibilityState === 'visible' && loadPlans();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  // Error states for inline display
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Submitting state
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Counts saves, so the membership price box reads the saved price again.
  const [saveCount, setSaveCount] = useState(0);

  // Enrollment stats for warning
  const [enrollmentStats, setEnrollmentStats] = useState<{
    active_enrollments: number;
    pending_invitations: number;
    total: number;
  } | null>(null);

  // Active tab state
  const [activeTab, setActiveTab] = useState<string>('basic');

  // Use ref to access product without adding it as a dependency
  const productRef = useRef(product);
  useEffect(() => {
    productRef.current = product;
  }, [product]);

  // Use ref to track formData without causing callback recreation
  const formDataRef = useRef(formData);
  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  // ----- Pricing step (approved mockup "שלב מחיר: הפריסה החדשה") -----
  const pricingCard = 'space-y-3.5 rounded-2xl border border-border bg-card p-4 sm:p-5';
  const pricingTitle = 'm-0 text-[17px] font-bold [font-family:inherit]';
  const foldButton = 'inline-flex min-h-11 shrink-0 items-center rounded-lg border border-border bg-card px-4 text-sm font-semibold text-primary hover:bg-muted';
  const choiceTile = (on: boolean) =>
    `relative flex min-h-[76px] flex-col justify-center gap-0.5 rounded-xl border p-3 pe-8 text-start transition-colors ${
      on ? 'border-primary bg-primary/5 shadow-[inset_0_0_0_1px_hsl(var(--primary))]' : 'border-border hover:border-primary/40'
    }`;
  // A payment type of its own. Coming from "several options" clears the chosen plans, as before.
  const pickModel = (model: PaymentModel) => {
    if (configMode === 'template') {
      setConfigMode('custom');
      setUseTemplates(false);
      setFormData((f) => ({ ...f, default_payment_plan_id: undefined, alternative_payment_plan_ids: [], payment_model: model, payment_plan: {} }));
    } else if (formData.payment_model !== model) {
      setFormData((f) => ({ ...f, payment_model: model, payment_plan: {} }));
    } else return;
    setValidationErrors({});
  };
  // Several options from the existing plans. Clears the own payment type's settings, as before.
  const pickTemplates = () => {
    if (configMode === 'template') return;
    setConfigMode('template');
    setUseTemplates(true);
    setValidationErrors({});
    setFormData((f) => ({ ...f, payment_model: 'one_time', payment_plan: {} }));
  };
  // The first payment date: a small link until it is used.
  const [showFirstDate, setShowFirstDate] = useState(false);
  const renderFirstDate = (id: string, help: string) =>
    showFirstDate || formData.payment_start_date ? (
      <div className="space-y-1.5 border-t border-border pt-3.5">
        <Label htmlFor={id} suppressHydrationWarning>
          {t('products.planCards.firstDate', 'First payment date')}{' '}
          <span className="text-xs font-medium text-muted-foreground">· {t('common.optional', 'Optional')}</span>
        </Label>
        <Input
          type="date"
          id={id}
          value={formData.payment_start_date || ''}
          onChange={(e) => setFormData({ ...formData, payment_start_date: e.target.value || undefined })}
          min={new Date().toISOString().split('T')[0]}
          className={`max-w-[220px] ${isRtl ? 'text-right' : 'text-left'}`}
        />
        <p className="text-[13px] text-muted-foreground" suppressHydrationWarning>{help}</p>
      </div>
    ) : (
      <button type="button" onClick={() => setShowFirstDate(true)} className="min-h-10 text-sm font-semibold text-primary hover:underline">
        + {t('products.pricing.addFirstDate', 'A date for the first payment (optional)')}
      </button>
    );
  // Sale price and coupons: not where nothing is charged here.
  const canDiscount = !(configMode === 'custom' && (hasNoPrice(formData.payment_model) || formData.payment_model === 'per_session'));
  const [openDiscounts, setOpenDiscounts] = useState(false);
  const [openPriceChange, setOpenPriceChange] = useState(false);
  // An error inside a folded part opens it, so the reason shows by the field.
  const discountsOpen = openDiscounts || !!validationErrors.sale_price;
  const priceChangeOpen = openPriceChange || Object.keys(validationErrors).some((k) => k.startsWith('future_') && validationErrors[k]);
  const saleOnNow = formData.sale_price != null && Number(formData.sale_price) > 0;
  const discountSummary = [
    saleOnNow
      ? t('products.pricing.saleIs', 'Sale: {price}').replace('{price}', `${Number(formData.sale_price).toLocaleString()} ${businessCurrency}`)
      : t('products.pricing.noSale', 'No sale'),
    formData.allow_coupons ? t('products.pricing.couponsOn', 'Coupon codes on') : t('products.pricing.couponsOff', 'Coupon codes off'),
  ].join(' · ');

  // Handle tab change with validation
  const handleTabChange = useCallback((newTab: string) => {
    // Don't validate if user is just clicking on current tab
    if (newTab === activeTab) return;
    // Going back never needs a check.
    if (STEP_IDS.indexOf(newTab as StepId) < STEP_IDS.indexOf(activeTab as StepId)) {
      setActiveTab(newTab);
      setValidationErrors({});
      setFormError(null);
      return;
    }

    // Get current formData from ref
    const currentFormData = formDataRef.current;

    // Validate current tab before switching
    const errors: Record<string, string> = {};

    if (activeTab === 'basic') {
      // Basic Info validation
      if (!currentFormData.title.trim()) {
        errors.title = t('products.validation.title_required', 'Product title is required');
      }
    } else if (activeTab === 'content') {
      // Content validation
      if (currentFormData.type === 'program' && !currentFormData.program_id) {
        errors.program_id = t('products.validation.program_required', 'Please select a program');
      } else if (currentFormData.type === 'bundle' && (!currentFormData.contains_courses || currentFormData.contains_courses.length === 0)) {
        errors.contains_courses = t('products.validation.courses_required', 'Please select at least one course for the bundle');
      } else if (currentFormData.type === 'session_pack' && (!currentFormData.session_count || currentFormData.session_count <= 0)) {
        errors.session_count = t('products.validation.session_count_required', 'Please specify number of sessions');
      } else if (currentFormData.type === 'course' && !currentFormData.course_id) {
        errors.course_id = t('products.validation.course_required', 'Please select a course');
      }
    } else if (activeTab === 'pricing') {
      // Pricing validation
      if (!hasNoPrice(currentFormData.payment_model) && (!currentFormData.price || currentFormData.price <= 0)) {
        errors.price = t('products.validation.price_required', 'Price is required for paid products');
      }
      const saleError = checkSalePrice(currentFormData, t);
      if (saleError) errors.sale_price = saleError;

      // Payment plan validation
      if (currentFormData.payment_model === 'deposit_then_plan') {
        if (!currentFormData.payment_plan?.deposit_type || currentFormData.payment_plan.deposit_type === 'none') {
          errors.deposit_type = t('products.validation.deposit_type_required', 'Please select a deposit type');
        }
        if (currentFormData.payment_plan?.deposit_type === 'percentage' && (!currentFormData.payment_plan?.deposit_percentage || currentFormData.payment_plan.deposit_percentage <= 0)) {
          errors.deposit_percentage = t('products.validation.deposit_percentage_required', 'Please specify deposit percentage');
        }
        if (currentFormData.payment_plan?.deposit_type === 'fixed' && (!currentFormData.payment_plan?.deposit_amount || currentFormData.payment_plan.deposit_amount <= 0)) {
          errors.deposit_amount = t('products.validation.deposit_amount_required', 'Please specify deposit amount');
        }
        if (!currentFormData.payment_plan?.installments || currentFormData.payment_plan.installments <= 0) {
          errors.installments = t('products.validation.installments_required', 'Please specify number of installments');
        }
        // Note: payment_start_date moved to product level and is optional
      }

      if (configMode === 'template' && !(currentFormData.alternative_payment_plan_ids || []).length) {
        errors.payment_plans = t('products.validation.plan_required', 'Tick at least one payment plan.');
      }
      if (currentFormData.payment_model === 'per_session' && !(Number(currentFormData.payment_plan?.session_amount) > 0)) {
        errors.session_amount = t('products.validation.session_amount_required', 'Write the price of one session');
      }
      if (currentFormData.payment_model === 'subscription' && !currentFormData.payment_plan?.subscription_interval) {
        errors.subscription_interval = t('products.validation.subscription_interval_required', 'Please select billing interval');
      }
      // A future price on a new membership is checked before moving on, like any field.
      Object.assign(errors, futureCheck.current());
    } else if (activeTab === 'emails') {
      // The confirmation email is required: it is sent when the client finishes enrolling.
      if (!currentFormData.enrollment_confirmation_template_key) {
        errors.confirmation_template = t('products.validation.confirmation_required', 'Choose the confirmation email the client gets when they finish enrolling.');
      }
    } else if (activeTab === 'integrations') {
      // Integrations validation
      if (currentFormData.requires_signature && !currentFormData.signature_template_id) {
        errors.signature_template_id = t('products.validation.template_required', 'DocuSign template is required when signature is required');
      }
    }

    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      setFormError(t('products.validation.complete_required', 'Please complete all required fields before proceeding'));
      return; // Prevent tab change
    }

    // Validation passed - switch tabs and clear errors
    setActiveTab(newTab);
    setValidationErrors({});
    setFormError(null);
  }, [activeTab, t, configMode]);

  const [initialData, setInitialData] = useState<ProductFormData | null>(null);
  const [initialConfigMode, setInitialConfigMode] = useState<'custom' | 'template'>('custom');

  useEffect(() => {
    if (product) {
      const loaded: ProductFormData = {
        type: product.type,
        title: product.title,
        description: product.description,
        program_id: product.program_id,
        course_id: product.course_id,
        contains_courses: product.contains_courses,
        session_count: product.session_count,
        session_duration_minutes: product.session_duration_minutes ?? null,
        payment_model: product.payment_model,
        price: product.price,
        currency: product.currency || 'USD',
        payment_plan: product.payment_plan || {},
        payment_start_date: product.payment_start_date ? product.payment_start_date.split('T')[0] : undefined,
        sale_price: product.sale_price ?? null,
        sale_ends_at: product.sale_ends_at ?? null,
        sale_label: product.sale_label ?? null,
        allow_coupons: !!product.allow_coupons,
        default_payment_plan_id: product.default_payment_plan_id,
        // The plan list holds every plan the client can choose, the main one first.
        alternative_payment_plan_ids:
          product.default_payment_plan_id && !(product.alternative_payment_plan_ids || []).includes(product.default_payment_plan_id)
            ? [product.default_payment_plan_id, ...(product.alternative_payment_plan_ids || [])]
            : product.alternative_payment_plan_ids || [],
        allow_plan_selection: product.allow_plan_selection ?? true,
        requires_signature: product.requires_signature,
        signature_template_id: product.signature_template_id,
        completion_benefit: product.completion_benefit || '',
        completion_description: product.completion_description || '',
        access_duration: product.access_duration || '',
        access_description: product.access_description || '',
        crm_tag_slugs: product.crm_tag_slugs || [],
        enrollment_invitation_template_key: product.enrollment_invitation_template_key,
        enrollment_confirmation_template_key: product.enrollment_confirmation_template_key,
        enrollment_reminder_template_key: product.enrollment_reminder_template_key,
        is_active: product.is_active,
        metadata: product.metadata,
      };
      // "Don't send" is kept in metadata; the email lists show it as a choice.
      Object.assign(loaded, emailsForForm(loaded));
      setFormData(loaded);
      setInitialData(loaded);

      // Set useTemplates based on whether product has payment plan references
      // Check both default_payment_plan_id (legacy) and alternative_payment_plan_ids
      const hasTemplates: boolean = !!product.default_payment_plan_id || (!!product.alternative_payment_plan_ids && product.alternative_payment_plan_ids.length > 0);
      setUseTemplates(hasTemplates);

      // Set config mode based on whether product uses templates
      setConfigMode(hasTemplates ? 'template' : 'custom');
      setInitialConfigMode(hasTemplates ? 'template' : 'custom');

      // Fetch enrollment stats for warning display
      if (product.id) {
        fetch(`/api/admin/payments/products/${product.id}/enrollment-stats`)
          .then(res => res.json())
          .then(data => setEnrollmentStats(data))
          .catch(err => {
            console.error('Failed to fetch enrollment stats:', err);
            setEnrollmentStats(null);
          });
      }
    } else {
      // Reset enrollment stats when creating new product
      setEnrollmentStats(null);
      setInitialData(formDataRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product]);

  const dirty = !!initialData && (JSON.stringify(formData) !== JSON.stringify(initialData) || configMode !== initialConfigMode);
  const saveWords = saveBarText(t);
  // Leaving with unsaved changes asks first (inside the admin, and on closing the tab).
  const { dialog: leaveDialog } = useLeaveGuard(dirty, saveWords.leave);

  const discard = () => {
    if (!initialData) return;
    setFormData(initialData);
    setClubPick(null);
    setConfigMode(initialConfigMode);
    setUseTemplates(initialConfigMode === 'template');
    setValidationErrors({});
    setFormError(null);
  };

  // "Club" in the type cards: a course product sold as a monthly membership.
  // Null = not chosen in this visit, so a saved product shows as a club when
  // it is a course on a subscription.
  const [clubPick, setClubPick] = useState<boolean | null>(null);

  // Is this product a membership? Its own payment type, or a subscription plan template.
  const templatePlanIds = [formData.default_payment_plan_id, ...(formData.alternative_payment_plan_ids || [])].filter(Boolean) as string[];
  const isSubscription =
    (configMode === 'custom' && formData.payment_model === 'subscription') ||
    (configMode === 'template' && templatePlanIds.some((id) => subscriptionPlans.has(id)));
  // A default subscription plan with its own price is the price that changes; otherwise the product price.
  const ownPricePlanId =
    configMode === 'template' && formData.default_payment_plan_id && subscriptionPlans.get(formData.default_payment_plan_id)?.amount != null ? formData.default_payment_plan_id : null;
  const isClub = clubPick ?? (formData.type === 'course' && isSubscription);
  // Choosing "Club" sets the monthly membership: the subscription plan when
  // there is one ("Club membership"), otherwise a monthly subscription here.
  const selectClub = () => {
    setClubPick(true);
    const planId = [...subscriptionPlans.entries()].find(([, p]) => p.frequency === 'monthly')?.[0] ?? [...subscriptionPlans.keys()][0];
    if (planId) {
      setConfigMode('template');
      setUseTemplates(true);
      setFormData((f) => ({ ...f, type: 'course', payment_model: 'one_time', payment_plan: {}, default_payment_plan_id: planId, alternative_payment_plan_ids: [planId] }));
    } else {
      setConfigMode('custom');
      setUseTemplates(false);
      setFormData((f) => ({ ...f, type: 'course', default_payment_plan_id: undefined, alternative_payment_plan_ids: [], payment_model: 'subscription', payment_plan: { subscription_interval: 'monthly' } }));
    }
  };
  const membershipPrice = ownPricePlanId ? (subscriptionPlans.get(ownPricePlanId)?.amount as number) : Number(formData.price) || 0;

  // Pay per session: the price comes from the plan. Total = sessions × price per session.
  const mainPlanId = configMode === 'template' ? formData.default_payment_plan_id || templatePlanIds[0] : undefined;
  const customSessionPrice = configMode === 'custom' && formData.payment_model === 'per_session' && Number(formData.payment_plan?.session_amount) > 0 ? Number(formData.payment_plan?.session_amount) : null;
  const perSessionPrice = customSessionPrice ?? (mainPlanId ? sessionPlans.get(mainPlanId) ?? null : null);
  const sessionTotal =
    perSessionPrice != null && formData.type === 'session_pack' && Number(formData.session_count) > 0
      ? Math.round(perSessionPrice * Number(formData.session_count) * 100) / 100
      : null;
  useEffect(() => {
    if (sessionTotal != null && formData.price !== sessionTotal) {
      setFormData((prev) => ({ ...prev, price: sessionTotal }));
      setValidationErrors((prev) => (prev.price ? { ...prev, price: '' } : prev));
    }
  }, [sessionTotal, formData.price]);

  // Read through a ref so the step check always sees the latest values.
  const futureCheck = useRef<() => Record<string, string>>(() => ({}));
  futureCheck.current = () => (!product && isSubscription ? checkFuturePrice(futurePrice, membershipPrice, t) : {});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Reset errors
    setValidationErrors({});
    setFormError(null);

    const errors: Record<string, string> = {};

    // Validation - Basic Info
    if (!formData.title.trim()) {
      errors.title = t('products.validation.title_required', 'Product title is required');
    }

    // Validation - Content
    if (formData.type === 'program' && !formData.program_id) {
      errors.program_id = t('products.validation.program_required', 'Please select a program');
    }

    if (formData.type === 'bundle' && (!formData.contains_courses || formData.contains_courses.length === 0)) {
      errors.contains_courses = t('products.validation.courses_required', 'Please select at least one course for the bundle');
    }

    if (formData.type === 'session_pack' && (!formData.session_count || formData.session_count <= 0)) {
      errors.session_count = t('products.validation.session_count_required', 'Please specify number of sessions');
    }

    if (!['program', 'bundle', 'session_pack'].includes(formData.type) && !formData.course_id) {
      errors.course_id = t('products.validation.course_required', 'Please select a course');
    }

    // Validation - Pricing
    if (!hasNoPrice(formData.payment_model) && (!formData.price || formData.price <= 0)) {
      errors.price = t('products.validation.price_required', 'Price is required for paid products');
    }
    const saleError = checkSalePrice(formData, t);
    if (saleError) errors.sale_price = saleError;

    if (formData.payment_model === 'deposit_then_plan') {
      const plan = formData.payment_plan || {};

      if (!plan.deposit_type || plan.deposit_type === 'none') {
        errors.deposit_type = t('products.validation.deposit_type_required', 'Please select a deposit type');
      }

      if (plan.deposit_type === 'percentage' && (!plan.deposit_percentage || plan.deposit_percentage <= 0)) {
        errors.deposit_percentage = t('products.validation.deposit_percentage_required', 'Please specify deposit percentage');
      }

      if (plan.deposit_type === 'fixed' && (!plan.deposit_amount || plan.deposit_amount <= 0)) {
        errors.deposit_amount = t('products.validation.deposit_amount_required', 'Please specify deposit amount');
      }

      if (!plan.installments || plan.installments <= 0) {
        errors.installments = t('products.validation.installments_required', 'Please specify number of installments');
      }

      // Note: payment_start_date moved to product level and is optional
    }

    if (configMode === 'template' && !(formData.alternative_payment_plan_ids || []).length) {
      errors.payment_plans = t('products.validation.plan_required', 'Tick at least one payment plan.');
    }
    if (formData.payment_model === 'per_session' && !(Number(formData.payment_plan?.session_amount) > 0)) {
      errors.session_amount = t('products.validation.session_amount_required', 'Write the price of one session');
    }
    if (formData.payment_model === 'subscription' && !formData.payment_plan.subscription_interval) {
      errors.subscription_interval = t('products.validation.subscription_interval_required', 'Please select billing interval');
    }

    // Validation - Future price (new subscription products)
    if (!product && isSubscription) Object.assign(errors, checkFuturePrice(futurePrice, membershipPrice, t));

    // Validation - Emails: the confirmation email is required.
    if (!formData.enrollment_confirmation_template_key) {
      errors.confirmation_template = t('products.validation.confirmation_required', 'Choose the confirmation email the client gets when they finish enrolling.');
    }

    // Validation - Integrations
    if (formData.requires_signature && !formData.signature_template_id) {
      errors.signature_template_id = t('products.validation.template_required', 'DocuSign template is required when signature is required');
    }

    // If there are validation errors, open the first step with one and say so
    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      const firstStep = STEP_IDS.find((id) => Object.keys(errors).some((k) => ERROR_STEP[k] === id)) ?? 'basic';
      setActiveTab(firstStep);
      setFormError(t('products.validation.complete_required', 'Please complete all required fields before proceeding'));
      document.getElementById('product-wizard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    // Clean up data based on payment model. "Don't send" emails go to metadata
    // (the template columns only take real templates).
    const cleanedData = emailsForSave({ ...formData }) as ProductFormData;
    if (hasNoPrice(formData.payment_model)) {
      cleanedData.price = undefined;
    }
    // No sale price or coupons where nothing is charged here.
    if (hasNoPrice(formData.payment_model) || formData.payment_model === 'per_session') {
      cleanedData.sale_price = null;
      cleanedData.sale_ends_at = null;
      cleanedData.sale_label = null;
      cleanedData.allow_coupons = false;
    }
    // With plan templates, the product must say how it is paid: the first
    // chosen plan is the default when none is set, and a subscription default
    // makes the product a subscription (enrollment links and checkout read
    // payment_model, not the plan list).
    if (configMode === 'template') {
      const chosen = (formData.alternative_payment_plan_ids || []).filter(Boolean) as string[];
      const defaultId = formData.default_payment_plan_id && chosen.includes(formData.default_payment_plan_id) ? formData.default_payment_plan_id : chosen[0];
      if (defaultId) cleanedData.default_payment_plan_id = defaultId;
      const defaultSub = defaultId ? subscriptionPlans.get(defaultId) : undefined;
      if (defaultSub) {
        cleanedData.payment_model = 'subscription';
        cleanedData.payment_plan = { ...(formData.payment_plan || {}), subscription_interval: defaultSub.frequency as any };
      } else if (defaultId && sessionPlans.has(defaultId)) {
        // A per-session plan makes the product pay as you go.
        cleanedData.payment_model = 'per_session';
        cleanedData.payment_plan = { session_amount: sessionPlans.get(defaultId) };
      }
    }
    // Scheduled by the page right after the product is created.
    if (!product && isSubscription && futurePrice.enabled) {
      (cleanedData as any).__future_price = {
        payment_plan_id: ownPricePlanId,
        new_amount: Number(futurePrice.amount),
        effective_date: futurePrice.date,
        applies_to: futurePrice.appliesTo,
        notice_days: futurePrice.noticeDays,
      };
    }

    // Set submitting state
    setIsSubmitting(true);
    try {
      const ok = await onSave(cleanedData);
      if (ok) setInitialData(formData);
      if (ok) setInitialConfigMode(configMode);
      if (ok) setSaveCount((n) => n + 1);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Memoized callbacks for ContentSelector to prevent infinite loops
  const handleTypeChange = useCallback((type: ProductType) => {
    // Any card other than "Club" is not a club; "Club" sets it right after.
    setClubPick(false);
    setFormData(prev => ({ ...prev, type }));
    setValidationErrors(prev => {
      const newErrors = { ...prev };
      delete newErrors.program_id;
      delete newErrors.course_id;
      delete newErrors.contains_courses;
      delete newErrors.session_count;
      return newErrors;
    });
  }, []);

  const handleProgramChange = useCallback((id: string | undefined) => {
    setFormData(prev => ({ ...prev, program_id: id }));
    setValidationErrors(prev => ({ ...prev, program_id: '' }));
  }, []);

  const handleCourseChange = useCallback((id: string | undefined) => {
    setFormData(prev => ({ ...prev, course_id: id }));
    setValidationErrors(prev => ({ ...prev, course_id: '' }));
  }, []);

  const handleContainsCoursesChange = useCallback((ids: string[]) => {
    setFormData(prev => ({ ...prev, contains_courses: ids }));
    setValidationErrors(prev => ({ ...prev, contains_courses: '' }));
  }, []);

  const handleSessionCountChange = useCallback((count: number | undefined) => {
    setFormData(prev => ({ ...prev, session_count: count }));
    setValidationErrors(prev => ({ ...prev, session_count: '' }));
  }, []);

  const handleContentNameChange = useCallback((name: string) => {
    if (!productRef.current) {
      setFormData(prev => {
        // Only update if the title actually changed
        if (prev.title === name) return prev;
        return { ...prev, title: name };
      });
    }
  }, []);

  const index = STEP_IDS.indexOf(activeTab as StepId);
  const stepLabel = (id: StepId) =>
    ({
      basic: t('products.tabs.nameDescription', 'Name and description'),
      details: t('products.tabs.benefitAccess', 'Benefit and access'),
      content: t('products.tabs.content', 'Content'),
      pricing: t('products.tabs.pricing', 'Pricing'),
      emails: t('products.tabs.emails', 'Email Templates'),
      integrations: t('products.tabs.integrations', 'Integrations'),
    })[id];

  return (
    <form id="product-wizard" onSubmit={handleSubmit} className="scroll-mt-4 pb-28" noValidate dir={direction}>
      {/* Steps */}
      <header className="mb-4 rounded-md border border-border bg-card px-4 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium text-primary">
            {t('admin.notifications.wizard.stepOf', 'Step {n} of {total}')
              .replace('{n}', String(index + 1))
              .replace('{total}', String(STEP_IDS.length))}
          </span>
          <span className="text-xs text-muted-foreground">{t('admin.notifications.wizard.jumpHint', 'Click a step to jump to it')}</span>
        </div>
        <div className="mt-1.5 flex gap-[3px]" aria-hidden>
          {STEP_IDS.map((id, i) => (
            <i key={id} className={`h-1.5 flex-1 rounded ${i <= index ? 'bg-primary' : 'bg-primary/15'}`} />
          ))}
        </div>
        <ol className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
          {STEP_IDS.map((id, i) => (
            <li key={id} className="shrink-0">
              <button
                type="button"
                onClick={() => handleTabChange(id)}
                aria-current={id === activeTab ? 'step' : undefined}
                className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors ${
                  id === activeTab
                    ? 'border-primary bg-primary text-primary-foreground'
                    : i < index
                      ? 'border-primary/30 bg-primary/10 text-primary hover:border-primary/60'
                      : 'border-border text-muted-foreground hover:border-primary/40'
                }`}
              >
                <span className="opacity-70">{i + 1}</span>
                {stepLabel(id)}
              </button>
            </li>
          ))}
        </ol>
      </header>

      <div className="space-y-6 rounded-xl border border-border bg-card p-5">
      {/* General Error Alert */}
      {formError && (
        <Alert variant="destructive" className={isRtl ? 'text-right' : 'text-left'}>
          <XCircle className="h-4 w-4" />
          <AlertTitle suppressHydrationWarning>{t('common.error', 'Error')}</AlertTitle>
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">

        {/* Basic Info Tab */}
        <TabsContent value="basic" className="space-y-4 mt-4">
          <div>
            <Label htmlFor="title" suppressHydrationWarning>{t('products.title', 'Product Title')} *</Label>
            <Input
              id="title"
              value={formData.title}
              onChange={(e) => {
                setFormData({ ...formData, title: e.target.value });
                if (validationErrors.title) {
                  setValidationErrors({ ...validationErrors, title: '' });
                }
              }}
              placeholder={t('products.title_placeholder', 'e.g., Advanced Leadership Program')}
              className={`${isRtl ? 'text-right' : 'text-left'} ${validationErrors.title ? 'border-destructive' : ''}`}
            />
            {validationErrors.title && (
              <p className={`text-sm text-destructive mt-1 ${isRtl ? 'text-right' : 'text-left'}`}>
                {validationErrors.title}
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="description" suppressHydrationWarning>{t('products.description', 'Description')}</Label>
            <RichTextEditor
              value={formData.description || ''}
              onChange={(value) => setFormData({ ...formData, description: value })}
              placeholder={t('products.description_placeholder', 'Describe what this product includes...')}
              dir={direction}
            />
          </div>

          {/* The product's own picture: the client portal's cards show this one. */}
          <ProductImageField
            value={formData.metadata?.image_url || null}
            onChange={(url) => setFormData((prev) => ({ ...prev, metadata: { ...(prev.metadata || {}), image_url: url } }))}
            productId={product?.id}
            t={t}
          />
        </TabsContent>

        {/* Benefit, access and on/off */}
        <TabsContent value="details" className="space-y-4 mt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="completion_benefit" suppressHydrationWarning>
                {t('products.completion_benefit', 'Completion Benefit')}
              </Label>
              <Input
                id="completion_benefit"
                value={formData.completion_benefit || ''}
                onChange={(e) => setFormData({ ...formData, completion_benefit: e.target.value })}
                placeholder={t('products.completion_benefit_placeholder', 'e.g., Certificate, Digital Badge')}
                className={isRtl ? 'text-right' : 'text-left'}
              />
              <p className="text-xs text-muted-foreground mt-1" suppressHydrationWarning>
                {t('products.completion_benefit_desc', 'What users receive upon completing the product')}
              </p>
            </div>

            <div>
              <Label htmlFor="completion_description" suppressHydrationWarning>
                {t('products.completion_description', 'Completion Description')}
              </Label>
              <Input
                id="completion_description"
                value={formData.completion_description || ''}
                onChange={(e) => setFormData({ ...formData, completion_description: e.target.value })}
                placeholder={t('products.completion_description_placeholder', 'e.g., Upon completion, After all modules')}
                className={isRtl ? 'text-right' : 'text-left'}
              />
              <p className="text-xs text-muted-foreground mt-1" suppressHydrationWarning>
                {t('products.completion_description_desc', 'When/how users receive the benefit')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="access_duration" suppressHydrationWarning>
                {t('products.access_duration', 'Access Duration')}
              </Label>
              <Input
                id="access_duration"
                value={formData.access_duration || ''}
                onChange={(e) => setFormData({ ...formData, access_duration: e.target.value })}
                placeholder={t('products.access_duration_placeholder', 'e.g., Lifetime access, 1 year')}
                className={isRtl ? 'text-right' : 'text-left'}
              />
              <p className="text-xs text-muted-foreground mt-1" suppressHydrationWarning>
                {t('products.access_duration_desc', 'How long users have access to the content')}
              </p>
            </div>

            <div>
              <Label htmlFor="access_description" suppressHydrationWarning>
                {t('products.access_description', 'Access Description')}
              </Label>
              <Input
                id="access_description"
                value={formData.access_description || ''}
                onChange={(e) => setFormData({ ...formData, access_description: e.target.value })}
                placeholder={t('products.access_description_placeholder', 'e.g., Learn at your own pace, Full access')}
                className={isRtl ? 'text-right' : 'text-left'}
              />
              <p className="text-xs text-muted-foreground mt-1" suppressHydrationWarning>
                {t('products.access_description_desc', 'Description of access terms')}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="is_active" suppressHydrationWarning>{t('products.active', 'Active')}</Label>
              <p className="text-xs text-muted-foreground" suppressHydrationWarning>
                {t('products.active_desc', 'Only active products can accept new enrollments')}
              </p>
            </div>
            <Switch
              id="is_active"
              checked={formData.is_active}
              onCheckedChange={(checked) => setFormData({ ...formData, is_active: checked })}
            />
          </div>
        </TabsContent>

        {/* Content Tab */}
        <TabsContent value="content" className="space-y-4 mt-4">
          <ContentSelector
            productType={formData.type}
            onTypeChange={handleTypeChange}
            programId={formData.program_id}
            onProgramChange={handleProgramChange}
            courseId={formData.course_id}
            onCourseChange={handleCourseChange}
            containsCourses={formData.contains_courses}
            onContainsCoursesChange={handleContainsCoursesChange}
            sessionCount={formData.session_count}
            onSessionCountChange={handleSessionCountChange}
            onContentNameChange={handleContentNameChange}
            isClub={isClub}
            onClubSelect={selectClub}
            validationErrors={validationErrors}
            t={t}
          />
          {/* Session packs: parent or child coaching, and the session length. */}
          {formData.type === 'session_pack' && (
            <CoachingServiceFields
              kind={formData.metadata?.coaching_kind === 'parent' || formData.metadata?.coaching_kind === 'child' ? formData.metadata.coaching_kind : null}
              onKindChange={(kind) => setFormData((prev) => ({ ...prev, metadata: { ...(prev.metadata || {}), coaching_kind: kind } }))}
              minutes={formData.session_duration_minutes ?? null}
              onMinutesChange={(m) => setFormData((prev) => ({ ...prev, session_duration_minutes: m }))}
              t={t}
            />
          )}
        </TabsContent>

        {/* Pricing Tab */}
        <TabsContent value="pricing" className="mt-4">
          {/* Approved mockup "שלב מחיר: הפריסה החדשה": one question, the price, the
              terms of the chosen type, extras folded, and a summary column. */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
            <div className="min-w-0 space-y-4">
              {/* 1 · How the client pays: the payment types and "several options" in one list */}
              <section className={pricingCard}>
                <h3 className={pricingTitle} suppressHydrationWarning>
                  1 · {t('products.pricing.howClientPays', 'How does the client pay?')}
                </h3>
                <div className="grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label={t('products.pricing.howClientPays', 'How does the client pay?')}>
                  {CUSTOM_MODELS.map(({ model, name, text }) => {
                    const on = configMode === 'custom' && formData.payment_model === model;
                    return (
                      <button key={model} type="button" role="radio" aria-checked={on} onClick={() => pickModel(model)} className={choiceTile(on)}>
                        <span className={`block text-[15px] font-bold ${on ? 'text-primary' : ''}`} suppressHydrationWarning>{t(name[0], name[1])}</span>
                        <span className="block text-[12.5px] leading-snug text-muted-foreground" suppressHydrationWarning>{t(text[0], text[1])}</span>
                        {on && (
                          <span className="absolute end-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground" aria-hidden>
                            <Check className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={configMode === 'template'}
                    onClick={pickTemplates}
                    className={`${choiceTile(configMode === 'template')} min-[480px]:col-span-2 ${configMode === 'template' ? '' : 'border-dashed'}`}
                  >
                    <span className={`block text-[15px] font-bold ${configMode === 'template' ? 'text-primary' : ''}`} suppressHydrationWarning>
                      {t('products.pricing.severalOptions', 'Several options for the client to choose')}
                    </span>
                    <span className="block text-[12.5px] leading-snug text-muted-foreground" suppressHydrationWarning>
                      {t('products.pricing.severalOptionsText', 'From your existing payment plans (e.g. monthly or yearly)')}
                    </span>
                    {configMode === 'template' && (
                      <span className="absolute end-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full bg-primary text-primary-foreground" aria-hidden>
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </button>
                </div>
              </section>

              {/* 2 · Price (not for free products) */}
              {formData.payment_model !== 'free' || configMode === 'template' ? (
                <section className={pricingCard}>
                  <h3 className={pricingTitle} suppressHydrationWarning>
                    2 · {t('products.price', 'Price')}
                  </h3>
                  {configMode === 'custom' && formData.payment_model === 'external' ? (
                    <p className="m-0 flex items-start gap-2 text-[13.5px] text-muted-foreground">
                      <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span suppressHydrationWarning>
                        {t('products.pricing.externalNote', 'Paid outside the portal: no price is needed. Clients are enrolled from the admin only, and are never asked to pay here.')}
                      </span>
                    </p>
                  ) : (
                    <div className="max-w-xs">
                      <Label htmlFor="price" suppressHydrationWarning>
                        {formData.payment_model === 'per_session' && configMode === 'custom'
                          ? t('products.pricing.totalPrice', 'Total price')
                          : t('products.pricing.fullPrice', 'Full price')}{' '}
                        *
                      </Label>
                      <div className={`mt-1.5 flex items-stretch overflow-hidden rounded-lg border ${validationErrors.price ? 'border-destructive' : 'border-input'}`}>
                        <Input
                          id="price"
                          type="number"
                          min="0"
                          step="0.01"
                          value={formData.price || ''}
                          readOnly={sessionTotal != null}
                          aria-readonly={sessionTotal != null}
                          aria-invalid={!!validationErrors.price}
                          aria-describedby="price_help"
                          onChange={(e) => {
                            if (sessionTotal != null) return;
                            setFormData({ ...formData, price: parseFloat(e.target.value) || 0 });
                            if (validationErrors.price) setValidationErrors({ ...validationErrors, price: '' });
                          }}
                          className={`h-11 rounded-none border-0 text-[17px] font-bold focus-visible:ring-0 ${isRtl ? 'text-right' : 'text-left'} ${sessionTotal != null ? 'bg-muted/50' : ''}`}
                        />
                        <span dir="ltr" className="flex items-center bg-muted/60 px-3 text-sm font-bold text-muted-foreground" title={t('products.currencyFromSettings', 'Set for the whole business in Organization settings')}>
                          {businessCurrency}
                        </span>
                      </div>
                      <div id="price_help">
                        {validationErrors.price ? (
                          <p className="mt-1 text-sm text-destructive">{validationErrors.price}</p>
                        ) : perSessionPrice != null ? (
                          <p className="mt-1 text-xs text-muted-foreground" suppressHydrationWarning>
                            {sessionTotal != null
                              ? t('products.pricing.perSessionTotal', '{count} sessions × {price} per session, from the payment plan')
                                  .replace('{count}', String(formData.session_count))
                                  .replace('{price}', `${perSessionPrice.toLocaleString()} ${businessCurrency}`)
                              : t('products.pricing.perSessionNeedsCount', 'Set the number of sessions in Content, and the total is worked out from the payment plan.')}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-muted-foreground" suppressHydrationWarning>
                            {t('products.currencyFromSettings', 'Set for the whole business in Organization settings')}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              ) : null}

              {/* 3 · The terms of the chosen type */}
              {configMode === 'custom' && formData.payment_model === 'per_session' && (
                <section className={pricingCard}>
                  <h3 className={pricingTitle} suppressHydrationWarning>
                    3 · {t('products.pricing.termsTitle', 'Payment terms')}
                  </h3>
                  <div className="max-w-xs">
                    <Label htmlFor="session_amount" suppressHydrationWarning>{t('admin.payments.plans.form.pricePerSession', 'Price per session')} *</Label>
                    <Input
                      id="session_amount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={formData.payment_plan?.session_amount ?? ''}
                      onChange={(e) => {
                        const v = e.target.value === '' ? undefined : Number(e.target.value);
                        setFormData({ ...formData, payment_plan: { ...(formData.payment_plan || {}), session_amount: v } });
                        if (validationErrors.session_amount) setValidationErrors({ ...validationErrors, session_amount: '' });
                      }}
                      placeholder="175"
                      aria-invalid={!!validationErrors.session_amount}
                      className={`mt-1.5 ${isRtl ? 'text-right' : 'text-left'} ${validationErrors.session_amount ? 'border-destructive' : ''}`}
                    />
                    {validationErrors.session_amount ? (
                      <p className="mt-1 text-sm text-destructive">{validationErrors.session_amount}</p>
                    ) : (
                      <p className="mt-1 text-xs text-muted-foreground" suppressHydrationWarning>
                        {t('products.pricing.perSessionHelp', 'Nothing is charged at enrollment: the card is saved, and each session is charged after it is held.')}
                      </p>
                    )}
                  </div>
                </section>
              )}

              {configMode === 'custom' && (formData.payment_model === 'deposit_then_plan' || formData.payment_model === 'subscription') && (
                <section className={pricingCard}>
                  <h3 className={pricingTitle} suppressHydrationWarning>
                    3 · {formData.payment_model === 'subscription' ? t('products.pricing.membershipTitle', 'The membership') : t('products.pricing.spreadTitle', 'Spreading the payments')}
                  </h3>
                  <PaymentPlanConfigComponent
                    value={formData.payment_plan}
                    onChange={(config) => setFormData({ ...formData, payment_plan: config })}
                    paymentModel={formData.payment_model}
                    productPrice={formData.price || 0}
                    currency={businessCurrency}
                    startDate={formData.payment_start_date}
                    errors={validationErrors}
                    hidePreview
                    t={t}
                  />
                  {renderFirstDate(
                    'payment_start_date',
                    formData.payment_model === 'deposit_then_plan'
                      ? t('products.customPlan.firstDateHelp', 'With a date, the first payment of every new enrollment is on it, and the preview dates follow it. Without one, the first payment is on the day the client enrolls.')
                      : t('products.customPlan.firstDateHelpSub', 'With a date, the first charge of every new enrollment is on it. Without one, it is on the day the client enrolls.'),
                  )}
                </section>
              )}

              {configMode === 'template' && (
                <section className={pricingCard}>
                  <h3 className={pricingTitle} suppressHydrationWarning>
                    3 · {t('products.pricing.optionsTitle', 'The options the client will see')}
                  </h3>
                  <PaymentPlanSelector
                    defaultPlanId={formData.default_payment_plan_id}
                    onDefaultPlanIdChange={(planId) => setFormData((f) => ({ ...f, default_payment_plan_id: planId }))}
                    alternativePlanIds={formData.alternative_payment_plan_ids}
                    onAlternativePlanIdsChange={(planIds) => {
                      setFormData((f) => ({ ...f, alternative_payment_plan_ids: planIds }));
                      if (planIds.length && validationErrors.payment_plans) setValidationErrors((x) => ({ ...x, payment_plans: '' }));
                    }}
                    productPrice={formData.price}
                    currency={businessCurrency}
                    error={validationErrors.payment_plans}
                    t={t}
                  />
                  {renderFirstDate(
                    'template_payment_start_date',
                    t(
                      'products.planCards.firstDateHelp',
                      'With a date, the first payment of every new enrollment is on it. Without one, the first payment is on the day the client enrolls. Not used by per-session plans.',
                    ),
                  )}
                </section>
              )}

              {/* More options, folded: discounts and a scheduled membership price */}
              {(canDiscount || isSubscription) && (
                <section className="overflow-hidden rounded-2xl border border-border bg-card">
                  <h3 className="m-0 border-b border-border px-4 py-3 text-[15px] font-bold text-muted-foreground [font-family:inherit] sm:px-5" suppressHydrationWarning>
                    {t('products.pricing.moreOptions', 'More options')}
                  </h3>
                  {canDiscount && (
                    <div className="border-b border-border px-4 py-3.5 last:border-b-0 sm:px-5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="m-0 font-bold" suppressHydrationWarning>{t('products.discounts.title', 'Discounts')}</p>
                          <p className="m-0 text-[13.5px] text-muted-foreground">{discountSummary}</p>
                        </div>
                        <button type="button" onClick={() => setOpenDiscounts((v) => !v)} aria-expanded={discountsOpen} className={foldButton}>
                          {discountsOpen ? t('products.pricing.close', 'Close') : t('products.pricing.change', 'Change')}
                        </button>
                      </div>
                      {discountsOpen && (
                        <div className="mt-3.5">
                          <ProductDiscountFields
                            value={formData}
                            currency={businessCurrency}
                            error={validationErrors.sale_price}
                            hideTitle
                            onChange={(patch) => {
                              setFormData((prev) => ({ ...prev, ...patch }));
                              if (validationErrors.sale_price && 'sale_price' in patch) setValidationErrors((prev) => ({ ...prev, sale_price: '' }));
                            }}
                            t={t}
                          />
                        </div>
                      )}
                    </div>
                  )}
                  {isSubscription && (
                    <div className="px-4 py-3.5 sm:px-5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="m-0 font-bold" suppressHydrationWarning>{t('products.pricing.priceChange', 'Scheduled price change')}</p>
                          <p className="m-0 text-[13.5px] text-muted-foreground" suppressHydrationWarning>
                            {t('products.pricing.priceChangeText', 'Memberships only: a new price from a date you choose')}
                          </p>
                        </div>
                        <button type="button" onClick={() => setOpenPriceChange((v) => !v)} aria-expanded={priceChangeOpen} className={foldButton}>
                          {priceChangeOpen ? t('products.pricing.close', 'Close') : t('products.pricing.change', 'Change')}
                        </button>
                      </div>
                      {priceChangeOpen && (
                        <div className="mt-3.5">
                          {product ? (
                            <SubscriptionPriceSection productId={product.id} refreshKey={`${saveCount}|${ownPricePlanId ? membershipPrice : ''}`} />
                          ) : (
                            <FuturePriceFields
                              draft={futurePrice}
                              onChange={setFuturePrice}
                              currentPrice={membershipPrice}
                              currency={businessCurrency}
                              errors={validationErrors}
                              clearError={(k) => validationErrors[k] && setValidationErrors((x) => ({ ...x, [k]: '' }))}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* What the client pays (beside on a wide screen, below on a phone) */}
            <aside className="lg:sticky lg:top-24">
              <PricingSummary
                mode={configMode}
                model={formData.payment_model}
                price={Number(formData.price) || 0}
                plan={formData.payment_plan || {}}
                startDate={formData.payment_start_date}
                sessionPrice={perSessionPrice}
                sessionCount={Number(formData.session_count) || 0}
                templateCount={templatePlanIds.length ? new Set(templatePlanIds).size : 0}
                sale={canDiscount ? { price: formData.sale_price, endsAt: formData.sale_ends_at, label: formData.sale_label } : undefined}
                allowCoupons={canDiscount && !!formData.allow_coupons}
                stats={product && enrollmentStats ? { active: enrollmentStats.active_enrollments, pending: enrollmentStats.pending_invitations } : null}
                currency={businessCurrency}
                language={isRtl ? 'he' : 'en'}
                t={t}
              />
            </aside>
          </div>
        </TabsContent>

        {/* Email Templates Tab */}
        <TabsContent value="emails" className="space-y-4 mt-4">
          <EmailTemplateSelector
            invitationTemplateKey={formData.enrollment_invitation_template_key}
            confirmationTemplateKey={formData.enrollment_confirmation_template_key}
            onInvitationTemplateChange={(key) => setFormData({ ...formData, enrollment_invitation_template_key: key })}
            onConfirmationTemplateChange={(key) => {
              setFormData({ ...formData, enrollment_confirmation_template_key: key });
              if (key && validationErrors.confirmation_template) setValidationErrors((x) => ({ ...x, confirmation_template: '' }));
            }}
            confirmationError={validationErrors.confirmation_template || null}
            t={t}
            direction={direction}
          />
        </TabsContent>

        {/* Integrations Tab */}
        <TabsContent value="integrations" className="space-y-4 mt-4">
          <DocuSignConfig
            requiresSignature={formData.requires_signature}
            onRequiresSignatureChange={(required) => setFormData({ ...formData, requires_signature: required })}
            signatureTemplateId={formData.signature_template_id}
            onSignatureTemplateIdChange={(id) => setFormData({ ...formData, signature_template_id: id })}
            crmTagSlugs={formData.crm_tag_slugs}
            onCrmTagSlugsChange={(slugs) => setFormData({ ...formData, crm_tag_slugs: slugs })}
            direction={direction}
            t={t}
          />
        </TabsContent>
      </Tabs>

        {/* Back / Continue */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
          {index > 0 ? (
            <button type="button" onClick={() => handleTabChange(STEP_IDS[index - 1])} className="min-h-10 px-2 text-sm font-medium text-primary hover:underline">
              {t('admin.notifications.wizard.back', 'Back')}
            </button>
          ) : (
            <span />
          )}
          {index < STEP_IDS.length - 1 && (
            <button
              type="button"
              onClick={() => handleTabChange(STEP_IDS[index + 1])}
              className="min-h-10 rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              {t('admin.notifications.wizard.continueTo', 'Continue to {step}').replace('{step}', stepLabel(STEP_IDS[index + 1]))}
            </button>
          )}
        </div>
      </div>

      {/* The one save bar: always here */}
      <SaveBar
        isNew={!product}
        dirty={dirty}
        saving={isSubmitting}
        onSave={() => (document.getElementById('product-wizard') as HTMLFormElement | null)?.requestSubmit()}
        onDiscard={discard}
        cancelHref="/admin/payments/products"
        saveLabel={product ? t('common.save', 'Save Changes') : t('common.create', 'Create Product')}
        text={saveWords.bar}
      />
      {leaveDialog}
    </form>
  );
}
