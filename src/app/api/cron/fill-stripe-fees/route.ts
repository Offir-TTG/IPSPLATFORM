/**
 * Cron Job: Fill Stripe fees
 *
 * Reads Stripe's fee for payments that don't have one yet (the webhook
 * fills most right away; this catches the rest, e.g. a fee Stripe hadn't
 * settled when the payment was recorded). Read-only in Stripe.
 *
 * Schedule: 20 * * * * (hourly)
 */

import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/server';
import { runCron } from '@/lib/cron/withCronLogging';
import { listIntegrations } from '@/lib/integrations/store';
import { fillStripeFees } from '@/lib/payments/stripeFees';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization');
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  return runCron('fill-stripe-fees', async ({ dryRun }) => {
    if (dryRun) return { success: true, message: 'Dry run: nothing read' };
    const db = createAdminClient();
    const { data: integrations } = await listIntegrations('stripe', { enabledOnly: true });
    let filled = 0, notInAccount = 0, pending = 0;
    for (const i of integrations ?? []) {
      const key = i.credentials?.secret_key;
      if (!key || !i.tenant_id) continue;
      const stripe = new Stripe(key, { apiVersion: '2023-10-16' });
      const r = await fillStripeFees(db, stripe, { tenantId: i.tenant_id, limit: 100 });
      filled += r.filled; notInAccount += r.notInAccount; pending += r.pending;
    }
    return { success: true, filled, notInAccount, pending, message: `Filled ${filled} fees` };
  });
}
