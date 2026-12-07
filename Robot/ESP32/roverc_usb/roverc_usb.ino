// RoverC K036 web control — firmware for the M5StickC Plus mounted on the RoverC.
//
// Board: "M5StickCPlus" (esp32 by Espressif, 3.3.x). Libraries: M5Unified, ArduinoJson 7,
// WebSockets (Markus Sattler). Setup: firmware/README.md.
//
//   HTTP  :80  serves the control page (web/ embedded in src/web_assets.h)
//   WS    :81  JSON control protocol (docs/websocket-protocol.md)
//   I2C   G0/G26 → RoverC STM32 at 0x38, motor registers 0x00..0x03
//
// Safety: motors start stopped and stop on Stop, command timeout, controller
// disconnect, invalid controller input, Wi-Fi loss and button A. The loop never
// blocks, and the loop watchdog reboots the ESP32 if it ever hangs (setup()
// writes zeros to the motors first thing after a reboot).
#include <ESPmDNS.h>
#include <esp_mac.h>
#include <M5Unified.h>
#include <WebServer.h>
#include <WebSocketsServer.h>
#include <WiFi.h>

#define ROVER_WIFI_STA 1
#define ROVER_WIFI_AP 2
#if __has_include("config.h")
#include "config.h"
#else
#error "Copy config.example.h to config.h in this folder and edit it (see firmware/README.md)."
#endif

#include "src/rover_core.h"
#include "src/rover_i2c.h"
#include "src/web_assets.h"

static_assert(sizeof(WIFI_AP_PASSWORD) - 1 >= 8, "WIFI_AP_PASSWORD must be at least 8 characters");
static_assert(ROVER_MAX_CLIENTS >= 1 && ROVER_MAX_CLIENTS <= WEBSOCKETS_SERVER_CLIENT_MAX, "ROVER_MAX_CLIENTS out of range");
static_assert(ROVER_COMMAND_TIMEOUT_MS >= 150 && ROVER_COMMAND_TIMEOUT_MS <= 5000, "ROVER_COMMAND_TIMEOUT_MS out of range");
static_assert(ROVER_SPEED_LIMIT >= 1 && ROVER_SPEED_LIMIT <= 100, "ROVER_SPEED_LIMIT must be 1..100");
static_assert(MOTOR_TEST_SPEED >= 5 && MOTOR_TEST_SPEED <= 60, "MOTOR_TEST_SPEED must be 5..60");

namespace {

constexpr int kSdaPin = 0;   // HAT connector, per the official RoverC pin map
constexpr int kSclPin = 26;
constexpr uint32_t kMotorRefreshMs = 100;   // re-send motor values even if unchanged
constexpr uint32_t kI2cRetryMs = 250;
constexpr uint32_t kDisplayMs = 250;
constexpr uint32_t kNetInfoMs = 500;

WebServer http(80);
WebSocketsServer ws(81);
RoverI2C roverBus;
rover::Controller* ctl = nullptr;

bool apMode = false;
bool wifiUp = false;
uint32_t wifiStartedAt = 0;
String apSsid;

rover::MotorRegisters lastWritten{{1, 1, 1, 1}};  // force the first write
uint32_t lastWriteAt = 0;
uint32_t lastI2cAttemptAt = 0;
uint32_t lastI2cLogAt = 0;
bool i2cOk = false;

rover::Motion loggedMotion = rover::Motion::Stopped;
rover::StopReason loggedStop = rover::StopReason::Boot;
uint8_t loggedController = rover::kNoClient;

// ─── logging ─────────────────────────────────────────────────────────────────
#define LOG(tag, fmt, ...) Serial.printf("[%8lu] [" tag "] " fmt "\n", (unsigned long)millis(), ##__VA_ARGS__)

// ─── motor test mode ─────────────────────────────────────────────────────────
// Hold button A while powering on. Shows each step on screen and serial so the
// wheel map in config.h can be filled in. Wheels must be off the ground.
struct TestStep {
  const char* label;
  int8_t raw[4];            // raw register values (reg 0..3)
  rover::Motion motion;     // or a mixed motion through the configured map
};
const TestStep kTestSteps[] = {
    {"Reg0 (Motor1) +", {MOTOR_TEST_SPEED, 0, 0, 0}, rover::Motion::Stopped},
    {"Reg0 (Motor1) -", {-MOTOR_TEST_SPEED, 0, 0, 0}, rover::Motion::Stopped},
    {"Reg1 (Motor2) +", {0, MOTOR_TEST_SPEED, 0, 0}, rover::Motion::Stopped},
    {"Reg1 (Motor2) -", {0, -MOTOR_TEST_SPEED, 0, 0}, rover::Motion::Stopped},
    {"Reg2 (Motor3) +", {0, 0, MOTOR_TEST_SPEED, 0}, rover::Motion::Stopped},
    {"Reg2 (Motor3) -", {0, 0, -MOTOR_TEST_SPEED, 0}, rover::Motion::Stopped},
    {"Reg3 (Motor4) +", {0, 0, 0, MOTOR_TEST_SPEED}, rover::Motion::Stopped},
    {"Reg3 (Motor4) -", {0, 0, 0, -MOTOR_TEST_SPEED}, rover::Motion::Stopped},
    {"Mix: forward", {0, 0, 0, 0}, rover::Motion::Forward},
    {"Mix: backward", {0, 0, 0, 0}, rover::Motion::Backward},
    {"Mix: right", {0, 0, 0, 0}, rover::Motion::Right},
    {"Mix: left", {0, 0, 0, 0}, rover::Motion::Left},
    {"Mix: rotate right", {0, 0, 0, 0}, rover::Motion::RotateRight},
    {"Mix: rotate left", {0, 0, 0, 0}, rover::Motion::RotateLeft},
};
constexpr size_t kTestStepCount = sizeof(kTestSteps) / sizeof(kTestSteps[0]);
constexpr uint32_t kTestRunMs = 1500, kTestPauseMs = 1000;

bool testMode = false;
bool testRunning = false;
size_t testIndex = 0;
bool testInPause = true;
uint32_t testPhaseAt = 0;

rover::MotorRegisters testRegisters(const rover::Settings& s) {
  if (!testRunning || testInPause) return {0, 0, 0, 0};
  const TestStep& st = kTestSteps[testIndex];
  if (st.motion == rover::Motion::Stopped) return {st.raw[0], st.raw[1], st.raw[2], st.raw[3]};
  return rover::Controller::mix(s, st.motion, MOTOR_TEST_SPEED);
}

void testAdvance(uint32_t now) {
  if (!testRunning || now - testPhaseAt < (testInPause ? kTestPauseMs : kTestRunMs)) return;
  testPhaseAt = now;
  if (testInPause) {
    testInPause = false;
    LOG("test", "step %u/%u: %s", (unsigned)(testIndex + 1), (unsigned)kTestStepCount, kTestSteps[testIndex].label);
  } else {
    testInPause = true;
    if (++testIndex >= kTestStepCount) {
      testRunning = false;
      testIndex = 0;
      LOG("test", "sequence finished; press B to run again, A to stop");
    }
  }
}

// ─── Wi-Fi ───────────────────────────────────────────────────────────────────
void startAccessPoint() {
  apMode = true;
  WiFi.disconnect(true);
  WiFi.mode(WIFI_AP);
  apSsid = WIFI_AP_SSID;
  if (apSsid.isEmpty()) {
    uint8_t mac[6];
    // From eFuse: valid even before the AP is up (WiFi.softAPmacAddress() returns zeros then).
    esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP);
    char buf[16];
    snprintf(buf, sizeof(buf), "RoverC-%02X%02X", mac[4], mac[5]);
    apSsid = buf;
  }
  WiFi.softAPConfig(IPAddress(192, 168, 4, 1), IPAddress(192, 168, 4, 1), IPAddress(255, 255, 255, 0));
  if (WiFi.softAP(apSsid.c_str(), WIFI_AP_PASSWORD)) {
    LOG("wifi", "access point \"%s\" up, IP %s", apSsid.c_str(), WiFi.softAPIP().toString().c_str());
  } else {
    LOG("wifi", "ERROR: could not start access point");
  }
}

void startWifi() {
  WiFi.setHostname(ROVER_HOSTNAME);
#if ROVER_WIFI_MODE == ROVER_WIFI_STA
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);  // modem sleep adds 100+ ms of latency to every command
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_STA_SSID, WIFI_STA_PASSWORD);
  wifiStartedAt = millis();
  LOG("wifi", "station mode: connecting to \"%s\"", WIFI_STA_SSID);  // SSID only, never the password
#else
  startAccessPoint();
#endif
  if (MDNS.begin(ROVER_HOSTNAME)) {
    MDNS.addService("http", "tcp", 80);
    MDNS.addService("ws", "tcp", 81);
  }
}

String currentIp() { return apMode ? WiFi.softAPIP().toString() : WiFi.localIP().toString(); }

void manageWifi(uint32_t now) {
  if (apMode) {
    wifiUp = true;
    return;
  }
  const bool up = WiFi.status() == WL_CONNECTED;
  if (up && !wifiUp) {
    LOG("wifi", "connected, IP %s, RSSI %d dBm", WiFi.localIP().toString().c_str(), WiFi.RSSI());
  } else if (!up && wifiUp) {
    LOG("wifi", "connection lost — stopping motors");
    ctl->forceStop(rover::StopReason::WifiLost, now);
  }
  wifiUp = up;
#if WIFI_STA_FALLBACK_TO_AP_MS > 0
  static bool everConnected = false;
  everConnected |= up;
  if (!everConnected && now - wifiStartedAt > WIFI_STA_FALLBACK_TO_AP_MS) {
    LOG("wifi", "could not join \"%s\" in %d ms — falling back to access point", WIFI_STA_SSID, WIFI_STA_FALLBACK_TO_AP_MS);
    startAccessPoint();
  }
#endif
}

// ─── HTTP (control page) ─────────────────────────────────────────────────────
void serveAsset(const WebAsset& a) {
  http.sendHeader("Content-Encoding", "gzip");
  http.sendHeader("Cache-Control", "no-cache");
  http.sendHeader("X-Content-Type-Options", "nosniff");
  http.send_P(200, a.mime, reinterpret_cast<const char*>(a.data), a.size);
}

void setupHttp() {
  for (const WebAsset& a : kWebAssets) {
    http.on(a.path, HTTP_GET, [&a]() { serveAsset(a); });
  }
  http.on("/health", HTTP_GET, []() {
    http.send(200, "application/json", String("{\"ok\":true,\"i2cOk\":") + (i2cOk ? "true" : "false") + "}");
  });
  http.onNotFound([]() { http.send(404, "text/plain", "Not found"); });
  http.begin();
}

// ─── WebSocket ───────────────────────────────────────────────────────────────
void onWsEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t length) {
  const uint32_t now = millis();
  switch (type) {
    case WStype_CONNECTED:
      LOG("ws", "client %u connected from %s", num, ws.remoteIP(num).toString().c_str());
      ctl->clientConnected(num, now);
      break;
    case WStype_DISCONNECTED:
      LOG("ws", "client %u disconnected", num);
      ctl->clientDisconnected(num, now);
      break;
    case WStype_TEXT:
    case WStype_BIN:  // not part of the protocol: rejected by the core as invalid JSON
      // Diagnostics: say who asked for a stop (moves arrive 10×/s and are not logged).
      if (length < 64 && memmem(payload, length, "\"stop\"", 6)) LOG("ws", "stop requested by client %u", num);
      ctl->handleMessage(num, reinterpret_cast<const char*>(payload), length, now);
      break;
    case WStype_ERROR:
      LOG("ws", "client %u error", num);
      break;
    default:
      break;
  }
}

bool validateHeader(String name, String value) {
  if (!name.equalsIgnoreCase("Origin")) return true;
  const bool ok = rover::originAllowed(value.c_str(), currentIp().c_str(), ROVER_EXTRA_ALLOWED_ORIGINS);
  if (!ok) LOG("ws", "rejected connection from page origin %s", value.c_str());
  return ok;
}

// ─── motors ──────────────────────────────────────────────────────────────────
void driveMotors(uint32_t now) {
  const rover::MotorRegisters want = testMode ? testRegisters(ctl->settings()) : ctl->registers();
  const bool changed = want != lastWritten;
  if (!changed && now - lastWriteAt < kMotorRefreshMs) return;
  if (!i2cOk && now - lastI2cAttemptAt < kI2cRetryMs) return;
  lastI2cAttemptAt = now;
  const bool ok = roverBus.write(want);
  if (ok) {
    lastWritten = want;
    lastWriteAt = now;
    if (!i2cOk) LOG("i2c", "RoverC responding at 0x38");
  } else if (i2cOk || now - lastI2cLogAt > 5000) {
    lastI2cLogAt = now;
    LOG("i2c", "ERROR writing motors: %s (code %u). Is the RoverC switched on and the StickC seated?",
        RoverI2C::errorName(roverBus.lastError()), roverBus.lastError());
  }
  i2cOk = ok;
}

void logStateChanges() {
  if (ctl->motion() != loggedMotion) {
    if (ctl->motion() == rover::Motion::Stopped) {
      LOG("motor", "stop (%s)", rover::stopReasonName(ctl->lastStopReason()));
    } else {
      LOG("motor", "%s at %u", rover::motionName(ctl->motion()), ctl->speed());
    }
    loggedMotion = ctl->motion();
  } else if (ctl->motion() == rover::Motion::Stopped && ctl->lastStopReason() != loggedStop) {
    LOG("motor", "stop (%s)", rover::stopReasonName(ctl->lastStopReason()));
  }
  loggedStop = ctl->lastStopReason();
  if (ctl->controller() != loggedController) {
    if (ctl->controller() == rover::kNoClient) LOG("ws", "no client in control");
    else LOG("ws", "client %u has control", ctl->controller());
    loggedController = ctl->controller();
  }
}

// ─── display ─────────────────────────────────────────────────────────────────
void drawDisplay(uint32_t now) {
  static uint32_t last = 0;
  static String shown;
  if (now - last < kDisplayMs) return;
  last = now;
  String lines;
  if (testMode) {
    lines = "MOTOR TEST  wheels up!\n";
    if (testRunning) {
      lines += String(testIndex + 1) + "/" + kTestStepCount + " " + kTestSteps[testIndex].label + (testInPause ? " (pause)" : "") + "\n";
    } else {
      lines += "B: start sequence\nA: stop / exit\n";
    }
  } else {
    lines = String(apMode ? "AP " : "WiFi ") + (wifiUp ? (apMode ? apSsid : String("OK")) : String("connecting")) + "\n";
    lines += "http://" + currentIp() + "\n";
    lines += String("clients ") + ctl->clientCount() + (ctl->controller() != rover::kNoClient ? "  driver on" : "  no driver") + "\n";
    lines += String(rover::motionName(ctl->motion()));
    if (ctl->motion() != rover::Motion::Stopped) lines += String(" ") + ctl->speed();
    else lines += String(" (") + rover::stopReasonName(ctl->lastStopReason()) + ")";
    lines += "\n";
  }
  lines += String("I2C ") + (i2cOk ? "OK" : "NO RESPONSE") + "   A = STOP";
  if (lines == shown) return;
  shown = lines;
  M5.Display.startWrite();
  M5.Display.fillScreen(TFT_BLACK);
  M5.Display.setCursor(0, 4);
  M5.Display.setTextColor(i2cOk ? TFT_CYAN : TFT_ORANGE, TFT_BLACK);
  M5.Display.print(lines);
  M5.Display.endWrite();
}

// ─── serial commands (for bench testing without a browser) ───────────────────
constexpr uint8_t kSerialClient = 254;
void handleSerial(uint32_t now) {
  static String line;
  static bool connected = false;
  static bool overflow = false;
  for (int n = 0; n < 512 && Serial.available(); ++n) {
    char c = Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      if (!overflow && !line.isEmpty()) {
        if (!connected) {
          ctl->clientConnected(kSerialClient, now);
          connected = true;
        }
        ctl->handleMessage(kSerialClient, line.c_str(), line.length(), now);
      }
      line = "";
      overflow = false;
    } else if (line.length() < 256 && !overflow) {
      line += c;
    } else {
      overflow = true;
      ctl->forceStop(rover::StopReason::InvalidCommand, now);
    }
  }
}

}  // namespace

void setup() {
  auto cfg = M5.config();
  cfg.serial_baudrate = 115200;
  // Don't probe Grove/port-A displays: that bus shares the ESP32's I2C_NUM_0 with
  // Wire, which drives the RoverC. (Power chip/IMU are on I2C_NUM_1 and unaffected.)
  cfg.external_display_value = 0;
  M5.begin(cfg);

  // Motors first: a reboot (e.g. by the watchdog) must not leave the RoverC running
  // its last command.
  if (roverBus.begin(Wire, kSdaPin, kSclPin, ROVER_I2C_HZ)) {
    i2cOk = roverBus.write({0, 0, 0, 0});
  }
  LOG("i2c", "RoverC at 0x38 on SDA=G%d SCL=G%d: %s", kSdaPin, kSclPin,
      i2cOk ? "found, motors stopped" : RoverI2C::errorName(roverBus.lastError()));

  M5.Display.setRotation(1);
  M5.Display.setTextSize(2);
  M5.Display.setTextWrap(false);

  rover::Settings s;
  s.speedLimit = ROVER_SPEED_LIMIT;
  s.commandTimeoutMs = ROVER_COMMAND_TIMEOUT_MS;
  s.maxClients = ROVER_MAX_CLIENTS;
  s.controlKey = ROVER_CONTROL_KEY;
  s.wheels = {{{WHEEL_FL_REG, WHEEL_FL_SIGN}, {WHEEL_FR_REG, WHEEL_FR_SIGN}, {WHEEL_RL_REG, WHEEL_RL_SIGN}, {WHEEL_RR_REG, WHEEL_RR_SIGN}}};
  s.strafeSign = ROVER_STRAFE_SIGN;
  s.rotateSign = ROVER_ROTATE_SIGN;
  static rover::Controller controller(
      s,
      [](uint8_t client, const std::string& json) {
        if (client == 254) Serial.println(json.c_str());
        else if (client == rover::kNoClient) {
          ws.broadcastTXT(json.c_str(), json.size());
        }
        else ws.sendTXT(client, json.c_str(), json.size());
      },
      [](uint8_t client) { ws.disconnect(client); });
  ctl = &controller;

  M5.update();
  testMode = M5.BtnA.isPressed();
  if (testMode) {
    LOG("test", "MOTOR TEST MODE — lift the wheels, press B to start, A to stop");
    ctl->setHardware({i2cOk, true});
    ctl->forceStop(rover::StopReason::MotorTest, millis());
  }

  startWifi();
  setupHttp();
  static const char* mandatory[] = {};
  ws.onValidateHttpHeader(validateHeader, mandatory, 0);
  ws.onEvent(onWsEvent);
  ws.enableHeartbeat(1000, 1000, 2);  // a silently dead connection is dropped within ~3 s
  ws.begin();
  LOG("ws", "WebSocket server on port 81, HTTP on port 80");
  LOG("boot", "speed limit %d, command timeout %d ms, max clients %d, control key %s", ROVER_SPEED_LIMIT,
      ROVER_COMMAND_TIMEOUT_MS, ROVER_MAX_CLIENTS, sizeof(ROVER_CONTROL_KEY) > 1 ? "required" : "not set");

  enableLoopWDT();  // reboot if loop() ever stalls for ~5 s
}

void loop() {
  const uint32_t now = millis();
  M5.update();

  if (M5.BtnA.wasPressed()) {
    if (testMode && !testRunning) {
      testMode = false;  // leave test mode, back to web control
      LOG("test", "motor test mode ended");
    }
    testRunning = false;
    ctl->forceStop(rover::StopReason::Button, now);
    LOG("button", "A pressed — STOP");
  }
  if (testMode && M5.BtnB.wasPressed() && !testRunning) {
    testRunning = true;
    testIndex = 0;
    testInPause = true;
    testPhaseAt = now;
  }
  if (testMode) testAdvance(now);

  handleSerial(now);
  manageWifi(now);
  ws.loop();
  http.handleClient();

  static uint32_t lastNet = 0;
  if (now - lastNet >= kNetInfoMs) {
    lastNet = now;
    rover::NetworkInfo net;
    net.wifiConnected = wifiUp;
    net.mode = apMode ? "ap" : "sta";
    net.ip = currentIp().c_str();
    net.rssi = apMode ? 0 : WiFi.RSSI();
    ctl->setNetwork(net);
  }
  ctl->setHardware({i2cOk, testMode});
  ctl->tick(millis());  // fresh: WebSocket messages above were stamped with millis() too
  driveMotors(now);
  logStateChanges();
  drawDisplay(now);
}
