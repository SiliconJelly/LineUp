# Launch checklist

## Accounts and setup (only you can do these)

- [ ] Apple Developer Program and Google Play Console accounts
- [ ] `npx eas-cli@latest init` to link the EAS project (adds the project id to `app.json`)
- [ ] App Store Connect app; put its id in `eas.json` (`ascAppId`)
- [ ] Hosted Supabase project: `npx supabase db push`, phone auth on, test OTP numbers for reviewers
- [ ] SMS provider for Bangladeshi numbers (Supabase Send SMS hook or Twilio)
- [ ] SSLCommerz merchant store (sandbox first: developer.sslcommerz.com/registration); set `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX=false` and an https `PUBLIC_URL` on the server; allow SSLCommerz's IPN IPs at the firewall if there is one
- [ ] bKash merchant (tokenized checkout): set `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD` and the live `BKASH_BASE_URL`; or drop the bKash option if SSLCommerz's bKash is enough
- [ ] A Bangla QR acquirer (points top-ups and drinks machines): its network id and merchant account (`BANGLA_QR_NETWORK`, `BANGLA_QR_MERCHANT_ACCOUNT`, `EXPO_PUBLIC_BANGLA_QR_NETWORK`), and an adapter that turns its payment notifications into our signed `POST /api/payments/banglaqr/notify` (`BANGLA_QR_WEBHOOK_SECRET`)
- [ ] Deploy API routes: `npx expo export --platform web` then `npx eas-cli@latest deploy`; set `origin` on the `expo-router` plugin
- [ ] Real support email and company details in `src/data/legal.ts`
- [ ] Confirm you may show the Red Bull can in the app and screenshots

## Before submitting

- [ ] Run the live backend end to end ([DEMO.md](DEMO.md), path 2)
- [ ] `npm run check` passes
- [ ] Screenshots from a development build (6.7" iPhone, Pixel); Play feature graphic is `assets/store/feature-graphic.png`
- [ ] Privacy labels and Play Data safety match the iOS manifest in `app.json`
- [ ] Reviewer test number and code in the review notes; account deletion is in Me, Settings
- [ ] `npx eas-cli@latest build --profile production`, then `npx eas-cli@latest submit`

## After launch

Server push notifications, crash reporting, Bangla QR acquirer notification, bKash scan links, production machine keys, app links on `lineup.app`.
