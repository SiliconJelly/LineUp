#pragma once
// LineUp vending machine: pins, timings and defaults. Everything a site might
// change at install time (Wi-Fi, server, machine id, key) is set over the
// serial console and kept in flash; see README.md.

#define LINEUP_FW "1.0.0"

// Slots, left to right, top to bottom. Each drives one spiral coil motor
// through a logic-level MOSFET (or a ULN2003 channel).
#define SLOT_COUNT 4
static const char *const SLOT_NAMES[SLOT_COUNT] = {"A1", "A2", "B1", "B2"};
static const int SLOT_PINS[SLOT_COUNT] = {4, 5, 6, 15};

// IR break-beam across the drop chute. LOW while something falls through it.
#define DROP_PIN 16
#define DROP_ACTIVE LOW

// The DevKitC-1's RGB LED: green ready, amber waiting for payment, volt
// dropping, red needs a look.
#define STATUS_LED 48

// How long a coil turns before we call it jammed, and how long a QR stays up.
#define VEND_TIMEOUT_MS 6000
#define SHOW_TIMEOUT_MS (3UL * 60UL * 1000UL)

// Server polling: faster while a customer is at the screen.
#define POLL_IDLE_MS 3000
#define POLL_BUSY_MS 1200

// Defaults until provisioned over serial.
#define DEFAULT_MACHINE_ID "vm-kala"
#define DEFAULT_SERVER "https://lineup.app"

// Bluetooth: the LineUp Vend Protocol service (src/iot/protocol.ts, BLE).
#define BLE_SERVICE "4c550001-6c69-6e65-7570-76656e640000"
#define BLE_INFO "4c550002-6c69-6e65-7570-76656e640000"
#define BLE_COMMAND "4c550003-6c69-6e65-7570-76656e640000"
#define BLE_EVENT "4c550004-6c69-6e65-7570-76656e640000"
// Frames we notify: 20 bytes fits every phone's smallest MTU.
#define BLE_FRAME 20
