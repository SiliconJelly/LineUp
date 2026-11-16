// Just enough of Arduino.h to compile src/protocol.cpp on a computer.
#pragma once
#include <cstdint>
#include <cstdio>
#include <string>

struct HostSerial {
  template <typename... A>
  void printf(const char *f, A... a) { std::printf(f, a...); }
};
static HostSerial Serial;
