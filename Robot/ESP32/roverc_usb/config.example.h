// Copy this file to config.h (same folder) and edit it. config.h is git-ignored:
// never commit real Wi-Fi passwords. Nothing in this file is ever sent to the browser.
#pragma once

// ─── Wi-Fi ───────────────────────────────────────────────────────────────────
// ROVER_WIFI_STA: join an existing network (phone/computer on the same Wi-Fi).
// ROVER_WIFI_AP : the robot creates its own network; connect to it directly.
#define ROVER_WIFI_MODE ROVER_WIFI_AP

// Station mode
#define WIFI_STA_SSID "your-network"
#define WIFI_STA_PASSWORD "your-password"
// If station mode hasn't connected after this many ms, start the access point
// instead so the robot is still reachable. 0 = never fall back.
#define WIFI_STA_FALLBACK_TO_AP_MS 20000

// Access point mode (also used by the fallback). The password must be at least
// 8 characters. Leave the SSID empty to use "RoverC-XXXX" (last 2 MAC bytes).
#define WIFI_AP_SSID ""
#define WIFI_AP_PASSWORD "change-me-please"

// mDNS name: http://roverc.local (not supported by every phone browser; the IP always works)
#define ROVER_HOSTNAME "roverc"

// ─── Safety ──────────────────────────────────────────────────────────────────
// Maximum motor value the firmware will ever send (1..100). Start low.
#define ROVER_SPEED_LIMIT 50
// Motors stop if no "move" arrives within this time. The web page repeats
// commands every 100 ms while a control is held, so keep this ≥ 300 ms.
#define ROVER_COMMAND_TIMEOUT_MS 400
// Simultaneous browser connections (max 5, the WebSockets library limit).
#define ROVER_MAX_CLIENTS 4
// Optional key required to take control (shared Wi-Fi). "" = anyone on the
// network may take control. Sent over ws:// in clear text: this deters casual
// misuse, it is not strong security.
#define ROVER_CONTROL_KEY ""
// Extra page origins allowed to open the WebSocket, comma-separated, e.g.
// "https://rover.example.com". Private-network and localhost pages are always allowed.
#define ROVER_EXTRA_ALLOWED_ORIGINS ""

// ─── Motor mapping (set from the motor test, docs/hardware-setup.md) ─────────
// Register (0..3) that drives each wheel, and +1/-1 so positive = forward.
// Defaults reproduce the official M5_RoverC::setSpeed() layout.
#define WHEEL_FL_REG 0
#define WHEEL_FL_SIGN 1
#define WHEEL_FR_REG 1
#define WHEEL_FR_SIGN 1
#define WHEEL_RL_REG 2
#define WHEEL_RL_SIGN 1
#define WHEEL_RR_REG 3
#define WHEEL_RR_SIGN 1
// Flip (-1) if "left/right" strafe or "rotate left/right" come out mirrored.
#define ROVER_STRAFE_SIGN 1
#define ROVER_ROTATE_SIGN 1

// Speed used by the on-device motor test (hold button A while powering on).
#define MOTOR_TEST_SPEED 25

// ─── I2C ─────────────────────────────────────────────────────────────────────
// 100 kHz, as in the official RoverC example; the protocol allows 100–400 kHz.
#define ROVER_I2C_HZ 100000
