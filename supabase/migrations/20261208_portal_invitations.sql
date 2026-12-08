-- Portal invitations: an email to an existing client with a "choose a password and
-- sign in" link, sent from Settings > Users (one person or many).
--   token_hash = sha256 of the link's token (the token itself is only in the email)
--   expires_at = when the link stops working (14 days after sending)
--   used_at    = the first time the link was opened
-- It changes nothing about enrollments or payments. Read and written only by the
-- server (service role), so no policies are needed. Safe to run more than once.

create table if not exists public.portal_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  sent_at timestamptz not null default now(),
  sent_by uuid references public.users(id) on delete set null,
  email_ok boolean,
  used_at timestamptz
);

create index if not exists portal_invitations_user_idx
  on public.portal_invitations (tenant_id, user_id, sent_at desc);

alter table public.portal_invitations enable row level security;

comment on table public.portal_invitations is
  'Portal sign-in invitations sent from Settings > Users. Server-only (service role).';

notify pgrst, 'reload schema';
