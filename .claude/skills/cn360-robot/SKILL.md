---
name: cn360-robot
description: Development notes for the CN360 Raspberry Pi server, USB RoverC firmware, and robot command protocol.
---

Read the [Pi guide](../../../Robot/RaspberryPi/README.md) and
[protocol](../../../_docs/protocol.md). The normal hardware path is Pi →
USB JSON → M5StickC + RoverC. The Pi controls the pan/tilt servos (GPIO 12/13,
±80° each; HEAD yaw → pan, pitch → tilt) and ACT LED directly. HEAD never
moves the base.

Keep the 300 ms watchdog, one-operator lock, and neutral output on disconnect.
Use the Python tests and simulator before any physical drive test.
