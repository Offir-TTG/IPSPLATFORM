# Environments: UAT and PROD

IPSPlatform (this repo: the client portal) and IParentingSchool (the website + CRM admin, `../IParentingSchool`) each run in two environments on Vercel (team `ips-platform`):

| | UAT (testing) | PROD (live) |
|---|---|---|
| Portal, this repo | branch `uat` → https://uat-portal.iparentingschool.com | branch `main` → https://portal.iparentingschool.com |
| Website, IParentingSchool | branch `uat` → https://uat.iparentingschool.com | branch `master` → https://iparentingschool.com (`www` forwards to it) |
| Your computer | `.env.local`, http://localhost:3001 (portal) and :3000 (website) | |

`ipsplatform.vercel.app` and `iparentingschool.vercel.app` are Vercel's built-in production addresses: they show PROD, not UAT.

## How code moves: always UAT first

1. Work and commit on `uat`, then push `uat`. Vercel builds UAT.
2. The owner checks it on the UAT address.
3. Only when the owner says to promote ("promote", "push to prod", "release"): fast-forward `main` from `uat` and push it:
   `git checkout main && git pull --ff-only && git merge --ff-only uat && git push && git checkout uat`
   (The website does the same with `master`.)
4. Never commit directly to `main`, never force-push it, and never merge anything into it except a fast-forward from `uat`. After a promotion, `uat` and `main` point to the same commit.
5. "Commit and push" means commit and push to `uat` only.

## What UAT shares with PROD

- **The database.** UAT uses the same Supabase project as PROD. Anything done on UAT (an enrollment, a payment record, an admin edit, a script) changes live data. Code is tested on UAT; data is not separate.
- **Payments.** Settings → Integrations → Stripe has two tabs, saved as `live_*` and `test_*` credentials. PROD (Vercel production) always uses Production, which is real money. UAT and localhost always use Test (sandbox, card 4242 4242 4242 4242). The choice is made in `src/lib/integrations/store.ts` (`stripeMode()`). `STRIPE_MODE=live|test` overrides it and is not set anywhere; don't set it without the owner. Save refuses a key put in the wrong tab.
- **Scheduled jobs** (Vercel crons) run on PROD only.
- **UAT is private.** Vercel Authentication covers every deployment except the production domains, so the UAT addresses ask for a Vercel sign-in (team members only). Outside services can't reach UAT either: Stripe's sandbox webhooks to UAT need Vercel's "Protection Bypass for Automation", which isn't set up. Non-production builds also send `X-Robots-Tag: noindex` as a second guard.
- **Never write to live Stripe from a script or from your computer.** Scripts can decrypt the Production keys from the shared database. Use them for read-only checks only (account, webhooks, payment lookups), and only when the owner asks. Creating, charging, refunding or cancelling with live keys happens only through the live portal.

## Vercel settings per environment

- `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_APP_URL` are https://portal.iparentingschool.com in Production and https://uat-portal.iparentingschool.com in Preview for branch `uat`.
- `NEXT_PUBLIC_IPARENTING_URL` (links people click) is the live website in Production and the UAT website on `uat`.
- `IPARENTING_URL` (server-to-server calls) is the live website in both.
- `NEXT_PUBLIC_MULTITENANCY_ENABLED` is `false` everywhere: one school, one tenant.
- **Secrets** (Supabase, cron, CRM lookup, person token, `INTEGRATIONS_ENCRYPTION_KEY`) are the same in both environments. The encryption key must match `.env.local`, because every environment reads the same encrypted integration keys.
- **DNS** for iparentingschool.com is in the owner's own Cloudflare account. The `uat-portal` and `portal` records are CNAMEs to Vercel, DNS only (grey cloud).
