// RoverC (K036) motor driver over I2C.
//
// Protocol (verified, see docs/hardware-setup.md):
//   - I2C address 0x38; HAT connector SDA = G0, SCL = G26 on the M5StickC Plus
//   - registers 0x00..0x03 = Motor1..Motor4 speed, signed 8-bit, 0 = stop
//   - all four written in one transaction starting at 0x00, exactly like the
//     official M5_RoverC::setSpeed() and the official JoyC Master example
// Unlike the official library, every write's result is checked so the firmware
// can report I2C faults instead of failing silently.
#pragma once

#include <Arduino.h>
#include <Wire.h>

#include "rover_core.h"

class RoverI2C {
 public:
  static constexpr uint8_t kAddress = 0x38;
  static constexpr uint8_t kRegMotor1 = 0x00;

  bool begin(TwoWire& wire, int sda, int scl, uint32_t hz) {
    wire_ = &wire;
    ok_ = wire_->begin(sda, scl, hz);
    wire_->setTimeOut(20);  // ms; a stuck bus must not stall the control loop
    return ok_ && probe();
  }

  // True if the RoverC acknowledges its address (it's powered and plugged in).
  bool probe() {
    if (!wire_) return false;
    wire_->beginTransmission(kAddress);
    lastError_ = wire_->endTransmission();
    ok_ = lastError_ == 0;
    return ok_;
  }

  bool write(const rover::MotorRegisters& regs) {
    if (!wire_) return false;
    wire_->beginTransmission(kAddress);
    wire_->write(kRegMotor1);
    for (int8_t v : regs) wire_->write(static_cast<uint8_t>(v));
    lastError_ = wire_->endTransmission();
    ok_ = lastError_ == 0;
    return ok_;
  }

  bool ok() const { return ok_; }
  uint8_t lastError() const { return lastError_; }

  // Wire.endTransmission() codes (arduino-esp32).
  static const char* errorName(uint8_t e) {
    switch (e) {
      case 0: return "ok";
      case 1: return "data too long";
      case 2: return "NACK on address (RoverC not powered / not connected?)";
      case 3: return "NACK on data";
      case 4: return "bus error";
      case 5: return "timeout";
      default: return "unknown";
    }
  }

 private:
  TwoWire* wire_ = nullptr;
  bool ok_ = false;
  uint8_t lastError_ = 0xFF;
};
