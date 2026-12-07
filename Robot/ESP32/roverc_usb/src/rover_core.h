// RoverC web control — platform-independent core.
//
// Everything that decides whether the motors move lives here: JSON protocol
// parsing and validation, speed limits, control arbitration between browser
// clients, the command watchdog, and mecanum mixing to the four RoverC motor
// registers. No Arduino APIs: the same code runs in the firmware and in the
// host unit tests / simulator (firmware/test/).
//
// Protocol: docs/websocket-protocol.md. Motor registers: docs/hardware-setup.md.
#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>

namespace rover {

constexpr int kProtocolVersion = 1;
constexpr size_t kMaxMessageBytes = 256;
constexpr uint8_t kNoClient = 0xFF;

enum class Motion : uint8_t { Stopped, Forward, Backward, Left, Right, RotateLeft, RotateRight };

enum class StopReason : uint8_t {
  Boot,            // power-on default
  User,            // "stop" message
  Released,        // controller released control
  Timeout,         // no move command within commandTimeoutMs
  Disconnect,      // controlling client's WebSocket closed
  InvalidCommand,  // controller sent something invalid
  Takeover,        // another client forcibly took control
  Button,          // physical button on the M5StickC Plus
  WifiLost,        // station mode lost the access point
  MotorTest,       // motor test mode on/off
};

const char* motionName(Motion m);
const char* stopReasonName(StopReason r);

// Physical wiring of one wheel: which RoverC register (0x00..0x03) drives it,
// and +1/-1 so that a positive value spins it "forward". Set from the motor test.
struct Wheel {
  uint8_t reg;
  int8_t sign;
};

struct Settings {
  uint8_t speedLimit = 50;           // hard cap applied to every command, 1..100
  uint32_t commandTimeoutMs = 400;   // motors stop if no move arrives in this window
  uint8_t maxClients = 4;            // simultaneous WebSocket clients
  uint16_t maxMessagesPerSecond = 40;
  std::string controlKey;            // optional shared key for "claim"; empty = none
  // Wheel order: front-left, front-right, rear-left, rear-right.
  std::array<Wheel, 4> wheels{{{0, 1}, {1, 1}, {2, 1}, {3, 1}}};
  int8_t strafeSign = 1;             // flip if left/right strafe is mirrored
  int8_t rotateSign = 1;             // flip if rotate left/right is mirrored
};

// Values for registers 0x00..0x03, each in [-100, 100].
using MotorRegisters = std::array<int8_t, 4>;

struct NetworkInfo {
  bool wifiConnected = false;
  const char* mode = "sta";  // "sta" or "ap"
  std::string ip;
  int rssi = 0;              // dBm, station mode only
};

struct HardwareInfo {
  bool i2cOk = false;
  bool motorTest = false;
};

// Messages to clients. client == kNoClient means "every client".
using Sender = std::function<void(uint8_t client, const std::string& json)>;
// Disconnects a client (used when the client limit is exceeded).
using Kicker = std::function<void(uint8_t client)>;

class Controller {
 public:
  Controller(const Settings& settings, Sender send, Kicker kick = nullptr);

  // Platform → core events. `now` is a monotonic millisecond clock (millis()).
  void clientConnected(uint8_t client, uint32_t now);
  void clientDisconnected(uint8_t client, uint32_t now);
  void handleMessage(uint8_t client, const char* data, size_t len, uint32_t now);
  void tick(uint32_t now);  // call every loop: watchdog + periodic status

  // Local safety inputs (button, Wi-Fi loss, test mode). Always stops.
  void forceStop(StopReason reason, uint32_t now);

  void setNetwork(const NetworkInfo& net);
  void setHardware(const HardwareInfo& hw);

  MotorRegisters registers() const;  // what the RoverC should be running now
  Motion motion() const { return motion_; }
  uint8_t speed() const { return speed_; }
  uint8_t controller() const { return controller_; }
  StopReason lastStopReason() const { return lastStop_; }
  size_t clientCount() const;
  const Settings& settings() const { return settings_; }

  // Pure helpers, exposed for tests.
  static MotorRegisters mix(const Settings& s, Motion m, uint8_t speed);
  static bool parseMotion(const char* s, Motion* out);

 private:
  struct Client {
    bool used = false;
    uint8_t id = 0;
    uint32_t windowStart = 0;
    uint16_t windowCount = 0;
    bool rateNotified = false;
  };

  Client* find(uint8_t id);
  bool rateLimited(Client& c, uint32_t now);
  void stop(StopReason reason, uint32_t now);
  void sendError(uint8_t client, const char* code, const char* message);
  void sendControl(uint8_t client, bool granted, const char* reason);
  void sendHello(uint8_t client);
  void broadcastStatus();
  std::string statusJson(uint8_t forClient) const;
  void rejectFromController(uint8_t client, const char* code, const char* message, uint32_t now);

  MotorRegisters usbWheels_{{0, 0, 0, 0}};
  bool usbDrive_ = false;
  Settings settings_;
  Sender send_;
  Kicker kick_;
  std::array<Client, 8> clients_{};
  uint8_t controller_ = kNoClient;
  Motion motion_ = Motion::Stopped;
  uint8_t speed_ = 0;
  uint32_t lastMoveAt_ = 0;
  uint32_t lastStatusAt_ = 0;
  bool statusDirty_ = true;
  StopReason lastStop_ = StopReason::Boot;
  NetworkInfo net_;
  HardwareInfo hw_;
};

// WebSocket Origin check (cross-site WebSocket hijacking protection).
// Allowed: no Origin (non-browser tools), the robot's own address, localhost,
// *.local, private-network addresses, and anything in `extra` (comma-separated).
bool originAllowed(const std::string& origin, const std::string& robotIp, const std::string& extra);

}  // namespace rover
