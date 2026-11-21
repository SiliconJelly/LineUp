# Auth design

Auth is the first thing built for app and backend (see [roadmap](ROADMAP.md), Days 2–3). It is the foundation every other module sits on, so it gets its own doc.

> **Architecture note.** Auth runs through the backend: the Express auth module (`backend/src/modules/auth`) starts and finishes every sign-in with Supabase Auth and hands the session to the client (ADR #6/#7, frontend → backend API → database). The DB-level rules below (profiles/role/KYC, RLS, `sync_my_identity`) are unchanged. The retired `packages/sdk/src/auth.ts` is gone; its surface is the endpoint list under "Backend API" below.

## Principles

- **Supabase Auth is the only identity provider.** No custom JWТ, no password hashing of our own. Every surface authenticates against the same Supabase project.
- **`auth.uid()` is the root of all permission.** Every RLS policy and `security definer` function keys off it. If a user can do something, it's because a policy on their `auth.uid()` says so — never because a client asked nicely.
- **One human, one user, many identities.** A player who signed up by phone can later add email and Google and stay the same `profiles` row. Use Supabase identity linking; never fork a second profile.
- **Profile ≠ auth user.** `auth.users` is Supabase's; `public.profiles` (keyed by the same uuid) is ours and carries role, name, area, KYC state, etc. A user exists after sign-in but isn't usable until onboarding inserts their profile.

## Methods in v1

| Method | Mobile | Web | Notes |
| --- | --- | --- | --- |
| Phone OTP | ✅ wired | later | SMS 6-digit. Costs money per send — rate-limit and don't resend freely. |
| Email + password | ✅ wired (sign in, new account, confirm-your-email) | later | Easiest for testing and the web console. |
| Google | ✅ wired (native, development build) | later | `@react-native-google-signin/google-signin` on device → ID token → `/idtoken`. Supabase OAuth on web. |
| Apple | ✅ wired (native, iOS) | later | **Required by App Store review because we offer Google.** `expo-apple-authentication`, with a SHA-256 nonce. |

"Wired" means the app and backend code are done and run in demo. Email has run against the hosted project through `/api/auth`; phone, Google and Apple wait on their providers ([ROADMAP.md](ROADMAP.md#waiting-on-hosted-supabase-days-23-do-together-once-the-env-is-in)). Setting up each provider and its env vars: [AUTH-SETUP.md](AUTH-SETUP.md).

Magic-link is not in v1 (deferred). If a method is added later, add a row here and a case to `sdk.auth`.

## The flow

```
  choose method ──▶ Supabase Auth ──▶ session (JWT)
                                          │
                        has profile? ─────┤
                           no ──▶ onboarding ──▶ insert profiles (role, name, …)
                           yes ─▶ home for role
```

- **Onboarding** picks the role (`player` | `owner` | `referee`) and writes the profile. This is the existing pattern in the mobile store's `finishOnboarding` / backend `sync.ts`; keep it, move the write into `sdk.auth.completeOnboarding()`.
- **Role lands you home.** The app's `Stack.Protected` guards gate on `signed-in`, `onboarded`, and `role`. Web mirrors this with middleware + route groups.
- **Owners** additionally submit KYC (identity module) before their turf goes live; that's post-auth and unchanged.

## Client specifics

**Mobile (`apps/mobile`)**
- supabase-js with the SQLite-backed storage already in `backend/storage.ts` (`persistSession`, `autoRefreshToken`, refresh only while foregrounded — already set in `client.ts`).
- Phone OTP: `signInWithOtp({ phone })` → `verifyOtp`. Already working in demo (any code) and wired for live.
- Email+password: `signInWithPassword` / `signUp`, with an email-confirmation screen.
- Google/Apple: native sign-in (expo-auth-session or the platform SDK) → exchange with `signInWithIdToken`. Redirect scheme is already `lineup://`. Apple sign-in on iOS via `expo-apple-authentication`.
- Social needs a **development build**, not Expo Go (native modules) — note this in the task.

**Web (`apps/web`, later)**
- `@supabase/ssr` with cookie storage, PKCE flow, an `/auth/callback` route, and middleware that refreshes the session and enforces role on protected routes. OAuth via `signInWithOAuth`.

**Backend API (`backend/src/modules/auth`, mounted at `/api/auth`)**

The one surface every client calls. Sign-in routes are open and rate-limited per client (`otpSendLimiter`: 5 codes / 10 min; `signInLimiter`: 30 / 10 min); the rest take the Supabase access token as `Authorization: Bearer`. A sign-in answers `{ session: { access_token, refresh_token, expires_at, expires_in, token_type }, user: { id, phone, email, providers } }`.

| Route | Body | Does |
| --- | --- | --- |
| `POST /otp` | `{ phone }` | Texts a code. Any typed form of a BD mobile number is normalised to `+8801XXXXXXXXX`. |
| `POST /otp/verify` | `{ phone, code }` | Signs in with the code. |
| `POST /email/signup` | `{ email, password, redirectTo? }` | Creates the account; `{ needsConfirmation: true }` while the inbox link is pending. |
| `POST /email/signin` | `{ email, password }` | Signs in. |
| `POST /idtoken` | `{ provider: google\|apple, idToken, nonce? }` | Exchanges a native Google/Apple ID token (verified by Supabase). |
| `POST /refresh` | `{ refreshToken }` | A fresh session (each refresh token works once). |
| `POST /signout` | Bearer | Revokes this device's session (`scope=local`). |
| `GET /me` | Bearer | `{ user, profile }`; `profile: null` = signed in, not onboarded. |
| `POST /onboarding` | Bearer, `{ role, name, area?, position?, foot?, availability?, kit?, number? }` | Creates the profile with consent time, as the caller under RLS. Idempotent; never changes an existing role. |
| `POST /identity/sync` | Bearer | `sync_my_identity()`: copy a phone linked later onto the profile, pick up a referee invite. |
| `POST /email/link` | Bearer, `{ email, password }` | Adds email sign-in to this account (confirmation email; same profile). |

**Where the mobile app is (transitional).** Every sign-in method, sign-out, onboarding's profile write (`/onboarding`) and adding an email (`/email/link`) go through these routes. They are all in `apps/mobile/src/auth/` (`index.ts` for both modes, `social.native.ts` / `social.ts` for the native Google/Apple sheets). The returned session is stored by supabase-js (`setSession`) on the phone, because the rest of live mode (`sync.ts`, `load.ts`, realtime) still calls Supabase directly as that person, and supabase-js still refreshes the token itself (`/refresh` isn't used by the app yet). Turf registration/claim/KYC after onboarding, and editing an existing profile, still go direct from `sync.ts` until the `turfs`/`identity` modules move. Not built yet: adding a **phone** to an email/Google/Apple account (needs a `phone_change` OTP route; until then such owners are verified by LineUp and such people can't be matched as referees), and the web app's OAuth.

**Mobile config.** `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (the *Web* client; this is what makes Google return an ID token) and `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`. `app.config.js` adds the Google config plugin only when the iOS id is set, because the plugin refuses to build without its URL scheme. Without the Web id, live builds hide the Google button. Apple shows only where `isAvailableAsync()` says so (iOS). Google's name and Apple's first-sign-in name pre-fill onboarding.

## Database

- `profiles` row keyed by `id = auth.uid()`, inserted at onboarding, RLS: a user reads/writes only their own; others read the public subset needed for cards/lobbies. Phone is never in that public subset — no client, signed in or not, can `select` another person's number (it's set from the verified sign-in and only matched server-side).
- **Role is set once, at onboarding.** The insert grant carries `role`, but `update (role)` is **revoked** from `authenticated` (migration `20261121000008_auth_identity.sql`), so a player can't promote themselves to owner or referee with a direct write. Role only ever moves up through a server function that checked you earned it: `register_turf` / `claim_turf` / `review_kyc` for owners, the referee-by-number link for referees.
- A `handle_new_user` trigger may seed a minimal profile shell on sign-up; onboarding fills it. Keep inserts idempotent (`on conflict (id)`), as `sdk.completeOnboarding` does with `upsert({ ignoreDuplicates: true })` and the mobile store does for the `23505` case — and a re-run never rewrites `role`.
- **Linking keeps one profile.** A linked Google/Apple/email identity is the same `auth.uid()`, so the row never forks. If the phone arrives after sign-up (email-first, then link phone), `sync_my_identity()` backfills the verified number and links a referee a turf added under it; `sdk.syncIdentity` calls it.
- Consent: store `terms_accepted_at` on the profile at onboarding (already done).
- All of this must keep `npm run test:db` green — add auth/identity cases there for: a user can't read another's private fields, can't set their own role to something they didn't onboard as, can't write another's KYC.

## Security rules (non-negotiable)

- **Never ship the service key.** Only Edge Functions hold `SUPABASE_SECRET_KEY`. The app ships only `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (safe by design — RLS protects data).
- **Rate-limit OTP** send/verify at the edge; cap resends; back off on repeated failures.
- **Verify OAuth tokens server-side** via Supabase; don't trust a client-asserted identity.
- **Apple before Google ships** — App Store rejects apps offering third-party social login without Sign in with Apple.
- **Deep-link redirect allowlist** — register `lineup://` and the web callback in Supabase Auth URL config; don't accept arbitrary redirects.
- **Session on web is httpOnly cookies**, not localStorage.

## Definition of done (auth)

- All four methods sign in on a **hosted** Supabase project (not just demo) on a real device build. This is the first thing in the repo to run end-to-end against hosted Supabase — budget time for first-run issues (see README "not yet run end to end").
- New user → onboarding → role home, for each method.
- Identity linking: add email to a phone account, stay one profile.
- `npm run test:db` covers the new profile/role/KYC rules and is green.
- Sign-out clears session and realtime on both clients.
