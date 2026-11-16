// LineUp vending machine. One ESP32-S3 runs the whole box:
//
//   screen      shows the Bangla QR the server made for this order
//   coils       one motor per slot, through a MOSFET each
//   drop sensor an IR beam across the chute proves the can fell
//   Wi-Fi       polls the server, signed with this machine's key
//   Bluetooth   lets the customer's phone carry the same signed commands,
//               so the machine still sells when its internet is down
//
// It obeys only commands signed with its own key and bound to its current
// nonce, and signs everything it reports. See src/iot/protocol.ts.

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <NimBLEDevice.h>
#include <Preferences.h>
#include <TFT_eSPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <qrcode.h>
#include <time.h>

#include <deque>

#include "config.h"
#include "protocol.h"

using lineup::Command;
using lineup::Event;

/* ---------- Settings kept in flash ---------- */

static Preferences prefs;
static std::string machineId, machineKey, server, wifiSsid, wifiPass, pairingCode;
static unsigned long eventSeq = 0;
static int stock[SLOT_COUNT] = {0};

static void loadSettings() {
  prefs.begin("lineup", false);
  machineId = prefs.getString("id", DEFAULT_MACHINE_ID).c_str();
  machineKey = prefs.getString("key", "").c_str();
  server = prefs.getString("server", DEFAULT_SERVER).c_str();
  wifiSsid = prefs.getString("ssid", "").c_str();
  wifiPass = prefs.getString("pass", "").c_str();
  pairingCode = prefs.getString("pair", "").c_str();
  eventSeq = prefs.getULong("seq", 0);
  for (int i = 0; i < SLOT_COUNT; i++) stock[i] = prefs.getInt((std::string("n") + SLOT_NAMES[i]).c_str(), 10);
#ifdef LINEUP_DEV_KEYS
  if (machineKey.empty()) machineKey = lineup::sha256Hex("lineup-dev:" + machineId);
#endif
}

static void saveStock(int slot) { prefs.putInt((std::string("n") + SLOT_NAMES[slot]).c_str(), stock[slot]); }

static int slotIndex(const std::string &name) {
  for (int i = 0; i < SLOT_COUNT; i++)
    if (name == SLOT_NAMES[i]) return i;
  return -1;
}

/* ---------- State ---------- */

enum class State { Idle, Showing, Vending, Fault };
static State state = State::Idle;
static Command current;               // the order on screen or dropping
static unsigned long stateSince = 0;  // millis() when we entered this state
static std::string nonce;             // changes after every drop and every boot
static std::string faultNote;
static std::deque<std::string> recent;  // orders already dropped, to refuse replays
static std::deque<Event> outbox;        // signed events not yet acknowledged by the server

static std::string newNonce() {
  char buf[13];
  snprintf(buf, sizeof buf, "%08lx%04lx", (unsigned long)esp_random(), (unsigned long)(esp_random() & 0xffff));
  return buf;
}

/* ---------- Screen ---------- */

static TFT_eSPI tft;
static const uint16_t VOLT = tft.color565(198, 244, 50);
static const uint16_t BLACK_PITCH = tft.color565(11, 13, 12);
static const uint16_t CHALK = tft.color565(244, 247, 242);
static const uint16_t DIM = tft.color565(140, 150, 138);

static void led(uint8_t r, uint8_t g, uint8_t b) { neopixelWrite(STATUS_LED, r, g, b); }

static void drawHeader(const char *status, uint16_t dot) {
  tft.fillScreen(BLACK_PITCH);
  tft.fillRect(0, 0, 10, tft.height(), VOLT);  // the volt edge
  tft.setTextColor(VOLT, BLACK_PITCH);
  tft.drawString("LineUp", 22, 10, 4);
  tft.fillCircle(tft.width() - 70, 20, 5, dot);
  tft.setTextColor(CHALK, BLACK_PITCH);
  tft.drawString(status, tft.width() - 60, 12, 2);
}

static void drawQr(const std::string &payload, int top) {
  // Smallest QR version that fits the payload at medium error correction.
  for (uint8_t version = 5; version <= 15; version++) {
    std::vector<uint8_t> buf(qrcode_getBufferSize(version));
    QRCode qr;
    if (qrcode_initText(&qr, buf.data(), version, ECC_MEDIUM, payload.c_str()) != 0) continue;
    const int area = tft.width() - 60;
    const int scale = area / (qr.size + 4);
    const int side = scale * (qr.size + 4);
    const int x0 = (tft.width() - side) / 2 + 5, y0 = top;
    tft.fillRoundRect(x0, y0, side, side, 8, TFT_WHITE);
    for (uint8_t y = 0; y < qr.size; y++)
      for (uint8_t x = 0; x < qr.size; x++)
        if (qrcode_getModule(&qr, x, y)) tft.fillRect(x0 + (x + 2) * scale, y0 + (y + 2) * scale, scale, scale, TFT_BLACK);
    return;
  }
  tft.drawString("QR too long", 30, top + 60, 4);
}

static void render() {
  switch (state) {
    case State::Idle:
      led(0, 40, 0);
      drawHeader("Ready", TFT_GREEN);
      tft.setTextColor(CHALK, BLACK_PITCH);
      if (!pairingCode.empty()) {
        tft.drawString("Pair me in LineUp", 22, 90, 4);
        tft.setTextColor(DIM, BLACK_PITCH);
        tft.drawString(machineId.c_str(), 22, 130, 4);
        tft.setTextColor(VOLT, BLACK_PITCH);
        tft.drawString(pairingCode.c_str(), 22, 170, 7);
      } else {
        tft.drawString("Pick a drink", 22, 110, 4);
        tft.drawString("in LineUp", 22, 140, 4);
        tft.setTextColor(DIM, BLACK_PITCH);
        tft.drawString(("Pay with bKash or points. " + machineId).c_str(), 22, 200, 2);
      }
      break;
    case State::Showing:
      led(40, 25, 0);
      drawHeader("Waiting", TFT_ORANGE);
      tft.setTextColor(CHALK, BLACK_PITCH);
      tft.drawString("Scan with bKash", 22, 48, 4);
      drawQr(current.qr, 82);
      tft.setTextColor(VOLT, BLACK_PITCH);
      tft.drawString(("Tk " + std::to_string(current.amount)).c_str(), 22, tft.height() - 64, 4);
      tft.setTextColor(DIM, BLACK_PITCH);
      tft.drawString((current.label + ", slot " + current.slot).c_str(), 22, tft.height() - 30, 2);
      break;
    case State::Vending:
      led(30, 60, 0);
      drawHeader("Dropping", TFT_YELLOW);
      tft.setTextColor(CHALK, BLACK_PITCH);
      tft.drawString("Here it comes", 22, 120, 4);
      tft.setTextColor(DIM, BLACK_PITCH);
      tft.drawString(("Slot " + current.slot).c_str(), 22, 160, 4);
      break;
    case State::Fault:
      led(60, 0, 0);
      drawHeader("Out of order", TFT_RED);
      tft.setTextColor(CHALK, BLACK_PITCH);
      tft.drawString("Ask the desk", 22, 120, 4);
      tft.setTextColor(DIM, BLACK_PITCH);
      tft.drawString(faultNote.c_str(), 22, 160, 2);
      break;
  }
}

/* ---------- Events ---------- */

static NimBLECharacteristic *infoChar = nullptr;
static NimBLECharacteristic *eventChar = nullptr;
static volatile bool phoneConnected = false;

static void notifyFramed(NimBLECharacteristic *c, const std::string &json) {
  if (!c || !phoneConnected) return;
  for (const auto &f : lineup::toFrames(json, BLE_FRAME)) {
    c->setValue(reinterpret_cast<const uint8_t *>(f.data()), f.size());
    c->notify();
    delay(8);
  }
}

static void report(const char *type, const std::string &order, const std::string &note = "") {
  Event e;
  e.t = type;
  e.m = machineId;
  e.order = order;
  e.note = note;
  e.seq = ++eventSeq;
  prefs.putULong("seq", eventSeq);
  lineup::signEvent(machineKey, e);
  outbox.push_back(e);
  if (outbox.size() > 20) outbox.pop_front();
  // The phone at the machine carries it too, in case our own internet is down.
  notifyFramed(eventChar, lineup::eventJson(e));
}

static std::string infoJson() {
  JsonDocument doc;
  doc["v"] = 1;
  doc["id"] = machineId;
  doc["fw"] = LINEUP_FW;
  doc["nonce"] = nonce;
  doc["state"] = state == State::Idle ? "idle" : state == State::Showing ? "showing" : state == State::Vending ? "vending" : "fault";
  if (state == State::Showing || state == State::Vending) doc["order"] = current.order;
  doc["online"] = WiFi.status() == WL_CONNECTED;
  JsonArray slots = doc["slots"].to<JsonArray>();
  for (int i = 0; i < SLOT_COUNT; i++) {
    JsonObject s = slots.add<JsonObject>();
    s["s"] = SLOT_NAMES[i];
    s["n"] = stock[i];
  }
  std::string out;
  serializeJson(doc, out);
  return out;
}

static void publishInfo() {
  const std::string json = infoJson();
  if (infoChar) infoChar->setValue(json);
  notifyFramed(infoChar, json);
}

static void enter(State s) {
  state = s;
  stateSince = millis();
  render();
  publishInfo();
}

/* ---------- Dropping a drink ---------- */

static bool runCoil(int slot) {
  digitalWrite(SLOT_PINS[slot], HIGH);
  const unsigned long start = millis();
  bool dropped = false;
  while (millis() - start < VEND_TIMEOUT_MS) {
    if (digitalRead(DROP_PIN) == DROP_ACTIVE) {
      dropped = true;
      break;
    }
    delay(2);
  }
  // A little more turn so the next can sits ready at the edge.
  delay(dropped ? 120 : 0);
  digitalWrite(SLOT_PINS[slot], LOW);
  return dropped;
}

static void vend(const Command &c) {
  const int slot = slotIndex(c.slot);
  for (const auto &o : recent)
    if (o == c.order) return;  // already dropped: a retried ticket
  if (slot < 0) {
    report("failed", c.order, "Unknown slot " + c.slot);
    return;
  }
  current = c;
  enter(State::Vending);
  report("vending", c.order);
  const bool dropped = runCoil(slot);
  recent.push_back(c.order);
  if (recent.size() > 16) recent.pop_front();
  nonce = newNonce();  // this ticket can never be used again
  if (dropped) {
    if (stock[slot] > 0) stock[slot]--;
    saveStock(slot);
    report("dispensed", c.order);
    enter(State::Idle);
  } else {
    faultNote = "Coil " + c.slot + " jammed or empty";
    report("failed", c.order, faultNote);
    report("fault", "", faultNote);
    enter(State::Fault);
  }
}

/* ---------- Commands, from the server or a phone ---------- */

static void obey(const Command &c, const char *via) {
  if (c.t == "idle") return;
  if (!lineup::commandValid(machineId, machineKey, nonce, c)) {
    Serial.printf("[lineup] refused %s from %s: bad signature or stale nonce\n", c.t.c_str(), via);
    return;
  }
  Serial.printf("[lineup] %s %s from %s\n", c.t.c_str(), c.order.c_str(), via);
  if (state == State::Fault && c.t != "cancel") return;
  if (c.t == "show") {
    if (state == State::Vending) return;
    if (state == State::Showing && current.order == c.order) return;
    current = c;
    enter(State::Showing);
  } else if (c.t == "cancel") {
    if (state == State::Showing && current.order == c.order) enter(State::Idle);
  } else if (c.t == "vend") {
    if (state != State::Vending) vend(c);
  }
}

/* ---------- Bluetooth ---------- */

static QueueHandle_t bleInbox;
static lineup::Reassembler bleFrames;

class ServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer *s) override {
    phoneConnected = true;
    NimBLEDevice::startAdvertising();  // others can still see we're here
  }
  void onDisconnect(NimBLEServer *s) override { phoneConnected = s->getConnectedCount() > 1; }
};

class CommandCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic *c) override {
    const std::string v = c->getValue();
    std::string whole;
    if (bleFrames.push(reinterpret_cast<const uint8_t *>(v.data()), v.size(), whole)) {
      // Handle it on the main loop, not in the Bluetooth task.
      auto *msg = new std::string(whole);
      if (xQueueSend(bleInbox, &msg, 0) != pdTRUE) delete msg;
    }
  }
};

static void startBluetooth() {
  bleInbox = xQueueCreate(4, sizeof(std::string *));
  NimBLEDevice::init(machineId);
  NimBLEDevice::setMTU(185);
  NimBLEDevice::setPower(ESP_PWR_LVL_P3);
  NimBLEServer *srv = NimBLEDevice::createServer();
  srv->setCallbacks(new ServerCallbacks());
  NimBLEService *svc = srv->createService(BLE_SERVICE);
  infoChar = svc->createCharacteristic(BLE_INFO, NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic *cmd = svc->createCharacteristic(BLE_COMMAND, NIMBLE_PROPERTY::WRITE);
  cmd->setCallbacks(new CommandCallbacks());
  eventChar = svc->createCharacteristic(BLE_EVENT, NIMBLE_PROPERTY::NOTIFY);
  svc->start();
  NimBLEAdvertising *adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(BLE_SERVICE);
  adv->setName(machineId);
  adv->setScanResponse(true);
  adv->start();
  publishInfo();
}

/* ---------- Wi-Fi and the server ---------- */

static unsigned long lastPoll = 0;

static void startWifi() {
  if (wifiSsid.empty()) {
    Serial.println("[lineup] no Wi-Fi set: Bluetooth only. Type: wifi <ssid> <password>");
    return;
  }
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(wifiSsid.c_str(), wifiPass.c_str());
  configTime(0, 0, "pool.ntp.org", "time.google.com");
}

static void poll() {
  if (WiFi.status() != WL_CONNECTED) return;
  const time_t now = time(nullptr);
  if (now < 1700000000) return;  // no clock yet: the server would refuse us

  JsonDocument doc;
  doc["fw"] = LINEUP_FW;
  doc["nonce"] = nonce;
  JsonArray events = doc["events"].to<JsonArray>();
  for (const auto &e : outbox) {
    JsonDocument one;
    deserializeJson(one, lineup::eventJson(e));
    events.add(one);
  }
  std::string body;
  serializeJson(doc, body);
  const size_t sent = outbox.size();

  WiFiClientSecure tls;
#ifdef LINEUP_ROOT_CA
  tls.setCACert(LINEUP_ROOT_CA);
#else
  // Every command is signed with this machine's key, so a fake server can't
  // make it drop anything; TLS here only keeps the traffic private. Set
  // LINEUP_ROOT_CA for production.
  tls.setInsecure();
#endif
  HTTPClient http;
  http.setTimeout(5000);
  if (!http.begin(tls, (server + "/api/iot/poll").c_str())) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-lineup-machine", machineId.c_str());
  http.addHeader("x-lineup-ts", String((unsigned long)now));
  http.addHeader("x-lineup-sig", lineup::hmacHex(machineKey, lineup::canonicalPoll(machineId, (unsigned long)now, body)).c_str());
  const int code = http.POST(reinterpret_cast<uint8_t *>(const_cast<char *>(body.data())), body.size());
  if (code == 200) {
    // The server recorded what we sent: drop those from the outbox.
    for (size_t i = 0; i < sent && !outbox.empty(); i++) outbox.pop_front();
    Command c;
    if (lineup::parseCommand(http.getString().c_str(), c)) obey(c, "server");
  } else {
    Serial.printf("[lineup] poll failed: %d %s\n", code, http.getString().c_str());
  }
  http.end();
}

/* ---------- Serial console: provisioning at install time ---------- */

static void console() {
  if (!Serial.available()) return;
  const String line = Serial.readStringUntil('\n');
  const int sp = line.indexOf(' ');
  const String cmd = sp < 0 ? line : line.substring(0, sp);
  const String arg = sp < 0 ? "" : line.substring(sp + 1);
  if (cmd == "id") prefs.putString("id", arg.c_str());
  else if (cmd == "key") prefs.putString("key", arg.c_str());
  else if (cmd == "server") prefs.putString("server", arg.c_str());
  else if (cmd == "pair") prefs.putString("pair", arg.c_str());
  else if (cmd == "paired") prefs.remove("pair");
  else if (cmd == "stock") {
    const int sp2 = arg.indexOf(' ');
    const int i = slotIndex(arg.substring(0, sp2).c_str());
    if (i >= 0) {
      stock[i] = arg.substring(sp2 + 1).toInt();
      saveStock(i);
      publishInfo();
    }
    return;
  } else if (cmd == "wifi") {
    const int sp2 = arg.indexOf(' ');
    prefs.putString("ssid", arg.substring(0, sp2).c_str());
    prefs.putString("pass", sp2 < 0 ? "" : arg.substring(sp2 + 1).c_str());
  } else if (cmd == "clear") {
    faultNote = "";
    report("ok", "");
    enter(State::Idle);
    return;
  } else if (cmd == "info") {
    Serial.println(infoJson().c_str());
    return;
  } else {
    Serial.println("Commands: id <vm-...>, key <hex>, server <https://...>, wifi <ssid> <pass>, pair <6 digits>, paired, stock <slot> <n>, clear, info");
    return;
  }
  Serial.println("[lineup] saved. Restarting.");
  delay(200);
  ESP.restart();
}

/* ---------- Arduino ---------- */

void setup() {
  Serial.begin(115200);
  delay(200);
  for (int i = 0; i < SLOT_COUNT; i++) {
    pinMode(SLOT_PINS[i], OUTPUT);
    digitalWrite(SLOT_PINS[i], LOW);
  }
  pinMode(DROP_PIN, INPUT_PULLUP);
  loadSettings();
  nonce = newNonce();
  tft.init();
  tft.setRotation(0);
  lineup::selfTest();
  Serial.printf("[lineup] %s, firmware %s\n", machineId.c_str(), LINEUP_FW);
  enter(State::Idle);
  startBluetooth();
  startWifi();
}

void loop() {
  console();

  std::string *msg = nullptr;
  if (xQueueReceive(bleInbox, &msg, 0) == pdTRUE && msg) {
    Command c;
    if (lineup::parseCommand(*msg, c)) obey(c, "phone");
    delete msg;
  }

  // A QR nobody paid comes off the screen.
  if (state == State::Showing && millis() - stateSince > SHOW_TIMEOUT_MS) enter(State::Idle);

  const unsigned long every = state == State::Showing ? POLL_BUSY_MS : POLL_IDLE_MS;
  if (millis() - lastPoll > every) {
    lastPoll = millis();
    poll();
  }
  delay(5);
}
