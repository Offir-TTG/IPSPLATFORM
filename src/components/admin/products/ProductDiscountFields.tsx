'use client';

/**
 * Pricing step: the product's sale price (until a date) and whether clients
 * may type coupon codes. Approved mockup "הנחות: שלוש דרכים", column 2.
 * Stored on the product: sale_price, sale_ends_at, sale_label, allow_coupons.
 */
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export interface DiscountFieldsValue {
  price?: number;
  sale_price?: number | null;
  sale_ends_at?: string | null;
  sale_label?: string | null;
  allow_coupons?: boolean;
}

export function ProductDiscountFields({
  value,
  onChange,
  error,
  currency,
  hideTitle = false,
  t,
}: {
  value: DiscountFieldsValue;
  onChange: (patch: Partial<DiscountFieldsValue>) => void;
  error?: string;
  currency: string;
  /** Inside a section that already names it. */
  hideTitle?: boolean;
  t: (key: string, fallback: string) => string;
}) {
  const saleOn = value.sale_price !== null && value.sale_price !== undefined;
  const ended = !!value.sale_ends_at && value.sale_ends_at.slice(0, 10) < new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-2.5">
      {!hideTitle && <Label suppressHydrationWarning>{t('products.discounts.title', 'Discounts')}</Label>}

      <div className={`rounded-xl border p-3.5 ${saleOn ? 'border-primary bg-primary/[0.04]' : 'border-border'}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="m-0 font-semibold" suppressHydrationWarning>{t('products.discounts.sale', 'Sale price')}</p>
            <p className="m-0 text-[13px] text-muted-foreground" suppressHydrationWarning>
              {t('products.discounts.saleText', 'For everyone who enrolls until the date. After it, the price goes back by itself.')}
            </p>
          </div>
          <Switch
            checked={saleOn}
            onCheckedChange={(on) => onChange(on ? { sale_price: 0 } : { sale_price: null, sale_ends_at: null, sale_label: null })}
            aria-label={t('products.discounts.sale', 'Sale price')}
          />
        </div>

        {saleOn && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="sale_price" suppressHydrationWarning>
                {t('products.discounts.salePrice', 'Sale price')} ({currency}) *
              </Label>
              <Input
                id="sale_price"
                type="number"
                min="0"
                step="0.01"
                value={value.sale_price || ''}
                onChange={(e) => onChange({ sale_price: parseFloat(e.target.value) || 0 })}
                aria-invalid={!!error}
                aria-describedby={error ? 'sale_price_error' : undefined}
                className={error ? 'border-destructive' : ''}
              />
              {error && (
                <p id="sale_price_error" className="mt-1 text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="sale_ends_at" suppressHydrationWarning>{t('products.discounts.saleEnds', 'Until (last day)')}</Label>
              <Input
                id="sale_ends_at"
                type="date"
                value={value.sale_ends_at ? value.sale_ends_at.slice(0, 10) : ''}
                onChange={(e) => onChange({ sale_ends_at: e.target.value || null })}
              />
              <p className="mt-1 text-xs text-muted-foreground" suppressHydrationWarning>
                {ended
                  ? t('products.discounts.saleEnded', 'This date has passed, so the sale is off.')
                  : t('products.discounts.saleNoEnd', 'Empty: the sale runs until you turn it off.')}
              </p>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="sale_label" suppressHydrationWarning>{t('products.discounts.saleLabel', 'Name of the sale (the client sees it)')}</Label>
              <Input
                id="sale_label"
                value={value.sale_label || ''}
                maxLength={60}
                placeholder={t('products.discounts.saleLabelHint', 'e.g. Early bird')}
                onChange={(e) => onChange({ sale_label: e.target.value })}
              />
            </div>
          </div>
        )}
      </div>

      <div className="flex items-start justify-between gap-3 rounded-xl border border-border p-3.5">
        <div>
          <p className="m-0 font-semibold" suppressHydrationWarning>{t('products.discounts.coupons', 'Allow coupon codes')}</p>
          <p className="m-0 text-[13px] text-muted-foreground" suppressHydrationWarning>
            {t('products.discounts.couponsText', 'Clients see "Have a coupon code?" when paying. The codes are in Payments › Coupons.')}
          </p>
        </div>
        <Switch
          checked={!!value.allow_coupons}
          onCheckedChange={(on) => onChange({ allow_coupons: on })}
          aria-label={t('products.discounts.coupons', 'Allow coupon codes')}
        />
      </div>
    </div>
  );
}
