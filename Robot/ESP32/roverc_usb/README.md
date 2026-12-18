# RoverC USB firmware

Derived from the existing RoverC web firmware in the sibling robot-control project.
Build for M5StickC Plus with the installed ESP32 3.3.12 core, M5Unified,
ArduinoJson 7 and WebSockets libraries.

Copy `config.example.h` to `config.h` for a new setup. Keep any local Wi-Fi
settings in `config.h`, which is excluded from Git.

    arduino-cli compile --fqbn esp32:esp32:m5stack_stickc_plus Robot/ESP32/roverc_usb

USB is newline-delimited JSON at 115200 baud. The Pi's UsbRoverC adapter claims
control, sends four signed wheel values in -127..127, and reads status. The
firmware scales them to the existing configured speed cap. Example commands:

    {"type":"claim"}
    {"type":"wheels","values":[0,0,0,0]}
    {"type":"status"}
    {"type":"stop"}
    {"type":"release"}

USB uses controller ID 254 and shares the existing control arbitration,
button stop, motor-test exclusion, input validation and command watchdog.
Wi-Fi clients retain their existing move protocol. The wheels command is
restricted to the USB client.

Follow the [Pi installation guide](../../RaspberryPi/README.md) to install the
USB JSON adapter. The camera head is driven by the Pi, not this firmware: pan on
GPIO 12 and tilt on GPIO 13. Only `DRIVE` commands reach the wheels.

Host regression checks:

    c++ -std=c++17 -I"$HOME/Documents/Arduino/libraries/ArduinoJson/src" Robot/ESP32/roverc_usb/tests/test_core.cpp Robot/ESP32/roverc_usb/src/rover_core.cpp -o /tmp/roverc-usb-tests
    /tmp/roverc-usb-tests
    python3 -m unittest discover -s Robot/RaspberryPi/tests -p test_usb_rover.py
