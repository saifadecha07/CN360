# Wiring

GPIO numbers below use BCM numbering. Connect signal grounds together, use
current-limiting resistors on external LEDs, and power the servo from a suitable
5 V supply with a common ground.

| Device | Raspberry Pi connection |
| --- | --- |
| Camera | CSI connector |
| RoverC mounted to M5StickC | USB data cable to the M5StickC |
| SG90 tilt signal | GPIO 13, physical pin 33 |
| Optional green status LED | GPIO 17, physical pin 11 |
| Optional yellow status LED | GPIO 27, physical pin 13 |
| Optional red status LED | GPIO 22, physical pin 15 |

The tilt servo supports roughly −30° up to +45° down. Yaw turns the RoverC
base. The default build does not measure base heading or battery voltage.

The status LEDs are active-high. Red indicates that the Pi is not on the
configured Wi-Fi (`veil` by default), yellow indicates it is on that network and waiting for an operator,
and green indicates a sustained control connection. These LEDs are separate
from the Pi ACT LED controlled by the UI's light switch.
