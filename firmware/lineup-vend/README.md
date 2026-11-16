# LineUp vending machine firmware

One ESP32-S3 runs a whole drinks machine: the screen that shows the Bangla QR, a spiral coil per slot, the beam that proves a can fell, Wi-Fi to the LineUp server, and Bluetooth to the customer's phone. Sip. Scan. Go.

```
 Player's phone                 Machine (ESP32-S3)                 LineUp server
 ──────────────                 ──────────────────                 ─────────────
 picks a drink ───────────────────────────────────────────────────▶ start_vend: price, hold the can,
                                                                    pending payment, Bangla QR
 carries the signed QR  ──BLE──▶ shows it              ◀──HTTPS──── (or the machine polls for it)
 opens bKash, scans the screen, pays ─────────▶ bank ─────────────▶ settle_payment: paid
 carries the signed ticket ─BLE─▶ drops it, signs      ◀──HTTPS──── (or the machine polls for it)
 carries "dispensed" back ◀─BLE── "dispensed" ─────────HTTPS──────▶ machine_report: done
```

Either path works on its own. A machine with Wi-Fi needs no phone in range; a machine whose Wi-Fi is down still sells, because the buyer's phone carries everything both ways.

## Trust

The machine obeys only commands signed with its own key (HMAC-SHA256) and bound to its current nonce, which it changes after every drop and on every boot. So a phone can carry a command but can't forge one, swap in its own QR, change the amount or replay an old vend ticket. Every event the machine reports is signed the same way, so a phone can't turn "failed" into "dispensed". The server keeps the keys in `machine_keys`, which no app user can read. The exact strings that get signed are in `src/iot/protocol.ts` (`canonical`) and `src/protocol.cpp`; `npm run test:iot` and the firmware's boot self-test check the same vectors.

## Parts

| Part | Notes |
| --- | --- |
| ESP32-S3-DevKitC-1 (8 MB flash) | Wi-Fi, Bluetooth LE 5, onboard RGB LED on GPIO 48 |
| 2.8" ST7789 240x320 SPI screen | Big enough for a Bangla QR a phone reads from arm's length |
| 4 spiral coil motors, 12 V | One per slot: A1, A2, B1, B2 |
| 4 logic-level MOSFETs (or a ULN2003) and flyback diodes | ESP32 pins can't drive motors directly |
| IR break-beam pair | Across the drop chute: proves the can fell |
| 12 V supply and a 5 V buck converter | Motors on 12 V, the board on 5 V; common ground |

## Wiring

| Signal | GPIO |
| --- | --- |
| Screen MOSI, SCLK, CS, DC, RST, backlight | 11, 12, 10, 9, 8, 7 |
| Coil A1, A2, B1, B2 (MOSFET gates) | 4, 5, 6, 15 |
| Drop beam (LOW while blocked) | 16 |
| Status LED (onboard) | 48 |

Change pins in `src/config.h` and the screen in `platformio.ini`.

## Build and flash

Install [PlatformIO](https://platformio.org/install/cli), then:

```bash
cd firmware/lineup-vend
pio run -t upload
pio device monitor
```

On boot the serial console prints `protocol self-test passed`. If it says FAILED, the build doesn't match the server; don't install it.

The same protocol code runs on your computer with `npm run test:firmware` from the repo root (a C++17 compiler is all it needs), and CI builds the full image on every push.

## Install at a turf

Type these into the serial console (each saves and restarts):

```
id vm-kala                       the machine's id, printed on its sticker
key <64 hex characters>          its key, from LineUp's factory list (dev builds derive it)
server https://lineup.app        where the API routes are hosted
wifi TurfWifi password123        the turf's Wi-Fi (optional: Bluetooth works without it)
stock A1 18                      cans loaded in each slot
pair 246810                      a fresh machine shows this until the owner pairs it in the app
paired                           clears the pairing screen once it's done
```

The owner pairs it in LineUp under Turf, Drinks machines, Pair, with the id and the six digits on the screen. Stick a QR or NFC tag on the front with `https://lineup.app/m/<id>`: tapping a phone or pointing the camera at it opens the machine in LineUp.

Development builds (`-DLINEUP_DEV_KEYS`) use `sha256("lineup-dev:<id>")` as the key, matching `supabase/seed.sql`, so the demo turfs' machines work against a local database. Production keys are 32 random bytes, generated per machine, stored in `machine_keys` and typed in once at the factory. For production also define `LINEUP_ROOT_CA` with your host's root certificate; without it the machine still refuses forged commands (they're signed) but its traffic isn't private.

## Status light

Green, ready. Amber, waiting for a payment. Volt, dropping. Red, needs a look (a coil jammed or a slot is empty): the owner sees the fault in LineUp, fixes it, and types `clear`.
