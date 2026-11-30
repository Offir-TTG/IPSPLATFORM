import type { SupabaseClient } from '@supabase/supabase-js';
import { isClientRole } from '@/lib/auth/roles';

/**
 * A client account that exists but was never used: the team or an import
 * created it, and the person has never logged in (so never chose a
 * password). Someone enrolling with that email goes through the wizard like
 * a new client and sets the password at the end; the enrollment lands on
 * this account (and its CRM contact).
 *
 * Only client accounts: a staff account (admin, expert) that was never used
 * still asks to log in, so nobody takes it over by typing its email.
 * Pass the admin (service role) client.
 */
export async function isClaimableAccount(db: SupabaseClient, user: { id: string; role?: string | null }): Promise<boolean> {
  if (!isClientRole(user.role)) return false;
  const { data, error } = await db.auth.admin.getUserById(user.id);
  if (error || !data?.user) return false;
  return !data.user.last_sign_in_at;
}
