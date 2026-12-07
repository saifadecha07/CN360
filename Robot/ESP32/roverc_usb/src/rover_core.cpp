#include "rover_core.h"

#include <ArduinoJson.h>

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace rover {

namespace {

struct MotionName {
  Motion motion;
  const char* name;
};

constexpr MotionName kMotions[] = {
    {Motion::Forward, "forward"},          {Motion::Backward, "backward"},
    {Motion::Left, "left"},                {Motion::Right, "right"},
    {Motion::RotateLeft, "rotate_left"},   {Motion::RotateRight, "rotate_right"},
};

// Signed age: correct across millis() wrap-around, and a message stamped slightly
// *after* the caller's `now` (the firmware reads millis() at the top of loop() and
// then handles WebSocket events) counts as fresh instead of ~49 days old.
int32_t ageMs(uint32_t now, uint32_t then) { return static_cast<int32_t>(now - then); }

int clamp100(int v) { return v > 100 ? 100 : (v < -100 ? -100 : v); }

// Constant-time comparison so the control key can't be guessed byte by byte from timing.
bool equalKeys(const std::string& a, const char* b) {
  size_t lb = b ? std::strlen(b) : 0;
  unsigned diff = a.size() ^ lb;
  for (size_t i = 0; i < a.size(); ++i) diff |= static_cast<unsigned char>(a[i]) ^ static_cast<unsigned char>(i < lb ? b[i] : 0);
  return diff == 0;
}

std::string toJson(const JsonDocument& doc) {
  std::string out;
  serializeJson(doc, out);
  return out;
}

}  // namespace

const char* motionName(Motion m) {
  if (m == Motion::Stopped) return "stopped";
  for (const auto& e : kMotions)
    if (e.motion == m) return e.name;
  return "stopped";
}

const char* stopReasonName(StopReason r) {
  switch (r) {
    case StopReason::Boot: return "boot";
    case StopReason::User: return "user";
    case StopReason::Released: return "released";
    case StopReason::Timeout: return "timeout";
    case StopReason::Disconnect: return "disconnect";
    case StopReason::InvalidCommand: return "invalid_command";
    case StopReason::Takeover: return "takeover";
    case StopReason::Button: return "button";
    case StopReason::WifiLost: return "wifi_lost";
    case StopReason::MotorTest: return "motor_test";
  }
  return "unknown";
}

bool Controller::parseMotion(const char* s, Motion* out) {
  if (!s) return false;
  for (const auto& e : kMotions) {
    if (std::strcmp(s, e.name) == 0) {
      *out = e.motion;
      return true;
    }
  }
  return false;
}

// Mecanum mixing. f = forward, s = strafe right, r = rotate right (clockwise from above).
// With the default wheel map this is exactly the official M5_RoverC::setSpeed(x, y, z)
// with x = s, y = f, z = -r (docs/hardware-setup.md explains the derivation).
MotorRegisters Controller::mix(const Settings& st, Motion m, uint8_t speed) {
  int f = 0, s = 0, r = 0;
  switch (m) {
    case Motion::Forward: f = 1; break;
    case Motion::Backward: f = -1; break;
    case Motion::Right: s = 1; break;
    case Motion::Left: s = -1; break;
    case Motion::RotateRight: r = 1; break;
    case Motion::RotateLeft: r = -1; break;
    case Motion::Stopped: break;
  }
  s *= st.strafeSign;
  r *= st.rotateSign;
  const int wheel[4] = {f + s + r, f - s - r, f - s + r, f + s - r};  // FL, FR, RL, RR
  const int limited = speed > st.speedLimit ? st.speedLimit : speed;
  MotorRegisters regs{0, 0, 0, 0};
  for (int i = 0; i < 4; ++i) {
    const Wheel& w = st.wheels[i];
    if (w.reg < 4) regs[w.reg] = static_cast<int8_t>(clamp100(wheel[i] * w.sign * limited));
  }
  return regs;
}

Controller::Controller(const Settings& settings, Sender send, Kicker kick)
    : settings_(settings), send_(std::move(send)), kick_(std::move(kick)) {
  if (settings_.speedLimit < 1) settings_.speedLimit = 1;
  if (settings_.speedLimit > 100) settings_.speedLimit = 100;
  if (settings_.maxClients < 1) settings_.maxClients = 1;
  if (settings_.maxClients > clients_.size()) settings_.maxClients = clients_.size();
}

Controller::Client* Controller::find(uint8_t id) {
  for (auto& c : clients_)
    if (c.used && c.id == id) return &c;
  return nullptr;
}

size_t Controller::clientCount() const {
  size_t n = 0;
  for (const auto& c : clients_) n += c.used;
  return n;
}

MotorRegisters Controller::registers() const {
  if (motion_ == Motion::Stopped || hw_.motorTest) return {0, 0, 0, 0};
  if (usbDrive_) return usbWheels_;
  return mix(settings_, motion_, speed_);
}

void Controller::setNetwork(const NetworkInfo& net) {
  if (net.wifiConnected != net_.wifiConnected || net.ip != net_.ip || std::strcmp(net.mode, net_.mode) != 0) statusDirty_ = true;
  net_ = net;
}

void Controller::setHardware(const HardwareInfo& hw) {
  if (hw.i2cOk != hw_.i2cOk || hw.motorTest != hw_.motorTest) statusDirty_ = true;
  hw_ = hw;
}

void Controller::stop(StopReason reason, uint32_t now) {
  (void)now;
  if (motion_ != Motion::Stopped || lastStop_ != reason) statusDirty_ = true;
  usbDrive_ = false;
  motion_ = Motion::Stopped;
  speed_ = 0;
  lastStop_ = reason;
}

void Controller::forceStop(StopReason reason, uint32_t now) {
  stop(reason, now);
  if (reason == StopReason::MotorTest && controller_ != kNoClient) {
    sendControl(controller_, false, "motor_test");
    controller_ = kNoClient;
    statusDirty_ = true;
  }
}

void Controller::clientConnected(uint8_t id, uint32_t now) {
  if (find(id)) return;
  if (clientCount() >= settings_.maxClients) {
    JsonDocument doc;
    doc["type"] = "error";
    doc["code"] = "too_many_clients";
    doc["message"] = "Too many clients are connected to the robot.";
    send_(id, toJson(doc));
    if (kick_) kick_(id);
    return;
  }
  for (auto& c : clients_) {
    if (!c.used) {
      c = Client{};
      c.used = true;
      c.id = id;
      c.windowStart = now;
      break;
    }
  }
  sendHello(id);
  statusDirty_ = true;
}

void Controller::clientDisconnected(uint8_t id, uint32_t now) {
  Client* c = find(id);
  if (!c) return;
  c->used = false;
  if (controller_ == id) {
    // The safety-critical case: whoever was driving is gone.
    controller_ = kNoClient;
    stop(StopReason::Disconnect, now);
  }
  statusDirty_ = true;
}

bool Controller::rateLimited(Client& c, uint32_t now) {
  if (ageMs(now, c.windowStart) >= 1000 || ageMs(now, c.windowStart) < 0) {
    c.windowStart = now;
    c.windowCount = 0;
    c.rateNotified = false;
  }
  if (++c.windowCount <= settings_.maxMessagesPerSecond) return false;
  if (!c.rateNotified) {
    c.rateNotified = true;
    sendError(c.id, "rate_limited", "Too many messages; some were ignored.");
  }
  return true;
}

void Controller::rejectFromController(uint8_t client, const char* code, const char* message, uint32_t now) {
  sendError(client, code, message);
  // An invalid command from the driver means its intent is unknown: stop.
  // Invalid input from an observer can't move the robot anyway, so it is only rejected.
  if (client == controller_) stop(StopReason::InvalidCommand, now);
}

void Controller::handleMessage(uint8_t id, const char* data, size_t len, uint32_t now) {
  Client* c = find(id);
  if (!c) return;
  if (rateLimited(*c, now)) return;
  if (len > kMaxMessageBytes) {
    rejectFromController(id, "too_long", "Message is larger than 256 bytes.", now);
    return;
  }

  JsonDocument doc;
  if (deserializeJson(doc, data, len) != DeserializationError::Ok || !doc.is<JsonObject>()) {
    rejectFromController(id, "invalid_json", "Message must be a JSON object.", now);
    return;
  }
  const char* type = doc["type"].is<const char*>() ? doc["type"].as<const char*>() : nullptr;
  if (!type) {
    rejectFromController(id, "invalid_message", "Missing string field \"type\".", now);
    return;
  }

  if (std::strcmp(type, "stop") == 0) {
    // Anyone may stop the robot, controller or not.
    stop(StopReason::User, now);
    return;
  }

  if (std::strcmp(type, "wheels") == 0 && id == 254) {
    if (id != controller_ || hw_.motorTest) {
      rejectFromController(id, "not_controller", "USB control is not granted.", now);
      return;
    }
    JsonArray values = doc["values"].as<JsonArray>();
    if (values.size() != 4) {
      rejectFromController(id, "invalid_wheels", "Four integer wheel speeds required.", now);
      return;
    }
    MotorRegisters wanted;
    int peak = 0;
    for (size_t i = 0; i < 4; ++i) {
      if (!values[i].is<int>() || values[i].as<int>() < -127 || values[i].as<int>() > 127) {
        rejectFromController(id, "invalid_wheels", "Wheel speeds must be -127..127.", now);
        return;
      }
      int v = values[i].as<int>();
      if (std::abs(v) > peak) peak = std::abs(v);
      wanted[i] = v;
    }
    if (peak == 0) {
      stop(StopReason::User, now);
    } else {
      // Decode the Pi's Protocol-v1 mixer, then apply this board's calibrated
      // wheel map and axis signs, matching the existing Wi-Fi controls.
      const double f = (wanted[0] + wanted[1] + wanted[2] + wanted[3]) / 4.0;
      const double s = (wanted[0] - wanted[1] - wanted[2] + wanted[3]) / 4.0 * settings_.strafeSign;
      const double r = (-wanted[0] + wanted[1] - wanted[2] + wanted[3]) / 4.0 * settings_.rotateSign;
      const double physical[4] = {f+s+r, f-s-r, f-s+r, f+s-r};
      usbWheels_ = {0, 0, 0, 0};
      for (size_t i = 0; i < 4; ++i) {
        const Wheel& wheel = settings_.wheels[i];
        const int value = physical[i] * wheel.sign * settings_.speedLimit / 127;
        if (wheel.reg < 4) usbWheels_[wheel.reg] = static_cast<int8_t>(
            std::max(-static_cast<int>(settings_.speedLimit), std::min(static_cast<int>(settings_.speedLimit), value)));
      }
      usbDrive_ = true;
      motion_ = Motion::Forward;
      speed_ = peak * settings_.speedLimit / 127;
      lastMoveAt_ = now;
    }
    return;
  }

  if (std::strcmp(type, "move") == 0) {
    if (id != controller_) {
      sendError(id, "not_controller",
                controller_ == kNoClient ? "Take control before moving the robot." : "Another client is controlling the robot.");
      return;
    }
    if (hw_.motorTest) {
      rejectFromController(id, "motor_test_active", "The robot is in motor test mode.", now);
      return;
    }
    Motion m;
    if (!doc["direction"].is<const char*>() || !parseMotion(doc["direction"].as<const char*>(), &m)) {
      rejectFromController(id, "invalid_direction",
                           "direction must be forward, backward, left, right, rotate_left or rotate_right.", now);
      return;
    }
    JsonVariant sp = doc["speed"];
    if (!(sp.is<int>() || sp.is<double>())) {
      rejectFromController(id, "invalid_speed", "speed must be a number from 0 to 100.", now);
      return;
    }
    const double requested = sp.as<double>();
    if (!std::isfinite(requested) || requested < 0) {
      rejectFromController(id, "invalid_speed", "speed must be a number from 0 to 100.", now);
      return;
    }
    // Clamp, never trust the client: the firmware limit always wins.
    const uint8_t applied = requested >= settings_.speedLimit ? settings_.speedLimit : static_cast<uint8_t>(requested);
    if (applied == 0) {
      stop(StopReason::User, now);
      return;
    }
    if (m != motion_ || applied != speed_) statusDirty_ = true;
    usbDrive_ = false;
    motion_ = m;
    speed_ = applied;
    lastMoveAt_ = now;
    return;
  }

  if (std::strcmp(type, "claim") == 0) {
    if (!settings_.controlKey.empty() && !equalKeys(settings_.controlKey, doc["key"].as<const char*>())) {
      sendControl(id, false, "bad_key");
      return;
    }
    if (controller_ == kNoClient || controller_ == id) {
      controller_ = id;
      sendControl(id, true, "granted");
    } else if (doc["force"].as<bool>()) {
      const uint8_t previous = controller_;
      stop(StopReason::Takeover, now);
      controller_ = id;
      sendControl(previous, false, "taken_over");
      sendControl(id, true, "granted");
    } else {
      sendControl(id, false, "in_use");
    }
    statusDirty_ = true;
    return;
  }

  if (std::strcmp(type, "release") == 0) {
    if (id != controller_) {
      sendError(id, "not_controller", "You are not controlling the robot.");
      return;
    }
    stop(StopReason::Released, now);
    controller_ = kNoClient;
    sendControl(id, false, "released");
    statusDirty_ = true;
    return;
  }

  if (std::strcmp(type, "ping") == 0) {
    JsonDocument out;
    out["type"] = "pong";
    if (doc["id"].is<uint32_t>()) out["id"] = doc["id"].as<uint32_t>();
    send_(id, toJson(out));
    return;
  }

  if (std::strcmp(type, "status") == 0) {
    send_(id, statusJson(id));
    return;
  }

  rejectFromController(id, "unknown_type", "Unknown message type.", now);
}

void Controller::tick(uint32_t now) {
  if (motion_ != Motion::Stopped && ageMs(now, lastMoveAt_) > static_cast<int32_t>(settings_.commandTimeoutMs)) {
    stop(StopReason::Timeout, now);
  }
  if (statusDirty_ || ageMs(now, lastStatusAt_) >= 1000) {
    lastStatusAt_ = now;
    statusDirty_ = false;
    broadcastStatus();
  }
}

void Controller::sendError(uint8_t client, const char* code, const char* message) {
  JsonDocument doc;
  doc["type"] = "error";
  doc["code"] = code;
  doc["message"] = message;
  send_(client, toJson(doc));
}

void Controller::sendControl(uint8_t client, bool granted, const char* reason) {
  JsonDocument doc;
  doc["type"] = "control";
  doc["granted"] = granted;
  doc["reason"] = reason;
  send_(client, toJson(doc));
}

void Controller::sendHello(uint8_t client) {
  JsonDocument doc;
  doc["type"] = "hello";
  doc["protocol"] = kProtocolVersion;
  doc["robot"] = "M5Stack RoverC (K036)";
  doc["clientId"] = client;
  doc["speedLimit"] = settings_.speedLimit;
  doc["commandTimeoutMs"] = settings_.commandTimeoutMs;
  doc["controlKeyRequired"] = !settings_.controlKey.empty();
  JsonArray dirs = doc["directions"].to<JsonArray>();
  for (const auto& e : kMotions) dirs.add(e.name);
  send_(client, toJson(doc));
}

std::string Controller::statusJson(uint8_t forClient) const {
  JsonDocument doc;
  doc["type"] = "status";
  doc["connected"] = true;
  doc["wifiConnected"] = net_.wifiConnected;
  doc["mode"] = net_.mode;
  doc["ip"] = net_.ip;
  if (std::strcmp(net_.mode, "sta") == 0) doc["rssi"] = net_.rssi;
  doc["motion"] = motionName(motion_);
  doc["speed"] = speed_;
  doc["speedLimit"] = settings_.speedLimit;
  doc["commandTimeoutMs"] = settings_.commandTimeoutMs;
  doc["controller"] = forClient == controller_;
  doc["controllerPresent"] = controller_ != kNoClient;
  doc["clients"] = clientCount();
  doc["i2cOk"] = hw_.i2cOk;
  doc["motorTest"] = hw_.motorTest;
  doc["lastStopReason"] = stopReasonName(lastStop_);
  return toJson(doc);
}

void Controller::broadcastStatus() {
  for (const auto& c : clients_)
    if (c.used) send_(c.id, statusJson(c.id));
}

// ─── Origin check ────────────────────────────────────────────────────────────

namespace {

bool privateIpv4(const std::string& host) {
  unsigned a, b, c, d;
  char tail;
  if (std::sscanf(host.c_str(), "%u.%u.%u.%u%c", &a, &b, &c, &d, &tail) != 4) return false;
  if (a > 255 || b > 255 || c > 255 || d > 255) return false;
  return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168) || a == 127;
}

bool endsWith(const std::string& s, const char* suffix) {
  size_t n = std::strlen(suffix);
  return s.size() >= n && s.compare(s.size() - n, n, suffix) == 0;
}

}  // namespace

bool originAllowed(const std::string& origin, const std::string& robotIp, const std::string& extra) {
  if (origin.empty()) return true;  // non-browser client; browsers always send Origin

  // Exact entries from configuration, e.g. "http://192.168.1.50:8000".
  size_t start = 0;
  while (start <= extra.size()) {
    size_t comma = extra.find(',', start);
    std::string item = extra.substr(start, comma == std::string::npos ? std::string::npos : comma - start);
    while (!item.empty() && item.front() == ' ') item.erase(0, 1);
    while (!item.empty() && item.back() == ' ') item.pop_back();
    if (!item.empty() && item == origin) return true;
    if (comma == std::string::npos) break;
    start = comma + 1;
  }

  std::string rest;
  if (origin.rfind("http://", 0) == 0) rest = origin.substr(7);
  else if (origin.rfind("https://", 0) == 0) rest = origin.substr(8);
  else return false;  // "null", file://, chrome-extension://, …

  std::string host = rest.substr(0, rest.find('/'));
  if (!host.empty() && host[0] == '[') {
    host = host.substr(0, host.find(']') + 1);
  } else {
    host = host.substr(0, host.find(':'));
  }
  for (auto& ch : host) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));

  return host == robotIp || host == "localhost" || host == "[::1]" || endsWith(host, ".local") || privateIpv4(host);
}

}  // namespace rover
