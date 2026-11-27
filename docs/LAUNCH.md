# Launch checklist

> The phase-by-phase plan, with who does what and the gate evidence, is [V1-LAUNCH.md](V1-LAUNCH.md). This file is the store checklist it points to.

## Accounts and setup (only you can do these)

- [ ] Apple Developer Program and Google Play Console accounts
- [ ] `npx eas-cli@latest init` to link the EAS project (adds the project id to `app.json`)
- [ ] App Store Connect app; put its id in `eas.json` (`ascAppId`)
- [ ] Hosted Supabase project: every migration applied (001–010 are on; 011 is next, see [ROADMAP.md](ROADMAP.md#do-later-parked-not-forgotten); repair 009 and 010 in the CLI history before any `npx supabase db push`), phone auth on, test OTP numbers for reviewers
- [ ] SMS provider for Bangladeshi numbers (Supabase Send SMS hook or Twilio)
- [ ] SSLCommerz merchant store (sandbox first: developer.sslcommerz.com/registration); set `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX=false` and an https `PUBLIC_URL` on the server; allow SSLCommerz's IPN IPs at the firewall if there is one
- [ ] bKash merchant (tokenized checkout): set `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD` and the live `BKASH_BASE_URL`; or drop the bKash option if SSLCommerz's bKash is enough
- [ ] A Bangla QR acquirer (points top-ups and drinks machines): its network id and merchant account (`BANGLA_QR_NETWORK`, `BANGLA_QR_MERCHANT_ACCOUNT`, `EXPO_PUBLIC_BANGLA_QR_NETWORK`), and an adapter that turns its payment notifications into our signed `POST /api/payments/banglaqr/notify` (`BANGLA_QR_WEBHOOK_SECRET`)
- [ ] Deploy the API server (`backend/`, Express; Vercel or any Node 22 host) with `NODE_ENV=production`, the Supabase keys, an https `PUBLIC_URL` and `CRON_SECRET`; `GET /health` should say `database: true` and `jobs: true`. Steps: [backend/AGENTS.md](../backend/AGENTS.md#deploying-the-api)
- [ ] Schedule the jobs (`tick` every 5 minutes, `refunds` and `reconcile` every 10) with pg_cron, then check `GET /api/jobs` shows each one working ([backend/AGENTS.md](../backend/AGENTS.md#scheduled-jobs))
- [ ] Point the app at the server: `EXPO_PUBLIC_API_BASE` (and the Supabase URL and publishable key) in the EAS `production` environment
- [ ] Real support email and company details in `src/data/legal.ts`
- [ ] Confirm you may show the Red Bull can in the app and screenshots

## Before submitting

- [ ] Run the live backend end to end ([DEMO.md](DEMO.md), path 2), and `npm run smoke:hosted -- --yes` against the production project
- [ ] `npm run check` passes
- [ ] Screenshots from a development build (6.7" iPhone, Pixel); Play feature graphic is `assets/store/feature-graphic.png`
- [ ] Privacy labels and Play Data safety match the iOS manifest in `app.json`
- [ ] Reviewer test number and code in the review notes; account deletion is in Me, Settings
- [ ] `npx eas-cli@latest build --profile production`, then `npx eas-cli@latest submit`

## After launch

Server push notifications, crash reporting, Bangla QR acquirer notification, bKash scan links, production machine keys, app links on `lineup.app`.
