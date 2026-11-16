// Runs the firmware's own protocol code (src/protocol.cpp, unchanged) on a
// computer against the server's vectors. See run.sh.
#include <cstdio>

#include "../../src/protocol.h"

static int failures = 0;
static void check(const char *name, bool ok) {
  std::printf("%s %s\n", ok ? "✓" : "✗", name);
  if (!ok) failures++;
}

int main() {
  check("boot self-test: keys, show, vend, replay, event, poll, frames", lineup::selfTest());

  const std::string id = "vm-kala";
  const std::string key = lineup::sha256Hex("lineup-dev:" + id);
  lineup::Command c;
  check("parses a show command from JSON",
        lineup::parseCommand(R"({"t":"show","order":"ord-1","qr":"000201010212","amount":310,"label":"Energy drink","slot":"A1","nonce":"a1b2c3d4e5f6","sig":"e5d1b7409e85b9a969a2770106467a89e5e2c765ad58a50a417d53621cb6ece0"})", c) &&
            c.amount == 310 && c.slot == "A1");
  check("accepts it for the current nonce", lineup::commandValid(id, key, "a1b2c3d4e5f6", c));
  lineup::Command thief = c;
  thief.qr = "000201010212THIEF";
  check("refuses a swapped QR", !lineup::commandValid(id, key, "a1b2c3d4e5f6", thief));
  lineup::Command cheap = c;
  cheap.amount = 1;
  check("refuses a changed amount", !lineup::commandValid(id, key, "a1b2c3d4e5f6", cheap));
  check("refuses another machine's key", !lineup::commandValid(id, lineup::sha256Hex("lineup-dev:vm-dhan"), "a1b2c3d4e5f6", c));
  check("refuses junk", !lineup::parseCommand("not json", c));

  lineup::Reassembler r;
  std::string out;
  const auto frames = lineup::toFrames(std::string(500, 'x'), 20);
  bool done = false;
  for (const auto &f : frames) done = r.push(reinterpret_cast<const uint8_t *>(f.data()), f.size(), out);
  check("reassembles a 500-byte message from 20-byte frames", done && out.size() == 500 && frames.size() == 27);

  std::printf("\n%d failed\n", failures);
  return failures ? 1 : 0;
}
