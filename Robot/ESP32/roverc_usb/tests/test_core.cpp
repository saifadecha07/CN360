// Host unit tests for the firmware core (no Arduino, no hardware).
//   make -C firmware/test test
#include <cstdio>
#include <cstdlib>
#include <map>
#include <string>
#include <vector>

#include <ArduinoJson.h>

#include "../src/rover_core.h"

using namespace rover;

static int failures = 0, checks = 0;
#define CHECK(cond)                                                              \
  do {                                                                           \
    ++checks;                                                                    \
    if (!(cond)) {                                                               \
      ++failures;                                                                \
      std::printf("  FAIL %s:%d  %s\n", __FILE__, __LINE__, #cond);              \
    }                                                                            \
  } while (0)

struct Harness {
  std::map<uint8_t, std::vector<std::string>> inbox;
  std::vector<uint8_t> kicked;
  Controller ctl;
  uint32_t now = 1000;

  explicit Harness(Settings s = Settings{})
      : ctl(s, [this](uint8_t c, const std::string& m) { inbox[c].push_back(m); },
            [this](uint8_t c) { kicked.push_back(c); }) {}

  void connect(uint8_t c) { ctl.clientConnected(c, now); }
  void send(uint8_t c, const std::string& m) { ctl.handleMessage(c, m.data(), m.size(), now); }
  void advance(uint32_t ms) { now += ms; ctl.tick(now); }
  // Last message of a given type received by a client, parsed.
  JsonDocument last(uint8_t c, const char* type) {
    JsonDocument d;
    auto& v = inbox[c];
    for (auto it = v.rbegin(); it != v.rend(); ++it) {
      JsonDocument tmp;
      deserializeJson(tmp, *it);
      if (std::string(tmp["type"] | "") == type) return tmp;
    }
    return d;
  }
  bool claim(uint8_t c, bool force = false) {
    send(c, force ? R"({"type":"claim","force":true})" : R"({"type":"claim"})");
    return last(c, "control")["granted"].as<bool>();
  }
  MotorRegisters regs() const { return ctl.registers(); }
};

static bool allZero(const MotorRegisters& r) { return r[0] == 0 && r[1] == 0 && r[2] == 0 && r[3] == 0; }

// Reference: the official library's M5_RoverC::setSpeed(x, y, z) register values.
static MotorRegisters officialSetSpeed(int x, int y, int z) {
  auto clamp = [](int v) { return v > 100 ? 100 : (v < -100 ? -100 : v); };
  if (z != 0) {
    x = int(x * (100 - std::abs(z)) / 100);
    y = int(y * (100 - std::abs(z)) / 100);
  }
  MotorRegisters b{};
  b[0] = clamp(y + x - z);
  b[1] = clamp(y - x + z);
  b[3] = clamp(y + x + z);
  b[2] = clamp(y - x - z);
  return b;
}

static void testBootsStopped() {
  std::puts("boots stopped");
  Harness h;
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(allZero(h.regs()));
  CHECK(h.ctl.lastStopReason() == StopReason::Boot);
}

static void testMixingMatchesOfficialLibrary() {
  std::puts("mixing matches official M5_RoverC::setSpeed with default wheel map");
  Settings s;
  s.speedLimit = 100;
  for (uint8_t v : {10, 37, 50, 100}) {
    CHECK(Controller::mix(s, Motion::Forward, v) == officialSetSpeed(0, v, 0));
    CHECK(Controller::mix(s, Motion::Backward, v) == officialSetSpeed(0, -v, 0));
    CHECK(Controller::mix(s, Motion::Right, v) == officialSetSpeed(v, 0, 0));
    CHECK(Controller::mix(s, Motion::Left, v) == officialSetSpeed(-v, 0, 0));
    CHECK(Controller::mix(s, Motion::RotateRight, v) == officialSetSpeed(0, 0, -v));
    CHECK(Controller::mix(s, Motion::RotateLeft, v) == officialSetSpeed(0, 0, v));
  }
}

static void testMixingConfig() {
  std::puts("wheel map, per-wheel sign and axis signs are applied");
  Settings s;
  s.speedLimit = 100;
  s.wheels = {{{3, 1}, {2, -1}, {1, 1}, {0, -1}}};  // FL on reg 3, FR reversed on reg 2, ...
  auto r = Controller::mix(s, Motion::Forward, 40);
  CHECK(r[3] == 40 && r[2] == -40 && r[1] == 40 && r[0] == -40);
  Settings t;
  t.speedLimit = 100;
  t.strafeSign = -1;
  CHECK(Controller::mix(t, Motion::Right, 30) == officialSetSpeed(-30, 0, 0));  // right now behaves like default left
  t.rotateSign = -1;
  CHECK(Controller::mix(t, Motion::RotateRight, 30) == officialSetSpeed(0, 0, 30));
}

static void testMoveRequiresControl() {
  std::puts("moving requires control; observers are rejected");
  Harness h;
  h.connect(1);
  h.connect(2);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  CHECK(std::string(h.last(1, "error")["code"] | "") == "not_controller");
  CHECK(allZero(h.regs()));
  CHECK(h.claim(1));
  CHECK(!h.claim(2));
  CHECK(std::string(h.last(2, "control")["reason"] | "") == "in_use");
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  CHECK(h.ctl.motion() == Motion::Forward);
  CHECK(h.regs()[0] == 30);
  h.send(2, R"({"type":"move","direction":"left","speed":30})");
  CHECK(h.ctl.motion() == Motion::Forward);  // observer can't change motion
  CHECK(std::string(h.last(2, "error")["code"] | "") == "not_controller");
}

static void testAnyoneCanStop() {
  std::puts("any client can stop; the controller keeps control");
  Harness h;
  h.connect(1);
  h.connect(2);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"right","speed":40})");
  h.send(2, R"({"type":"stop"})");
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(allZero(h.regs()));
  CHECK(h.ctl.lastStopReason() == StopReason::User);
  CHECK(h.ctl.controller() == 1);
}

static void testSpeedClamp() {
  std::puts("speed is clamped to the firmware limit; invalid speeds stop");
  Settings s;
  s.speedLimit = 40;
  Harness h(s);
  h.connect(1);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"forward","speed":100})");
  CHECK(h.ctl.speed() == 40);
  CHECK(h.regs()[0] == 40);
  h.send(1, R"({"type":"move","direction":"forward","speed":1e9})");
  CHECK(h.ctl.speed() == 40);
  h.send(1, R"({"type":"move","direction":"forward","speed":25.9})");
  CHECK(h.ctl.speed() == 25);
  h.send(1, R"({"type":"move","direction":"forward","speed":-5})");
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(std::string(h.last(1, "error")["code"] | "") == "invalid_speed");
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.send(1, R"({"type":"move","direction":"forward","speed":"fast"})");
  CHECK(h.ctl.motion() == Motion::Stopped);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.send(1, R"({"type":"move","direction":"forward"})");
  CHECK(h.ctl.motion() == Motion::Stopped);
  h.send(1, R"({"type":"move","direction":"forward","speed":0})");
  CHECK(h.ctl.motion() == Motion::Stopped);
  // The settings themselves are clamped too.
  Settings big;
  big.speedLimit = 250;
  Harness h2(big);
  CHECK(h2.ctl.settings().speedLimit == 100);
}

static void testInvalidCommandsStopController() {
  std::puts("invalid commands from the controller stop the robot");
  const char* bad[] = {
      "not json",
      "[1,2,3]",
      R"({"direction":"forward"})",
      R"({"type":42})",
      R"({"type":"fly"})",
      R"({"type":"move","direction":"up","speed":30})",
      R"({"type":"move","direction":7,"speed":30})",
      R"({"type":"move","direction":"forward","speed":null})",
      R"({"type":"move","direction":"forward","speed":30)",  // truncated
  };
  for (const char* m : bad) {
    Harness h;
    h.connect(1);
    h.claim(1);
    h.send(1, R"({"type":"move","direction":"forward","speed":30})");
    CHECK(h.ctl.motion() == Motion::Forward);
    h.send(1, m);
    CHECK(h.ctl.motion() == Motion::Stopped);
    CHECK(h.ctl.lastStopReason() == StopReason::InvalidCommand);
    CHECK(!h.last(1, "error").isNull());
  }
  // Oversized message
  Harness h;
  h.connect(1);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.send(1, std::string(300, ' '));
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(std::string(h.last(1, "error")["code"] | "") == "too_long");
}

static void testObserverGarbageDoesNotStop() {
  std::puts("garbage from an observer is rejected without stopping the driver");
  Harness h;
  h.connect(1);
  h.connect(2);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.send(2, "garbage");
  CHECK(h.ctl.motion() == Motion::Forward);
  CHECK(std::string(h.last(2, "error")["code"] | "") == "invalid_json");
}

static void testWatchdog() {
  std::puts("watchdog stops when move commands stop arriving");
  Settings s;
  s.commandTimeoutMs = 300;
  Harness h(s);
  h.connect(1);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"backward","speed":30})");
  for (int i = 0; i < 10; ++i) {  // refreshed every 100 ms: keeps moving
    h.advance(100);
    h.send(1, R"({"type":"move","direction":"backward","speed":30})");
  }
  CHECK(h.ctl.motion() == Motion::Backward);
  h.advance(300);
  CHECK(h.ctl.motion() == Motion::Backward);  // exactly at the limit
  h.advance(1);
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(h.ctl.lastStopReason() == StopReason::Timeout);
  CHECK(allZero(h.regs()));
  CHECK(h.ctl.controller() == 1);  // timeout keeps control
}

static void testWatchdogAcrossMillisWrap() {
  std::puts("watchdog survives millis() wrap-around");
  Settings s;
  s.commandTimeoutMs = 300;
  Harness h(s);
  h.now = 0xFFFFFF00u;
  h.connect(1);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.advance(200);  // wraps past 0
  CHECK(h.ctl.motion() == Motion::Forward);
  h.advance(200);
  CHECK(h.ctl.motion() == Motion::Stopped);
}

static void testTickEarlierThanMessage() {
  std::puts("tick() with a timestamp slightly before the last move does not stop (field bug 2026-10-19)");
  // The firmware read millis() at the top of loop(), then ws.loop() stamped the move
  // with a later millis(); unsigned now - lastMoveAt wrapped and the watchdog fired at once.
  Settings s;
  s.commandTimeoutMs = 400;
  Harness h(s);
  h.connect(1);
  h.claim(1);
  h.now = 5000;
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.ctl.tick(4998);  // loop's `now` from before the message
  CHECK(h.ctl.motion() == Motion::Forward);
  h.ctl.tick(5400);
  CHECK(h.ctl.motion() == Motion::Forward);
  h.ctl.tick(5401);
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(h.ctl.lastStopReason() == StopReason::Timeout);
}

static void testDisconnectStops() {
  std::puts("controller disconnect stops and frees control; reconnect does not move");
  Harness h;
  h.connect(1);
  h.connect(2);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"rotate_left","speed":30})");
  h.ctl.clientDisconnected(1, h.now);
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(h.ctl.lastStopReason() == StopReason::Disconnect);
  CHECK(h.ctl.controller() == kNoClient);
  h.connect(1);  // same tab reconnects
  h.advance(10);
  CHECK(allZero(h.regs()));
  CHECK(!h.last(1, "status")["controller"].as<bool>());
  CHECK(h.claim(2));  // someone else may now take control
  // Observer disconnect does not affect the driver
  h.send(2, R"({"type":"move","direction":"forward","speed":30})");
  h.ctl.clientDisconnected(1, h.now);
  CHECK(h.ctl.motion() == Motion::Forward);
}

static void testTakeoverAndRelease() {
  std::puts("forced takeover stops first; release stops");
  Harness h;
  h.connect(1);
  h.connect(2);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  CHECK(h.claim(2, true));
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(h.ctl.lastStopReason() == StopReason::Takeover);
  CHECK(std::string(h.last(1, "control")["reason"] | "") == "taken_over");
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  CHECK(h.ctl.motion() == Motion::Stopped);
  h.send(2, R"({"type":"move","direction":"left","speed":30})");
  h.send(2, R"({"type":"release"})");
  CHECK(h.ctl.motion() == Motion::Stopped);
  CHECK(h.ctl.controller() == kNoClient);
}

static void testControlKey() {
  std::puts("control key, when configured, is required to claim");
  Settings s;
  s.controlKey = "s3cret";
  Harness h(s);
  h.connect(1);
  h.send(1, R"({"type":"claim"})");
  CHECK(!h.last(1, "control")["granted"].as<bool>());
  h.send(1, R"({"type":"claim","key":"s3crex"})");
  CHECK(std::string(h.last(1, "control")["reason"] | "") == "bad_key");
  h.send(1, R"({"type":"claim","key":"s3cret"})");
  CHECK(h.last(1, "control")["granted"].as<bool>());
  CHECK(h.last(1, "hello")["controlKeyRequired"].as<bool>());
}

static void testClientLimitAndRate() {
  std::puts("client limit and message rate limit");
  Settings s;
  s.maxClients = 2;
  s.maxMessagesPerSecond = 5;
  Harness h(s);
  h.connect(1);
  h.connect(2);
  h.connect(3);
  CHECK(h.kicked.size() == 1 && h.kicked[0] == 3);
  CHECK(h.ctl.clientCount() == 2);
  h.claim(1);  // 1 message
  for (int i = 0; i < 10; ++i) h.send(1, R"({"type":"ping","id":1})");
  CHECK(std::string(h.last(1, "error")["code"] | "") == "rate_limited");
  h.advance(1000);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  CHECK(h.ctl.motion() == Motion::Forward);  // new window
}

static void testLocalStops() {
  std::puts("button / Wi-Fi loss / motor test stop the robot");
  Harness h;
  h.connect(1);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.ctl.forceStop(StopReason::Button, h.now);
  CHECK(h.ctl.motion() == Motion::Stopped && h.ctl.lastStopReason() == StopReason::Button);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  h.ctl.forceStop(StopReason::WifiLost, h.now);
  CHECK(allZero(h.regs()));
  h.ctl.setHardware({true, true});
  h.ctl.forceStop(StopReason::MotorTest, h.now);
  CHECK(h.ctl.controller() == kNoClient);
  h.claim(1);
  h.send(1, R"({"type":"move","direction":"forward","speed":30})");
  CHECK(allZero(h.regs()));
  CHECK(std::string(h.last(1, "error")["code"] | "") == "motor_test_active");
}

static void testStatusAndHello() {
  std::puts("hello + status contents; no secrets");
  Settings s;
  s.controlKey = "s3cret";
  Harness h(s);
  NetworkInfo n;
  n.wifiConnected = true;
  n.mode = "sta";
  n.ip = "192.168.1.77";
  n.rssi = -60;
  h.ctl.setNetwork(n);
  h.ctl.setHardware({true, false});
  h.connect(1);
  h.advance(1);
  auto hello = h.last(1, "hello");
  CHECK(hello["protocol"].as<int>() == 1);
  CHECK(hello["speedLimit"].as<int>() == 50);
  CHECK(hello["directions"].size() == 6);
  auto st = h.last(1, "status");
  CHECK(st["wifiConnected"].as<bool>());
  CHECK(std::string(st["ip"] | "") == "192.168.1.77");
  CHECK(st["i2cOk"].as<bool>());
  CHECK(std::string(st["motion"] | "") == "stopped");
  CHECK(std::string(st["lastStopReason"] | "") == "boot");
  for (auto& m : h.inbox[1]) CHECK(m.find("s3cret") == std::string::npos);
  h.send(1, R"({"type":"ping","id":4242})");
  CHECK(h.last(1, "pong")["id"].as<uint32_t>() == 4242);
  // Periodic status at 1 Hz
  size_t before = h.inbox[1].size();
  h.advance(1000);
  CHECK(h.inbox[1].size() == before + 1);
}

static void testOrigin() {
  std::puts("origin check");
  const std::string ip = "192.168.4.1";
  CHECK(originAllowed("", ip, ""));
  CHECK(originAllowed("http://192.168.4.1", ip, ""));
  CHECK(originAllowed("http://192.168.1.50:8000", ip, ""));
  CHECK(originAllowed("http://10.0.0.5", ip, ""));
  CHECK(originAllowed("http://172.20.1.1:3000", ip, ""));
  CHECK(originAllowed("http://localhost:5500", ip, ""));
  CHECK(originAllowed("http://127.0.0.1:8080", ip, ""));
  CHECK(originAllowed("http://roverc.local", ip, ""));
  CHECK(originAllowed("http://[::1]:8000", ip, ""));
  CHECK(!originAllowed("https://evil.example", ip, ""));
  CHECK(!originAllowed("http://8.8.8.8", ip, ""));
  CHECK(!originAllowed("http://172.32.0.1", ip, ""));
  CHECK(!originAllowed("http://192.168.1.50.evil.example", ip, ""));
  CHECK(!originAllowed("null", ip, ""));
  CHECK(!originAllowed("file://", ip, ""));
  CHECK(originAllowed("https://rover.example.com", ip, "https://other.example, https://rover.example.com"));
  CHECK(!originAllowed("https://rover.example.com.evil", ip, "https://rover.example.com"));
}

void testUsbWheels() {
  Harness h;
  h.connect(254);
  h.send(254, R"({"type":"claim"})");
  h.send(254, R"({"type":"wheels","values":[-127,127,-127,127]})");
  CHECK(h.ctl.registers() == (MotorRegisters{50,-50,50,-50}));
  h.connect(0);
  h.send(0, R"({"type":"move","direction":"backward","speed":30})");
  CHECK(h.ctl.registers() == (MotorRegisters{50,-50,50,-50}));
  h.advance(401);
  CHECK(h.ctl.registers() == (MotorRegisters{0,0,0,0}));
  h.send(254, R"({"type":"wheels","values":[127,-127,127,-127]})");
  h.send(254, R"({"type":"wheels","values":[999,0,0,0]})");
  CHECK(h.ctl.registers() == (MotorRegisters{0,0,0,0}));
  h.send(254, R"({"type":"wheels","values":[127,-127,127,-127]})");
  h.send(0, R"({"type":"stop"})");
  CHECK(h.ctl.registers() == (MotorRegisters{0,0,0,0}));
}

int main() {
  testUsbWheels();
  testBootsStopped();
  testMixingMatchesOfficialLibrary();
  testMixingConfig();
  testMoveRequiresControl();
  testAnyoneCanStop();
  testSpeedClamp();
  testInvalidCommandsStopController();
  testObserverGarbageDoesNotStop();
  testWatchdog();
  testWatchdogAcrossMillisWrap();
  testTickEarlierThanMessage();
  testDisconnectStops();
  testTakeoverAndRelease();
  testControlKey();
  testClientLimitAndRate();
  testLocalStops();
  testStatusAndHello();
  testOrigin();
  std::printf("\n%d/%d checks passed\n", checks - failures, checks);
  return failures ? 1 : 0;
}
