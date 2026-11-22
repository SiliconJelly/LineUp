# Showing turf owners the live backend

Two ways, easiest first.

## 1. Offline demo (no setup)

Install a preview build (`npx eas-cli@latest build --profile preview`) or run `npx expo start`. Everything works on seeded data: bookings, matchday, owner dashboard, referee console, pairing a machine (`vm-new-01`, code `246810`), buying a drink. No money moves. Good for a first meeting.

## 2. Live backend on your laptop

Real accounts, real database, a machine that polls the server. Takes about 30 minutes the first time. This path has not been run end to end yet, so expect to fix small issues on the first try.

**Needs:** Docker, Node 24, phones on the same Wi-Fi as the laptop.

1. Start Supabase and load the schema and demo turfs:
   ```bash
   npx supabase start --workdir backend/supabase
   npx supabase db reset --workdir backend/supabase
   ```
2. Set the environment, from what `supabase start` printed:
   - **App:** copy `apps/mobile/.env.example` to `apps/mobile/.env.local` and set `EXPO_PUBLIC_SUPABASE_URL` (your laptop's LAN IP, not localhost, so phones reach it) and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Leave `EXPO_PUBLIC_API_BASE` empty: in development the app finds the backend on the dev server's computer, port 8080.
   - **Backend:** copy `backend/.env.example` to `backend/.env` and set `SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `LINEUP_DEV_SETTLE=1`.
3. Make a test owner for Kalabagan Cage (Studio, SQL editor at http://localhost:54323):
   ```sql
   update public.turfs set contact_phone = '+8801700000001' where id = 'f-kala';
   ```
4. Start the backend API (`cd backend && npm run dev`, on :8080; it reads `backend/.env`) and the app (`cd apps/mobile && npx expo start`). On phones, use a development build (`eas build --profile development`) for Bluetooth, or Expo Go for everything else.
5. Sign in (code `123456` for all, no SMS sent):

   | Who | Number |
   | --- | --- |
   | Owner | 01700 000001 |
   | Referee | 01711 204455 |
   | Player | 01712 345678 |

6. Give the player points to spend (SQL editor):
   ```sql
   insert into public.wallet_ledger (profile_id, amount, kind, title, method)
   select id, 2000, 'topup', 'Demo top-up', 'Bangla QR' from public.profiles where phone = '+8801712345678';
   ```
7. Run the pretend drinks machine: `npm run machine:sim` (it is `vm-kala`, at Kalabagan Cage).

## What to show

- **Player buys a Red Bull with points:** the simulator prints the drop and the owner's Turf tab shows the sale and stock.
- **Player pays with bKash:** the simulator prints the QR. Play the bank:
  ```bash
  curl -X POST http://localhost:8080/api/iot/dev-settle -H 'Content-Type: application/json' -d '{"txn":"<txn>"}'
  ```
  Take `txn` from `select merchant_txn_id from payments order by created_at desc limit 1;`
- **Owner:** dashboard, statements, add a referee by number, prices, rental stock, pairing a machine.
- **Referee:** sign in with the number the owner added and run a match.

## Not in a live demo yet

Real money (needs SSLCommerz or bKash credentials, or a Bangla QR acquirer), real SMS (needs a Bangladeshi SMS provider), opening bKash straight on its scanner, and push notifications.
