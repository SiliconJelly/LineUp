#include "protocol.h"

#include <ArduinoJson.h>
#include <mbedtls/md.h>

namespace lineup {

static std::string toHex(const uint8_t *bytes, size_t n) {
  static const char *digits = "0123456789abcdef";
  std::string out;
  out.reserve(n * 2);
  for (size_t i = 0; i < n; i++) {
    out.push_back(digits[bytes[i] >> 4]);
    out.push_back(digits[bytes[i] & 15]);
  }
  return out;
}

std::string hmacHex(const std::string &key, const std::string &text) {
  uint8_t mac[32];
  const mbedtls_md_info_t *md = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  mbedtls_md_hmac(md, reinterpret_cast<const unsigned char *>(key.data()), key.size(), reinterpret_cast<const unsigned char *>(text.data()), text.size(), mac);
  return toHex(mac, sizeof mac);
}

std::string sha256Hex(const std::string &text) {
  uint8_t out[32];
  const mbedtls_md_info_t *md = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  mbedtls_md(md, reinterpret_cast<const unsigned char *>(text.data()), text.size(), out);
  return toHex(out, sizeof out);
}

bool sameHex(const std::string &a, const std::string &b) {
  if (a.size() != b.size()) return false;
  uint8_t diff = 0;
  for (size_t i = 0; i < a.size(); i++) diff |= static_cast<uint8_t>(a[i] ^ b[i]);
  return diff == 0;
}

bool parseCommand(const std::string &json, Command &out) {
  JsonDocument doc;
  if (deserializeJson(doc, json)) return false;
  out = Command();
  out.t = doc["t"] | "";
  out.order = doc["order"] | "";
  out.qr = doc["qr"] | "";
  out.label = doc["label"] | "";
  out.slot = doc["slot"] | "";
  out.nonce = doc["nonce"] | "";
  out.sig = doc["sig"] | "";
  out.amount = doc["amount"] | 0L;
  return !out.t.empty();
}

std::string canonicalCommand(const std::string &machine, const Command &c) {
  if (c.t == "show") return "show|" + machine + "|" + c.order + "|" + std::to_string(c.amount) + "|" + c.slot + "|" + c.nonce + "|" + c.qr;
  if (c.t == "vend") return "vend|" + machine + "|" + c.order + "|" + c.slot + "|" + c.nonce;
  if (c.t == "cancel") return "cancel|" + machine + "|" + c.order + "|" + c.nonce;
  return "";
}

bool commandValid(const std::string &machine, const std::string &key, const std::string &nonce, const Command &c) {
  if (c.t != "show" && c.t != "vend" && c.t != "cancel") return false;
  // Bound to the nonce we're showing now: an old ticket can't be replayed.
  if (c.nonce != nonce || c.order.empty()) return false;
  return sameHex(hmacHex(key, canonicalCommand(machine, c)), c.sig);
}

std::string canonicalEvent(const Event &e) { return "event|" + e.m + "|" + e.t + "|" + e.order + "|" + e.note + "|" + std::to_string(e.seq); }

void signEvent(const std::string &key, Event &e) { e.sig = hmacHex(key, canonicalEvent(e)); }

std::string eventJson(const Event &e) {
  JsonDocument doc;
  doc["t"] = e.t;
  doc["m"] = e.m;
  if (!e.order.empty()) doc["order"] = e.order;
  if (!e.note.empty()) doc["note"] = e.note;
  doc["seq"] = e.seq;
  doc["sig"] = e.sig;
  std::string out;
  serializeJson(doc, out);
  return out;
}

std::string canonicalPoll(const std::string &machine, unsigned long ts, const std::string &body) { return "poll|" + machine + "|" + std::to_string(ts) + "|" + body; }

std::vector<std::string> toFrames(const std::string &text, size_t size) {
  std::vector<std::string> out;
  const size_t chunk = size > 1 ? size - 1 : 1;
  size_t count = (text.size() + chunk - 1) / chunk;
  if (count == 0) count = 1;
  if (count > 128) return out;
  for (size_t i = 0; i < count; i++) {
    std::string f;
    f.push_back(static_cast<char>((i == count - 1 ? 0x80 : 0) | i));
    f.append(text.substr(i * chunk, chunk));
    out.push_back(f);
  }
  return out;
}

bool Reassembler::push(const uint8_t *data, size_t len, std::string &out) {
  if (!len) return false;
  const int seq = data[0] & 0x7f;
  if (seq == 0) {
    parts_.clear();
    next_ = 0;
  }
  if (seq != next_) {
    parts_.clear();
    next_ = 0;
    return false;
  }
  parts_.append(reinterpret_cast<const char *>(data + 1), len - 1);
  next_++;
  if (!(data[0] & 0x80)) return false;
  out = parts_;
  parts_.clear();
  next_ = 0;
  return true;
}

bool selfTest() {
  // Vectors computed by the server's own code (src/iot/protocol.ts, webHmac)
  // and checked against Python's hmac module; see scripts/iot.test.mjs.
  const std::string id = "vm-kala";
  const std::string key = sha256Hex("lineup-dev:" + id);
  bool ok = key == "82fa9bc4aff37c0c7b4d35841eaec2eab5c2c724409f7a09a59d83812bc3f15d";
  Command show;
  show.t = "show";
  show.order = "ord-1";
  show.qr = "000201010212";
  show.amount = 310;
  show.slot = "A1";
  show.nonce = "a1b2c3d4e5f6";
  show.sig = "e5d1b7409e85b9a969a2770106467a89e5e2c765ad58a50a417d53621cb6ece0";
  ok = ok && commandValid(id, key, "a1b2c3d4e5f6", show);
  Command vend;
  vend.t = "vend";
  vend.order = "ord-1";
  vend.slot = "A1";
  vend.nonce = "a1b2c3d4e5f6";
  vend.sig = "a3417c14905879a6c51765a91e51d2e1e3f352995ff65b777ec96a6628128584";
  ok = ok && commandValid(id, key, "a1b2c3d4e5f6", vend);
  // The same ticket after the nonce rotates must fail.
  ok = ok && !commandValid(id, key, "ffffffffffff", vend);
  Event e;
  e.t = "dispensed";
  e.m = id;
  e.order = "ord-1";
  e.seq = 7;
  signEvent(key, e);
  ok = ok && e.sig == "0b6d6310f3d57fa5ade0232aec5e8b3feefb07af13e379fa12d6d463f71e9039";
  ok = ok && hmacHex(key, canonicalPoll(id, 1763280000UL, "{\"fw\":\"1.0.0\",\"nonce\":\"a1b2c3d4e5f6\"}")) == "22272f350f3e87fe32c9b428fc9bc2683bfceb427ce022518817c02f2251a72f";
  Reassembler r;
  std::string whole;
  bool got = false;
  for (const auto &f : toFrames(eventJson(e), 20)) got = r.push(reinterpret_cast<const uint8_t *>(f.data()), f.size(), whole);
  ok = ok && got && whole == eventJson(e);
  Serial.printf("[lineup] protocol self-test %s\n", ok ? "passed" : "FAILED");
  return ok;
}

}  // namespace lineup
