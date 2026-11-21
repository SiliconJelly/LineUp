# Auth setup on a hosted Supabase project

How to turn on each sign-in method for a hosted project, where each credential comes from, and which env vars need it. The code side is in [AUTH.md](AUTH.md); this is the dashboard and console side.

To have a teammate make the Google and Apple credentials, send them [SOCIAL-CREDENTIALS.md](SOCIAL-CREDENTIALS.md): it walks through both consoles and lists what to send back.

The dev/preview project is `tawntsqnrfdphflprwpn`. Its Supabase callback URL is `https://tawntsqnrfdphflprwpn.supabase.co/auth/v1/callback`.

## Which env vars, where

| Where | Variable | Value | Needed for |
| --- | --- | --- | --- |
| `backend/.env` | `SUPABASE_URL` | Project URL | Everything |
| `backend/.env` | `SUPABASE_PUBLISHABLE_KEY` | Settings → API Keys → publishable | Everything |
| `backend/.env` | `SUPABASE_SECRET_KEY` | Settings → API Keys → secret. **Server only.** | Settling payments |
| `apps/mobile/.env.local` | `EXPO_PUBLIC_SUPABASE_URL` | Same project URL | Live mode |
| `apps/mobile/.env.local` | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Same publishable key | Live mode |
| `apps/mobile/.env.local` | `EXPO_PUBLIC_API_BASE` | Empty in development (the dev server's host, port 8080). A real URL for preview/production builds. | Every `/api/*` call |
| `apps/mobile/.env.local` + EAS env | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | Google **Web** client id | Google (the app hides the button without it) |
| `apps/mobile/.env.local` + EAS env | `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Google **iOS** client id | Google on iOS (also switches on the config plugin) |

Apple, phone and email need **no env vars**: they're set up in the dashboard only. Secrets for Google, Apple and SMS go into the Supabase dashboard, never into the app.

**EAS builds don't read `.env.local`.** `app.config.js` reads `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` when the build is made, so a development build needs the variables in the EAS environment too:

```bash
cd apps/mobile
npx eas-cli@latest login
npx eas-cli@latest env:create --environment development --visibility plaintext --name EXPO_PUBLIC_SUPABASE_URL --value https://tawntsqnrfdphflprwpn.supabase.co
npx eas-cli@latest env:create --environment development --visibility plaintext --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value <publishable key>
npx eas-cli@latest env:create --environment development --visibility plaintext --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value <web client id>
npx eas-cli@latest env:create --environment development --visibility plaintext --name EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID --value <ios client id>
```

`EXPO_PUBLIC_*` values end up inside the app, so they're never secret. Repeat for `preview` and `production`, which also need `EXPO_PUBLIC_API_BASE`.

## Email

Authentication → Sign In / Providers → **Email**:
- **Confirm email: on** (it is on already).
- Authentication → URL Configuration: **Site URL** `lineup://`. Under **Redirect URLs** add `lineup://**`; add the web app's `/auth/callback` when it exists. The app doesn't send its own `redirectTo`, so the confirmation link lands on the Site URL. On a phone that opens the app; elsewhere the account is still confirmed, and the person goes back to the app and signs in.
- **Custom SMTP before anyone outside the team signs up.** Supabase's built-in email sender is for trying things out: it only sends to your project team's own addresses, a few an hour. Set up Authentication → Emails → SMTP Settings (Resend, Postmark, SES or similar) with a sender on your own domain.

## Phone (SMS)

Authentication → Sign In / Providers → **Phone**:
1. Pick an **SMS provider** and paste its credentials. Twilio is the quickest to get working: you need the **Account SID**, the **Auth Token** and a **Messaging Service SID** (Twilio console → Messaging → Services). A Bangladeshi gateway (cheaper per text) plugs in through Authentication → Hooks → **Send SMS hook**, which calls an HTTP endpoint that sends the text through the gateway; that needs a small backend route first.
2. **Test phone numbers and OTPs** (same page): add a number with a fixed code, for example `8801700000001=123456`. That number signs in without sending a text, which is ideal for the device run and App Store review.
3. Authentication → Rate Limits: keep the SMS limit low. The backend also limits codes to 5 per 10 minutes per client.

Phone sign-in answers "Text sign-in isn't switched on yet" until this is on.

## Google

Create the credentials in [Google Cloud Console](https://console.cloud.google.com) under **Google Auth Platform**. Make a new project for LineUp if you don't have one.

1. **Branding**: app name `LineUp`, support email, logo optional.
2. **Audience**: *External*. While it's in *Testing*, only the **test users** you list can sign in. Add your own Google accounts there, and publish the app before launch.
3. **Data Access**: the scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Those are non-sensitive, so no verification is needed.
4. **Clients → Create client**, three times:

| Type | Fill in | Gives you |
| --- | --- | --- |
| **Web application** (name it "LineUp Supabase") | Authorized redirect URI: `https://tawntsqnrfdphflprwpn.supabase.co/auth/v1/callback` | Client id → `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, **and** client id + client secret → Supabase |
| **iOS** | Bundle ID `com.siliconjelly.lineup` | Client id → `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` |
| **Android** | Package name `com.siliconjelly.lineup` + the **SHA-1** of the signing key | Nothing to copy; Google matches the build by package and SHA-1 |

The Web client is the important one: its id is the *audience* of the ID token Google gives the app, on both iOS and Android.

**Where the Android SHA-1 comes from.** Every key that signs the app needs its own Android client:
- EAS builds: `npx eas-cli@latest credentials -p android`, pick the profile, and copy the keystore's **SHA-1** (EAS makes a keystore on the first Android build).
- Play Store builds are re-signed by Google: Play Console → your app → Test and release → **App integrity → App signing** → *App signing key certificate* → SHA-1. Add that as another Android client before the store test track.
- If Google sign-in fails with `DEVELOPER_ERROR` on Android, it's almost always a missing SHA-1. `npx @react-native-google-signin/config-doctor` checks it.

5. **Supabase** → Authentication → Sign In / Providers → **Google**:
   - Enable.
   - **Client IDs**: all three, comma-separated, **Web first**: `<web id>,<ios id>,<android id>`.
   - **Client Secret (for OAuth)**: the Web client's secret. Only the future web app's redirect sign-in uses it, but fill it in now.
   - **Skip nonce check: on**. The iOS Google SDK puts its own nonce in the token and the app never sees the raw value, so Supabase can't check it.

Google needs a development build; it isn't in Expo Go.

## Apple

Needs a paid **Apple Developer Program** membership. Apple sign-in shows only on iOS (Android users get phone, email and Google).

1. [developer.apple.com](https://developer.apple.com/account/resources/identifiers/list/bundleId) → Certificates, Identifiers & Profiles → **Identifiers** → App ID `com.siliconjelly.lineup` → tick **Sign in with Apple** (primary App ID). Leave the server-to-server notification endpoint empty. `app.json` already sets `ios.usesAppleSignIn: true`, and when EAS manages your iOS credentials it creates the App ID and turns this capability on during the first build. Check that it's ticked afterwards.
2. **Supabase** → Authentication → Sign In / Providers → **Apple**:
   - Enable.
   - **Client IDs**: `com.siliconjelly.lineup`. Add `host.exp.Exponent` only to test in Expo Go.
   - Leave the **Secret Key (for OAuth)** empty. A native-only app doesn't need the Services ID, the `.p8` key or the secret, and the secret's 6-monthly renewal only applies to web OAuth. They're needed only when the web app adds "Sign in with Apple" (Identifiers → Services ID with the callback URL above, plus a key under **Keys**).

App Store review requires Apple sign-in because the app offers Google ([AUTH.md](AUTH.md#security-rules-non-negotiable)).

## Then: the device run

1. `npx eas-cli@latest build --profile development --platform ios` (and/or `android`), install it, run `npx expo start` in `apps/mobile` and `npm run dev --prefix backend` on the same network.
2. For each method: new user → onboarding → the role's home.
3. Add an email to a phone account (Account → ways to sign in) and check it's still one profile.
4. Sign out and check the session and realtime are cleared.
5. Write down every fix in [HANDOFF.md](HANDOFF.md#first-end-to-end-against-hosted-supabase).
