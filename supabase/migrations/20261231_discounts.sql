-- Discounts, three ways:
--   1. A discount the team gives one enrollment (New enrollment wizard).
--   2. A sale price on a product, until a date (products.sale_*).
--   3. Coupon codes the client types in the enrollment's payment step (coupons).
-- Every enrollment keeps the one discount it got in enrollments.discount, and
-- its charges are worked out from it. Nothing changes for enrollments without
-- one. Read and written only by the server (service role), so coupons need no
-- policies. Safe to run more than once.

-- 1. The discount an enrollment got (null = none):
--    { source: 'admin'|'sale'|'coupon', type: 'percent'|'amount', value,
--      original_amount, charges (null = every charge, N = the first N of a
--      membership), label, reason, coupon_id, code }
alter table public.enrollments add column if not exists discount jsonb;

-- 2. A product's sale price, and whether clients may use coupon codes.
alter table public.products add column if not exists sale_price numeric(10,2);
alter table public.products add column if not exists sale_ends_at date;
alter table public.products add column if not exists sale_label text;
alter table public.products add column if not exists allow_coupons boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_sale_price_positive') then
    alter table public.products add constraint products_sale_price_positive
      check (sale_price is null or sale_price > 0);
  end if;
end $$;

-- 3. Coupon codes.
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  code text not null,
  discount_type text not null check (discount_type in ('percent', 'amount')),
  discount_value numeric(10,2) not null check (discount_value > 0),
  -- Last day the code works (null = no end).
  expires_at date,
  -- How many enrollments may use it (null = no limit).
  max_uses integer check (max_uses is null or max_uses > 0),
  -- The products it works on (null = every product that allows coupons).
  product_ids uuid[],
  -- Memberships: the first N charges (null = every charge).
  subscription_charges integer check (subscription_charges is null or subscription_charges > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.users(id) on delete set null,
  constraint coupons_percent_max check (discount_type <> 'percent' or discount_value <= 100)
);

-- One code per school, whatever the letter case.
create unique index if not exists coupons_tenant_code_idx on public.coupons (tenant_id, upper(code));

alter table public.coupons enable row level security;

comment on table public.coupons is
  'Coupon codes clients type in the enrollment payment step. Server-only (service role).';

notify pgrst, 'reload schema';
