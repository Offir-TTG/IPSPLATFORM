/**
 * Fills Stripe's fee on payments recorded before fees were saved.
 *
 * READ-ONLY in Stripe: it only retrieves charges, payment intents and
 * invoices (with their balance transaction). Nothing is created, charged,
 * refunded or changed in Stripe. It writes only payments.stripe_fee and
 * payments.stripe_fee_currency in the database.
 *
 * Each payment is looked up in the tenant's Production account first, then
 * the Test (sandbox) account, because both kinds of payment share the
 * database. Run after supabase/migrations/20261213_payment_stripe_fee.sql.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/backfill-stripe-fees.ts           (dry run: prints only)
 *   npx tsx --tsconfig tsconfig.json scripts/backfill-stripe-fees.ts --write
 */
import * as fs from 'fs';
import * as path from 'path';
import Module from 'module';
import * as os from 'os';
import Stripe from 'stripe';

const envPath = path.resolve(process.cwd(), '.env.local');
for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
  if (!line.includes('=') || line.startsWith('#')) continue;
  const i = line.indexOf('=');
  const k = line.slice(0, i).trim();
  if (!process.env[k]) process.env[k] = line.slice(i + 1).trim().replace(/^"|"$/g, '');
}
// The app's server-only guard isn't needed in a script.
const EMPTY = path.join(os.tmpdir(), 'ips-empty-module.js');
if (!fs.existsSync(EMPTY)) fs.writeFileSync(EMPTY, '');
const resolve = (Module as any)._resolveFilename;
(Module as any)._resolveFilename = function (req: string, ...rest: any[]) {
  if (req === 'server-only') return EMPTY;
  return resolve.call(this, req, ...rest);
};

const WRITE = process.argv.includes('--write');

async function main() {
  const { createAdminClient } = await import('../src/lib/supabase/server');
  const { loadIntegration } = await import('../src/lib/integrations/store');
  const { lookupStripeFee } = await import('../src/lib/payments/stripeFees');
  const db = createAdminClient();

  const { data: rows, error } = await db.from('integrations').select('tenant_id').eq('integration_key', 'stripe').not('tenant_id', 'is', null);
  if (error) throw new Error(error.message);

  let filled = 0, notFound = 0, pending = 0, manual = 0;
  for (const { tenant_id } of rows ?? []) {
    const { data: integ } = await loadIntegration(tenant_id, 'stripe', { asSaved: true });
    const cred = integ?.credentials ?? {};
    const accounts: Array<[string, Stripe]> = [];
    if (cred.live_secret_key) accounts.push(['live', new Stripe(cred.live_secret_key, { apiVersion: '2023-10-16' })]);
    const testKey = cred.test_secret_key || cred.secret_key;
    if (testKey) accounts.push(['test', new Stripe(testKey, { apiVersion: '2023-10-16' })]);
    if (!accounts.length) continue;

    const { data: pays, error: payError } = await db
      .from('payments')
      .select('id, amount, created_at, stripe_payment_intent_id, stripe_invoice_id, metadata')
      .eq('tenant_id', tenant_id)
      .is('stripe_fee', null)
      .in('status', ['paid', 'succeeded', 'completed', 'refunded', 'partially_refunded'])
      .order('created_at');
    if (payError) throw new Error(payError.message + ' (run 20261213_payment_stripe_fee.sql first)');

    for (const p of pays ?? []) {
      if (!p.stripe_payment_intent_id && !p.stripe_invoice_id && !p.metadata?.charge_id) {
        manual++;
        if (WRITE) await db.from('payments').update({ stripe_fee: 0, stripe_fee_currency: 'none' }).eq('id', p.id);
        continue;
      }
      let done = false;
      for (const [mode, stripe] of accounts) {
        const r = await lookupStripeFee(stripe, p);
        if (r.ok) {
          console.log(`${p.created_at.slice(0, 10)}  $${p.amount}  fee ${r.fee} ${r.currency}  (${mode})`);
          if (WRITE) await db.from('payments').update({ stripe_fee: r.fee, stripe_fee_currency: r.currency }).eq('id', p.id);
          filled++;
          done = true;
          break;
        }
        if (!r.missing) { console.log(`${p.created_at.slice(0, 10)}  $${p.amount}  not ready: ${r.error} (${mode})`); pending++; done = true; break; }
      }
      if (!done) {
        notFound++;
        if (WRITE) await db.from('payments').update({ stripe_fee_currency: 'none' }).eq('id', p.id);
      }
    }
  }
  console.log(`\n${WRITE ? 'Saved' : 'Dry run (add --write to save)'}: ${filled} fees found, ${manual} paid by hand (no fee), ${notFound} not in either Stripe account, ${pending} not ready yet.`);
}

main().catch((e) => { console.error(e?.message ?? e); process.exit(1); });
