"""Hardware behind small classes so --mock and tests can swap in fakes.

- PanTilt: pan servo on GPIO12 (PWM channel 0) and tilt servo on GPIO13 (PWM channel 1).
  Each sweeps 160° (±80°). HEAD yaw → pan, HEAD pitch → tilt; the RoverC base
  only moves on DRIVE. Pulse widths follow duty_wide in pantilt/control.py.
- ActLed:  LIGHT → on-board ACT LED via sysfs (cannot dim: level > 0 = on).
- RoverC:  4 wheel speeds over I2C bus 1 @ 0x38, written every tick by the drive thread.

Every class has open() → bool (False = hardware not present) and close().
"""
from __future__ import annotations

import glob
import json
import logging
import os
import threading
import time
from pathlib import Path
from typing import Optional

log = logging.getLogger("cn360.hw")


class ConnectionLeds:
    """Active-high LEDs on BCM GPIO 22 (red), 27 (yellow), and 17 (green)."""

    PINS = {"red": 22, "yellow": 27, "green": 17}

    def __init__(self) -> None:
        self.leds = {}
        self.color = None

    def open(self) -> bool:
        try:
            from gpiozero import LED

            for color, pin in self.PINS.items():
                self.leds[color] = LED(pin, initial_value=False)
            self.show("red")
            return True
        except Exception as error:
            self.close()
            log.warning("Connection LEDs unavailable: %s", error)
            return False

    def show(self, color: str) -> None:
        if color == self.color:
            return
        if self.color is not None:
            self.leds[self.color].off()
        self.leds[color].on()
        self.color = color

    def close(self) -> None:
        for led in self.leds.values():
            led.close()
        self.leds.clear()
        self.color = None


# ---------------------------------------------------------------- pan / tilt
PAN_LIM = 80.0                  # degrees each side: 160° pan sweep
TILT_LIM = 80.0                 # degrees each side: 160° tilt sweep (+ = look down)
SMOOTH = 0.5
IDLE_STOP_S = 1.5               # cut PWM when still: SG90s run hot when held
PERIOD_NS = 20_000_000          # 50 Hz


def pan_duty_pct(angle: float) -> float:
    """Pan: 0.6–2.4 ms over -90..90 (duty_wide in control.py)."""
    return 3.0 + (angle + 90.0) / 180.0 * 9.0


def tilt_duty_pct(angle: float) -> float:
    """Tilt: same 0.6–2.4 ms over -90..90 scale as pan, so ±80° = 0.7–2.3 ms."""
    return pan_duty_pct(angle)


def head_to_servo(yaw: float, pitch: float) -> tuple[float, float]:
    """Protocol (yaw + = right, pitch + = down) → servo angles used by control.py.

    vr_rtc.html sends pan = -yaw_right and tilt = pitch_down, so the same here.
    """
    pan = max(-PAN_LIM, min(PAN_LIM, -yaw))
    tilt = max(-TILT_LIM, min(TILT_LIM, pitch))
    return pan, tilt


class SysfsPwm:
    def __init__(self, chip: int, channel: int) -> None:
        self.chip = Path(f"/sys/class/pwm/pwmchip{chip}")
        self.channel = channel
        self.dir = self.chip / f"pwm{channel}"
        self.enabled = False

    def open(self) -> bool:
        if not self.chip.exists():
            return False
        if not self.dir.exists():
            (self.chip / "export").write_text(str(self.channel))
            for _ in range(50):  # udev needs a moment to create the files
                if (self.dir / "period").exists():
                    break
                time.sleep(0.02)
        (self.dir / "period").write_text(str(PERIOD_NS))
        return True

    def duty(self, pct: float) -> None:
        (self.dir / "duty_cycle").write_text(str(int(PERIOD_NS * pct / 100.0)))
        if not self.enabled:
            (self.dir / "enable").write_text("1")
            self.enabled = True

    def stop(self) -> None:
        if self.enabled:
            (self.dir / "enable").write_text("0")
            self.enabled = False


class PanTilt:
    """Smoothed servo loop in its own thread; only the latest target matters."""

    def __init__(self, pan: Optional[SysfsPwm] = None, tilt: Optional[SysfsPwm] = None) -> None:
        self.pan = pan or SysfsPwm(0, 0)
        self.tilt = tilt or SysfsPwm(0, 1)
        self.target = (0.0, 0.0)
        self.lock = threading.Lock()
        self.alive = False
        self.paused = False   # set while the Pi reports under-voltage: servo inrush is what browns it out
        self.thread: Optional[threading.Thread] = None

    def pause(self, on: bool) -> None:
        self.paused = on

    def open(self) -> bool:
        try:
            if not (self.pan.open() and self.tilt.open()):
                return False
        except OSError as e:
            log.warning("pan/tilt PWM unavailable: %s", e)
            return False
        self.alive = True
        self.thread = threading.Thread(target=self._loop, name="pantilt", daemon=True)
        self.thread.start()
        return True

    def set_head(self, yaw: float, pitch: float) -> None:
        with self.lock:
            self.target = head_to_servo(yaw, pitch)

    def _loop(self) -> None:
        cp = ct = 0.0
        running = False
        last_move = time.monotonic()
        while self.alive:
            with self.lock:
                tp, tt = self.target
            try:
                if self.paused:
                    if running:
                        self.pan.stop()
                        self.tilt.stop()
                        running = False
                    time.sleep(0.05)
                    continue
                if abs(tp - cp) > 0.4 or abs(tt - ct) > 0.4:
                    last_move = time.monotonic()
                    cp += (tp - cp) * SMOOTH
                    ct += (tt - ct) * SMOOTH
                    self.pan.duty(pan_duty_pct(cp))
                    self.tilt.duty(tilt_duty_pct(ct))
                    running = True
                elif running and time.monotonic() - last_move > IDLE_STOP_S:
                    self.pan.stop()
                    self.tilt.stop()
                    running = False
            except OSError as e:
                log.warning("servo write failed: %s", e)
                time.sleep(1)
            time.sleep(0.01)

    def close(self) -> None:
        self.alive = False
        if self.thread:
            self.thread.join(timeout=1)
        for p in (self.pan, self.tilt):
            try:
                p.stop()
            except OSError:
                pass


# ---------------------------------------------------------------- ACT LED
class ActLed:
    def __init__(self, root: str = "/sys/class/leds") -> None:
        self.dir = next((Path(root) / n for n in ("ACT", "led0") if (Path(root) / n).exists()), None)
        self.saved_trigger = "mmc0"

    def open(self) -> bool:
        if not self.dir:
            return False
        try:
            trig = (self.dir / "trigger").read_text()
            cur = next((t[1:-1] for t in trig.split() if t.startswith("[")), "mmc0")
            self.saved_trigger = "mmc0" if cur == "none" else cur
            (self.dir / "trigger").write_text("none")
            self.set_level(0)  # boot state: off
            return True
        except OSError as e:
            log.warning("ACT LED unavailable: %s", e)
            return False

    def set_level(self, level: int) -> None:
        if self.dir:
            (self.dir / "brightness").write_text("1" if level > 0 else "0")

    def close(self) -> None:
        if self.dir:
            try:
                (self.dir / "trigger").write_text(self.saved_trigger)
            except OSError:
                pass


# ---------------------------------------------------------------- RoverC
class RoverC:
    ADDR = 0x38

    def __init__(self, bus: int = 1) -> None:
        self.busno = bus
        self.bus = None

    def open(self) -> bool:
        if not os.path.exists(f"/dev/i2c-{self.busno}"):
            log.warning("RoverC: /dev/i2c-%d missing (enable I2C with raspi-config)", self.busno)
            return False
        try:
            from smbus2 import SMBus
            self.bus = SMBus(self.busno)
            self.write((0, 0, 0, 0))  # boot state: stopped, and proves 0x38 answers
            return True
        except Exception as e:  # noqa: BLE001 — absent device raises OSError, missing lib ImportError
            log.warning("RoverC not found at 0x38: %s", e)
            self.bus = None
            return False

    def write(self, wheels: tuple[int, int, int, int]) -> None:
        if self.bus is not None:
            self.bus.write_i2c_block_data(self.ADDR, 0x00, [w & 0xFF for w in wheels])

    def close(self) -> None:
        if self.bus is not None:
            try:
                self.write((0, 0, 0, 0))
            finally:
                self.bus.close()
                self.bus = None


class UsbRoverC:
    """Wheel commands over USB to roverc_usb firmware, with status acknowledgement."""

    def __init__(self) -> None:
        self.port = None
        self.last_write = 0.0
        self.last_status = 0.0
        self.ready = False
        self.speed_limit = 30
        self.buffer = b""
        self.generation = 0

    def _send(self, message: dict) -> None:
        self.port.write((json.dumps(message, separators=(",", ":")) + "\n").encode())

    def _read(self) -> None:
        self.buffer += self.port.read(self.port.in_waiting or 0)
        if len(self.buffer) > 8192:
            self.buffer = b""
        while b"\n" in self.buffer:
            line, self.buffer = self.buffer.split(b"\n", 1)
            try:
                status = json.loads(line)
            except (ValueError, UnicodeError):
                continue
            if isinstance(status, dict) and status.get("type") == "status":
                self.ready = status.get("i2cOk") is True and status.get("controller") is True and status.get("motorTest") is not True
                limit = status.get("speedLimit")
                if isinstance(limit, int) and 1 <= limit <= 100:
                    self.speed_limit = limit
                self.last_status = time.monotonic()

    def open(self) -> bool:
        import serial
        explicit = os.environ.get("CN360_USB_PORT")
        paths = [explicit] if explicit else sorted(
            path for path in glob.glob("/dev/serial/by-id/*")
            if any(name in Path(path).name.lower() for name in ("m5stack", "ch9102", "usb_jtag_serial"))
        )
        if not paths:
            from serial.tools import list_ports
            paths = [port.device for port in list_ports.comports()
                     if (port.vid, port.pid) in {(0x1A86, 0x55D4), (0x303A, 0x1001)}]
        if len(paths) != 1 or not os.path.exists(paths[0]):
            return False
        try:
            self.port = serial.Serial(paths[0], 115200, timeout=0, write_timeout=0.1,
                                      dsrdtr=False, rtscts=False, exclusive=True)
            self._send({"type": "status"})
            until = time.monotonic() + 2
            claimed = False
            while time.monotonic() < until:
                self._read()
                if self.last_status and not claimed:
                    self.ready = False
                    self._send({"type": "claim"})
                    self._send({"type": "status"})
                    claimed = True
                elif claimed and self.ready:
                    self._send({"type": "stop"})
                    self.generation += 1
                    return True
                time.sleep(0.02)
            self.close()
        except (OSError, serial.SerialException) as exc:
            log.warning("USB RoverC unavailable: %s", exc)
            self.close()
        return False

    def write(self, wheels: tuple[int, int, int, int]) -> None:
        if self.port is None:
            return
        self._read()
        now = time.monotonic()
        # Keep commands below the firmware's 40 messages/s limit.
        if now - self.last_write < 0.05:
            return
        if not self.ready or now - self.last_status > 2:
            self._send({"type": "stop"})
            self.last_write = now
            raise OSError("USB RoverC status lost or control unavailable")
        # The firmware scales -127..127 down to its configured motor limit.
        # Compensate here so Pi motor values are not attenuated a second time.
        scale = 127 / max(self.speed_limit, max(abs(value) for value in wheels))
        values = [round(value * scale) for value in wheels]
        self._send({"type": "wheels", "values": values})
        self.last_write = now

    def close(self) -> None:
        if self.port is not None:
            try:
                if self.last_status:
                    self._send({"type": "stop"})
                    self._send({"type": "release"})
            except OSError:
                pass  # Disconnected USB: the firmware watchdog stops the wheels.
            finally:
                port, self.port = self.port, None
                self.ready = False
                self.buffer = b""
                self.last_status = self.last_write = 0.0
                try:
                    port.close()
                except OSError:
                    pass
