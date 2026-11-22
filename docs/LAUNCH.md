# Launch checklist

## Accounts and setup (only you can do these)

- [ ] Apple Developer Program and Google Play Console accounts
- [ ] `npx eas-cli@latest init` to link the EAS project (adds the project id to `app.json`)
- [ ] App Store Connect app; put its id in `eas.json` (`ascAppId`)
- [ ] Hosted Supabase project: `npx supabase db push`, phone auth on, test OTP numbers for reviewers
- [ ] SMS provider for Bangladeshi numbers (Supabase Send SMS hook or Twilio)
- [ ] SSLCommerz merchant store (sandbox first: developer.sslcommerz.com/registration); set `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_SANDBOX=false` and an https `PUBLIC_URL` on the server; allow SSLCommerz's IPN IPs at the firewall if there is one
- [ ] A Bangla QR acquirer for the drinks machines (dynamic QR with our reference, and a notification we can match), or switch machine payments to SSLCommerz's checkout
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
