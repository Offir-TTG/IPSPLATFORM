/**
 * The Stripe card's two tabs: Production (`live_…` fields, real money) and
 * Test (`test_…` fields, the sandbox). Shared by the server and the admin
 * screen, so both refuse the same mix-ups.
 */

export type StripeMode = 'live' | 'test';

export const STRIPE_KEY_FIELDS = ['secret_key', 'publishable_key', 'webhook_secret'] as const;

/** Where Stripe sends its events for each tab. */
export const STRIPE_WEBHOOK_URL: Record<StripeMode, string> = {
  live: 'https://portal.iparentingschool.com/api/webhooks/stripe',
  test: 'https://ipsplatform-git-uat-ips-platform.vercel.app/api/webhooks/stripe',
};

/** The prefixes a field accepts in a tab, or null when any value goes. */
export function stripeKeyPrefixes(field: string, mode: StripeMode): string[] | null {
  if (field === 'secret_key') return [`sk_${mode}_`, `rk_${mode}_`];
  if (field === 'publishable_key') return [`pk_${mode}_`];
  return null;
}

/** An English reason when a key belongs to the other tab, else null. */
export function stripeKeyMismatch(field: string, value: string, mode: StripeMode): string | null {
  const allowed = stripeKeyPrefixes(field, mode);
  if (!value || !allowed || allowed.some((p) => value.startsWith(p))) return null;
  return mode === 'live'
    ? `This is not a live key. Production needs a key starting with ${allowed.join(' or ')}.`
    : `This is not a test key. Test needs a key starting with ${allowed.join(' or ')}.`;
}
