# Copy this file to config.py and edit it. config.py is gitignored.
# The M5StickC joins the same Wi-Fi as the computer/Pi running the bridge.

# How the M5StickC talks to the Pi:
#   "usb"  — plugged into the Pi with a USB cable (recommended for the current setup)
#   "wifi" — joins the Wi-Fi below and dials BRIDGE_HOST:BRIDGE_PORT
LINK_MODE = "usb"

WIFI_SSID = "YOUR_WIFI"
WIFI_PASSWORD = "YOUR_PASSWORD"

# Only used when LINK_MODE = "wifi".
# Host running:  cd UI && npm run bridge
BRIDGE_HOST = "192.168.1.10"
BRIDGE_PORT = 8766
ROBOT_NAME = "roverc-01"

# Must match VEIL_ROVER_TOKEN on the bridge when it is set.
# Leave empty only on a trusted LAN/USB link. Use `openssl rand -hex 32` on the Pi.
ROVER_TOKEN = ""

# RoverC / RoverC-Pro I2C pins on M5StickC (Plus / Plus2). Address is always 0x38.
I2C_SDA = 0
I2C_SCL = 26
I2C_FREQ = 400000
ROVER_ADDR = 0x38

# Servo ports on the RoverC base: 0 = pan/yaw, 1 = tilt/pitch.
SERVO_YAW_PORT = 0
SERVO_PITCH_PORT = 1
# Calibrate after mounting the camera: centre angle when HEAD yaw/pitch = 0,
# then degrees of servo travel per degree of protocol angle.
YAW_SERVO_CENTER = 90
YAW_SERVO_GAIN = 0.5
YAW_SERVO_INVERT = False
PITCH_SERVO_CENTER = 90
PITCH_SERVO_GAIN = 1.0
PITCH_SERVO_INVERT = False

# The RoverC base has no lamp. Set these only if you wired one (e.g. Grove LED
# or a MOSFET on a free pin). None = LIGHT is acknowledged but nothing lights.
LED_PIN = None
IR_PIN = None
LED_ACTIVE_HIGH = True

# Battery: "axp192" on M5StickC Plus; "none" on Plus2 (AXP2101) until supported.
# When unavailable the firmware sends 0.00 V and VEIL shows "—".
BATTERY_SENSOR = "axp192"
BATTERY_SDA = 21   # internal PMIC bus on M5StickC, not the RoverC bus
BATTERY_SCL = 22

# Safety / motion
FAILSAFE_MS = 300        # no DRIVE for this long → stop immediately
MOTOR_RAMP_STEP = 18     # int8 units per 20 ms tick (~0.14 s full scale)
MOTOR_PERIOD_MS = 20
STATUS_INTERVAL_MS = 1000
FAILSAFE_NOTE = True

DEBUG = False
