#pragma once
// The LineUp Vend Protocol, machine side. Mirrors src/iot/protocol.ts line for
// line: the same canonical strings, HMAC-SHA256 as lowercase hex, the same
// one-byte frame header over Bluetooth.

#include <Arduino.h>
#include <string>
#include <vector>

namespace lineup {

// HMAC-SHA256(key, text) as 64 lowercase hex characters. The key is used as
// its UTF-8 bytes, exactly as the server does with the stored secret string.
std::string hmacHex(const std::string &key, const std::string &text);

// Constant-time comparison of two hex strings.
bool sameHex(const std::string &a, const std::string &b);

// sha256(text) as hex: development keys are sha256("lineup-dev:<id>").
std::string sha256Hex(const std::string &text);

struct Command {
  std::string t;  // "show", "vend", "cancel" or "idle"
  std::string order;
  std::string qr;
  std::string label;
  std::string slot;
  std::string nonce;
  std::string sig;
  long amount = 0;
};

// Parses a command from JSON. Returns false when it isn't one.
bool parseCommand(const std::string &json, Command &out);

// The exact string the server signed for this command.
std::string canonicalCommand(const std::string &machine, const Command &c);

// True when the command is signed with this machine's key for this nonce.
bool commandValid(const std::string &machine, const std::string &key, const std::string &nonce, const Command &c);

struct Event {
  std::string t;  // "vending", "dispensed", "failed", "fault", "ok"
  std::string m;
  std::string order;
  std::string note;
  unsigned long seq = 0;
  std::string sig;
};

std::string canonicalEvent(const Event &e);
void signEvent(const std::string &key, Event &e);
std::string eventJson(const Event &e);

// "poll|<machine>|<ts>|<body>"
std::string canonicalPoll(const std::string &machine, unsigned long ts, const std::string &body);

// Splits a message into frames: one header byte (bit 7 on the last frame,
// bits 0-6 the sequence number) then up to size - 1 bytes.
std::vector<std::string> toFrames(const std::string &text, size_t size);

// Puts frames back together; returns true with the whole message on the last one.
class Reassembler {
 public:
  bool push(const uint8_t *data, size_t len, std::string &out);

 private:
  std::string parts_;
  int next_ = 0;
};

// Checks the vectors in src/iot/protocol.ts's tests. Prints and returns false on a mismatch.
bool selfTest();

}  // namespace lineup
