/**
 * Cron tick wrapper.
 *
 * Runs a cron's work and returns its summary as JSON. A thrown error becomes
 * a 500 with the message, and is written to the server log.
 *
 * It used to log every tick to a `cron_runs` table and read on/off switches
 * from `cron_settings` (the "Cron monitor" admin page). That was about 9,000
 * database calls a day just for monitoring, so it was removed: Vercel's cron
 * logs show each run. To stop a cron, remove it from vercel.json.
 *
 * Usage:
 *   export async function GET(req: NextRequest) {
 *     if (!authorizeCron(req)) return unauthorized();
 *     return runCron('run-reminders', async () => {
 *       const sent = await doTheWork();
 *       return { sent };
 *     });
 *   }
 */

import { NextResponse } from 'next/server';

export type CronContext = {
  /** Always false now (the dry-run switch lived in the removed cron_settings
   *  table). Kept so the cron handlers don't change. */
  dryRun: boolean;
};

export async function runCron<T extends Record<string, unknown>>(
  cronName: string,
  handler: (ctx: CronContext) => Promise<T>,
): Promise<NextResponse> {
  const t0 = Date.now();
  try {
    const summary = await handler({ dryRun: false });
    return NextResponse.json({ ...summary, _cron: { duration_ms: Date.now() - t0 } });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err ?? 'unknown error');
    console.error(`[runCron] ${cronName} failed:`, err);
    return NextResponse.json({ success: false, error, _cron: { duration_ms: Date.now() - t0 } }, { status: 500 });
  }
}
