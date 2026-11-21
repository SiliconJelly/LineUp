# Google and Apple sign-in: credentials to set up

LineUp is a football app (iOS and Android) that lets people sign in with Google and Apple. This guide is for setting up those two sign-ins in **Google Cloud Console** and **Apple Developer**, and sending back what the app needs.

It takes about 30 minutes, plus waiting for Apple if the developer account is new.

## The app's details

You'll type these in several places:

| What | Value |
| --- | --- |
| App name | `LineUp` |
| iOS bundle ID | `com.siliconjelly.lineup` |
| Android package name | `com.siliconjelly.lineup` |
| Supabase callback URL | `https://tawntsqnrfdphflprwpn.supabase.co/auth/v1/callback` |

**Before you start, ask the project owner for:**
- the **Android SHA-1 fingerprint** (they get it with `npx eas-cli@latest credentials -p android`);
- the **Gmail addresses of the testers**.

## Part 1: Google

### 1. Create or open the project

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and sign in with the account the team will keep using. Use a shared team account, not a personal one if you can.
2. At the top, open the project picker → **New project** → name it `LineUp` → **Create**. Make sure it's selected afterwards.

### 2. Set up the consent screen (Google Auth Platform)

In the left menu (or search for it), open **Google Auth Platform**. If it says it isn't configured yet, click **Get started** and fill in the app name and support email. Then:

1. **Branding**
   - App name: `LineUp`
   - User support email: a team email
   - App logo: optional for now
   - Developer contact email: a team email
   - Save.
2. **Audience**
   - User type: **External**.
   - It starts in **Testing**. Under **Test users**, add the Gmail addresses the project owner gave you. While it's in Testing, only those accounts can sign in.
   - Don't press *Publish app* yet. That happens before launch.
3. **Data Access** → **Add or remove scopes** → tick these three, then **Update** and **Save**:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`

   They're basic scopes, so Google won't ask for a review.

### 3. Create three OAuth clients

Go to **Google Auth Platform → Clients → Create client**, and do this three times.

**a) Web client** (the important one: the app uses it on both iOS and Android)
- Application type: **Web application**
- Name: `LineUp Supabase`
- **Authorized redirect URIs** → **Add URI** → `https://tawntsqnrfdphflprwpn.supabase.co/auth/v1/callback`
- Leave *Authorized JavaScript origins* empty.
- **Create**. A dialog shows the **Client ID** and **Client secret**. Copy both now. Download the JSON too if you like.

**b) iOS client**
- Application type: **iOS**
- Name: `LineUp iOS`
- Bundle ID: `com.siliconjelly.lineup`
- App Store ID and Team ID: leave empty for now.
- **Create** → copy the **Client ID**. It ends in `.apps.googleusercontent.com`.

**c) Android client**
- Application type: **Android**
- Name: `LineUp Android (EAS)`
- Package name: `com.siliconjelly.lineup`
- SHA-1 certificate fingerprint: the one from the project owner. It looks like `AB:CD:12:…`, with 20 pairs.
- **Create**. Nothing to copy: Google recognises the app by its package name and SHA-1.

> When the app goes to the Play Store, Google signs it again with a different key. You'll then add a second Android client with the SHA-1 from Play Console → the app → Test and release → **App integrity → App signing** → *App signing key certificate*. The project owner will tell you when.

### 4. Send back (Google)

| Item | Example shape | Secret? |
| --- | --- | --- |
| Web client ID | `1234…-abc….apps.googleusercontent.com` | No |
| Web client secret | `GOCSPX-…` | **Yes** |
| iOS client ID | `1234…-xyz….apps.googleusercontent.com` | No |
| Android client ID | `1234…-def….apps.googleusercontent.com` | No |

## Part 2: Apple

You need a paid **Apple Developer Program** membership (USD 99/year), and your role on the team must be **Account Holder** or **Admin**. Enrolling a new organisation can take a few days.

### 1. Find the Team ID

[developer.apple.com/account](https://developer.apple.com/account) → **Membership details** → **Team ID**. It's 10 characters, like `A1B2C3D4E5`.

### 2. Register the App ID with Sign in with Apple

1. Go to [Certificates, Identifiers & Profiles → Identifiers](https://developer.apple.com/account/resources/identifiers/list/bundleId).
2. If `com.siliconjelly.lineup` is already listed, open it. If not, click **+** → **App IDs** → **Continue** → type **App** → **Continue**, then:
   - Description: `LineUp`
   - Bundle ID: **Explicit**, `com.siliconjelly.lineup`
3. Under **Capabilities**, tick **Sign in with Apple**. Click **Edit** next to it → **Enable as a primary App ID** → **Save**. Leave the *Server-to-Server Notification Endpoint* empty.
4. **Continue** → **Register** (or **Save** if it already existed).

**Apple sign-in itself needs no key or secret**, because the app signs in natively on the iPhone. The App ID with this capability is all it needs.

### 3. App Store Connect API key (lets the project owner build the iOS app)

Our builds run on Expo's EAS service. With this key, EAS can create the iOS certificates and upload builds without anyone's Apple password.

1. Go to [App Store Connect](https://appstoreconnect.apple.com) → **Users and Access** → **Integrations** → **App Store Connect API**.
2. Under **Team Keys**, click **+** (the first time, accept the terms by clicking **Request Access**).
3. Name: `LineUp EAS`. Access: **Admin**, because EAS creates certificates and profiles.
4. **Generate**, then copy the **Key ID** and the **Issuer ID** shown above the table.
5. **Download API Key**. You get `AuthKey_XXXXXXXXXX.p8`. **Apple lets you download it only once**, so save it straight away somewhere safe.

If you'd rather not create a key, you can instead invite the project owner under **Users and Access → People** with the **Admin** role, and they'll sign in themselves.

### 4. Send back (Apple)

| Item | Example shape | Secret? |
| --- | --- | --- |
| Team ID | `A1B2C3D4E5` | No |
| Confirmation that **Sign in with Apple** is ticked on `com.siliconjelly.lineup` | — | — |
| App Store Connect API **Key ID** | `XXXXXXXXXX` | No |
| App Store Connect API **Issuer ID** | `69a6de7f-…` (a UUID) | No |
| App Store Connect API key file | `AuthKey_XXXXXXXXXX.p8` | **Yes** |

## How to send the secrets

- **Never** send the Google client secret or the `.p8` file over WhatsApp, Messenger, email or a Git repo.
- Share them through a password manager (1Password, Bitwarden: a shared vault item or a one-time share link), or another channel that deletes them after one view.
- Non-secret items (client IDs, Team ID, Key ID, Issuer ID) can go in a normal message.
- If a secret leaks, you can replace it:
  - **Google:** Clients → the web client → **Add secret**, then delete the old one.
  - **Apple:** Integrations → the key → **Revoke**, then make a new key.

## Not needed now

These come later. Skip them unless the project owner asks:
- **Apple Services ID** and the **Sign in with Apple key** (`.p8` under Keys): only for signing in with Apple on the website. That secret also has to be renewed every 6 months.
- **Publishing the Google consent screen** (Audience → Publish app): only before public launch.
- The **Play App Signing** SHA-1 Android client: only once the app is in Play Console.
