#!/bin/sh
# Compiles the firmware's protocol code for this computer and runs its tests.
#   sh firmware/lineup-vend/test/native/run.sh
# Needs a C++17 compiler. Fetches the ArduinoJson single header (MIT) once.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
cache="${LINEUP_CACHE:-${TMPDIR:-/tmp}/lineup-firmware-test}"
mkdir -p "$cache"
if [ ! -f "$cache/ArduinoJson.h" ]; then
  curl -sSL -o "$cache/ArduinoJson.h" https://github.com/bblanchon/ArduinoJson/releases/download/v7.2.1/ArduinoJson-v7.2.1.h
fi
c++ -std=c++17 -Wall -Wno-unused-function -I "$here/shim" -I "$cache" "$here/../../src/protocol.cpp" "$here/test_protocol.cpp" -o "$cache/protocol-test"
"$cache/protocol-test"
