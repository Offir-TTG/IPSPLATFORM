-- =====================================================================
-- Supabase security warnings (Database linter, 2026-12-24).
--
-- Checked first with the public (anon) key: every table below could be
-- read by anyone, including 394 people in external_persons, and with
-- protection off anyone could also insert, change or delete rows
-- (products and prices too). 20260518_outbox_rls_off.sql assumed these
-- tables were unreachable without policies; with RLS *off* they are open.
--
-- The server's service-role key ignores RLS, so tables only the server
-- uses get RLS on with no policies: the app keeps working, the public key
-- is shut out. Idempotent: safe to run more than once.
-- =====================================================================

-- 1) Views: run with the permissions of whoever asks, not their creator.
--    audit_grade_changes / audit_high_risk_events are read only by the
--    service-role audit service; student_course_grades is unused;
--    audit_student_record_access is behind /api/audit/student-access,
--    which no screen calls.
do $$
declare v text;
begin
  foreach v in array array['audit_student_record_access', 'audit_grade_changes', 'audit_high_risk_events', 'student_course_grades'] loop
    if to_regclass('public.' || v) is not null then
      execute format('alter view public.%I set (security_invoker = true)', v);
      execute format('revoke all on public.%I from anon', v);
    end if;
  end loop;
end $$;

-- 2) Server-only tables: RLS on, no policies, no direct access for the
--    public key or signed-in users. Writers all use createAdminClient():
--    outbox (signup, Stripe webhook, enrollment complete, invitation
--    accept, drain-outbox cron), inbound + external_persons (the inbound
--    route). zoom_meetings, recordings, tenant_onboarding_steps,
--    tenant_notes and contact_submissions aren't used by the app.
do $$
declare t text;
begin
  foreach t in array array[
    'outbox_events', 'inbound_events', 'external_persons',
    'zoom_meetings', 'recordings', 'tenant_onboarding_steps', 'tenant_notes', 'contact_submissions'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on table public.%I from anon, authenticated', t);
    end if;
  end loop;
end $$;

-- 3) products: the catalogue stays readable (the public programs list and
--    signed-in screens read it), but only the tenant's active admins can
--    change it. Its old policies were lost when the table was rebuilt
--    (20251124_restructure_products_pure_content.sql).

-- Admin of this tenant? SECURITY DEFINER so the check never depends on
-- what the caller may see in tenant_users / users.
create or replace function public.can_manage_products(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    exists (
      select 1 from public.tenant_users tu
      where tu.user_id = auth.uid()
        and tu.tenant_id = p_tenant_id
        and tu.status = 'active'
        and tu.role in ('owner', 'admin', 'super_admin')
    )
    or exists (
      select 1 from public.users u
      where u.id = auth.uid()
        and (u.role = 'super_admin' or (u.role = 'admin' and u.tenant_id = p_tenant_id))
    )
  );
$$;
revoke all on function public.can_manage_products(uuid) from public, anon;
grant execute on function public.can_manage_products(uuid) to authenticated, service_role;

alter table public.products enable row level security;

drop policy if exists products_tenant_isolation on public.products;
drop policy if exists products_admin_all on public.products;
drop policy if exists "products read" on public.products;
drop policy if exists "products admin insert" on public.products;
drop policy if exists "products admin update" on public.products;
drop policy if exists "products admin delete" on public.products;

create policy "products read" on public.products
  for select to anon, authenticated
  using (true);

create policy "products admin insert" on public.products
  for insert to authenticated
  with check (public.can_manage_products(tenant_id));

create policy "products admin update" on public.products
  for update to authenticated
  using (public.can_manage_products(tenant_id))
  with check (public.can_manage_products(tenant_id));

create policy "products admin delete" on public.products
  for delete to authenticated
  using (public.can_manage_products(tenant_id));

revoke insert, update, delete, truncate on public.products from anon;

-- Supabase caches table permissions; tell it to reload.
notify pgrst, 'reload schema';
