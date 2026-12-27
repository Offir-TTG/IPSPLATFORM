-- Remove the "Cron monitor" (ניטור משימות מתוזמנות) completely.
--
-- Every scheduled job read cron_settings and wrote and updated a cron_runs row
-- on every run: about 9,000 database calls a day for monitoring alone.
-- The code no longer uses either table (runCron in src/lib/cron/withCronLogging.ts).
--
-- RUN THIS ONLY AFTER the code without the monitor is live on Vercel. The old
-- code treats a missing cron_settings as "every job on", which would switch the
-- retired lesson-reminders job back on and send duplicate lesson reminders.
--
-- Safe to run twice.

-- 1. The nightly clean-up job, if one was set up with pg_cron.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where command ilike '%prune_cron_runs%';
  end if;
end$$;

-- 2. The tables and the clean-up function.
drop function if exists public.prune_cron_runs();
drop table if exists public.cron_runs;
drop table if exists public.cron_settings;

-- 3. The sidebar entry.
delete from navigation_items where href = '/admin/crons';

-- 4. The words of the removed screens.
delete from translations
 where translation_key = 'admin.nav.crons'
    or translation_key like 'admin.crons.%'
    or translation_key = 'admin.settingsHub.crons'
    or translation_key in ('admin.dashboard.health.jobs', 'admin.dashboard.health.jobsFailed');

notify pgrst, 'reload schema';
