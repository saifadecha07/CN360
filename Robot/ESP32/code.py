"""
CN360 — M5StickC Plus/Plus2 + RoverC / RoverC-Pro firmware (MicroPython).

    LINK_MODE="usb"  → USB serial to the Raspberry Pi
    LINK_MODE="wifi" → TCP client to the bridge (UI/tools/veil-bridge.mjs)

Protocol v1 is unchanged:
    DRIVE,<seq>,<linear -1..1>,<angular -1..1>,<speed_mode 1|2>[,<strafe -1..1>]
    HEAD,<seq>,<yaw deg>,<pitch deg>,<roll deg>
    LIGHT,<seq>,<level 0..100>            (legacy: LIGHT,<seq>,<brightness>,<vision 0|1>)
    STATUS,<seq>,<battery_v>,<ack_seq>        (this device → bridge)
    HELLO,<seq>,hardware,<version>            (this device → bridge)

Setup:
  1. Flash MicroPython (UIFlow/M5Burner) on the M5StickC.
  2. Copy config.example.py → config.py and choose LINK_MODE:
       usb  — M5StickC is plugged into the Raspberry Pi with USB
       wifi — M5StickC joins Wi-Fi and dials the bridge
  3. Put this file on the device as main.py (or code.py on UIFlow).
  4. Start the matching link on the Pi, then open VEIL → Test bench.

Hardware:
  RoverC I2C = 0x38 on G0 (SDA) / G26 (SCL).
  Motor speeds: 0x00..0x03 (INT8, -127..127).
  Servo angles: 0x10..0x11 (UINT8, 0..180).
  The AXP192 PMIC (battery) is on the internal bus G21/G22.
"""

import gc
import socket
import time

import machine

import roverc

try:
    import config
except ImportError:
    print("Missing config.py — copy config.example.py to config.py and edit it.")
    raise


VERSION = "roverc-mpy/1.0"


def _ticks_diff(now, then):
    return time.ticks_diff(now, then)


def _is_timeout(err):
    return bool(err.args) and err.args[0] in (11, 110, 116, -11, -110, -116)


class Rover:
    def __init__(self):
        self.i2c = machine.I2C(
            0,
            sda=machine.Pin(config.I2C_SDA),
            scl=machine.Pin(config.I2C_SCL),
            freq=config.I2C_FREQ,
        )
        self.addr = config.ROVER_ADDR
        self.base_ok = self.addr in self.i2c.scan()
        if not self.base_ok:
            print("RoverC not found at 0x%02x — check the base and G0/G26." % self.addr)

        self.pmic = None
        if getattr(config, "BATTERY_SENSOR", "none") == "axp192":
            try:
                self.pmic = machine.I2C(
                    1,
                    sda=machine.Pin(getattr(config, "BATTERY_SDA", 21)),
                    scl=machine.Pin(getattr(config, "BATTERY_SCL", 22)),
                    freq=400000,
                )
            except Exception as exc:  # noqa: BLE001 - hardware may vary
                print("AXP192 unavailable:", exc)
                self.pmic = None

        self.led = self._pwm(getattr(config, "LED_PIN", None))
        self.ir = self._pwm(getattr(config, "IR_PIN", None))
        self.actual = [0, 0, 0, 0]
        self.set_head(0.0, 0.0)
        self.set_light(0, 0)

    def _pwm(self, pin):
        if pin is None:
            return None
        try:
            pwm = machine.PWM(machine.Pin(pin), freq=1000)
            pwm.duty(0)
            return pwm
        except Exception as exc:  # noqa: BLE001
            print("PWM on pin %s unavailable: %s" % (pin, exc))
            return None

    def _write(self, reg, values):
        if not self.base_ok:
            return False
        try:
            self.i2c.writeto_mem(self.addr, reg, bytes(values))
            return True
        except OSError as exc:
            print("RoverC I2C error:", exc)
            return False

    def set_motors(self, m1, m2, m3, m4):
        self._write(0x00, [m1 & 0xFF, m2 & 0xFF, m3 & 0xFF, m4 & 0xFF])

    def stop(self):
        """Immediate stop (failsafe / link loss). No ramp."""
        self.actual = [0, 0, 0, 0]
        self.set_motors(0, 0, 0, 0)

    def set_head(self, yaw, pitch):
        pan = roverc.servo_angle(
            yaw, config.YAW_SERVO_CENTER, config.YAW_SERVO_GAIN, config.YAW_SERVO_INVERT
        )
        tilt = roverc.servo_angle(
            pitch, config.PITCH_SERVO_CENTER, config.PITCH_SERVO_GAIN, config.PITCH_SERVO_INVERT
        )
        self._write(0x10 + config.SERVO_YAW_PORT, [pan])
        self._write(0x10 + config.SERVO_PITCH_PORT, [tilt])

    def set_light(self, brightness, vision_mode):
        pwm = self.ir if (vision_mode and self.ir is not None) else self.led
        for other in (self.led, self.ir):
            if other is not None and other is not pwm:
                other.duty(0)
        if pwm is None:
            return
        level = int(round(roverc.clamp(brightness, 0, 100) * 1023 / 100))
        if not getattr(config, "LED_ACTIVE_HIGH", True):
            level = 1023 - level
        pwm.duty(level)

    def battery_voltage(self):
        if self.pmic is None:
            return 0.0
        try:
            data = self.pmic.readfrom_mem(0x34, 0x78, 2)
            # AXP192: 12-bit ADC, 1.1 mV per LSB.
            raw = (data[0] << 4) | data[1]
            return raw * 0.0011
        except OSError:
            return 0.0


def connect_wifi():
    import network

    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    try:
        wlan.config(pm=0xA11140)  # disable Wi-Fi power save: lower control latency
    except Exception:  # noqa: BLE001
        pass
    if not wlan.isconnected():
        print("Connecting to Wi-Fi", config.WIFI_SSID)
        wlan.connect(config.WIFI_SSID, config.WIFI_PASSWORD)
        deadline = time.ticks_ms()
        while not wlan.isconnected():
            if _ticks_diff(time.ticks_ms(), deadline) > 20000:
                raise OSError("Wi-Fi connection timed out")
            time.sleep_ms(250)
    print("Wi-Fi connected:", wlan.ifconfig()[0])
    return wlan


def open_link():
    try:
        addr = socket.getaddrinfo(config.BRIDGE_HOST, config.BRIDGE_PORT)[0][-1]
    except AttributeError:
        addr = (config.BRIDGE_HOST, config.BRIDGE_PORT)
    sock = socket.socket()
    sock.settimeout(5)
    sock.connect(addr)
    sock.settimeout(0.01)
    return sock


def _send(sock, line):
    sock.send((line + "\n").encode())


class TcpLink:
    """One bridge TCP connection. recv() raises OSError(EAGAIN) when idle."""

    eof_on_empty = True

    def __init__(self, sock):
        self.sock = sock

    def send(self, line):
        _send(self.sock, line)

    def recv(self):
        return self.sock.recv(256)

    def close(self):
        try:
            self.sock.close()
        except Exception:  # noqa: BLE001
            pass

    def label(self):
        return "tcp"


class UsbLink:
    """USB CDC serial to the Pi. Newline ASCII, same protocol as TCP."""

    eof_on_empty = False

    def __init__(self):
        import sys
        import uselect
        self._sys = sys
        self._poll = uselect.poll()
        self._poll.register(sys.stdin, uselect.POLLIN)

    def send(self, line):
        self._sys.stdout.write(line + "\n")

    def recv(self):
        if not self._poll.poll(10):
            return b""
        data = self._sys.stdin.read(1)
        if data is None:
            return b""
        return data.encode() if isinstance(data, str) else data

    def close(self):
        pass

    def label(self):
        return "usb"


def run_session(link, rover):
    """Serve one link until it drops or the failsafe fires."""
    buf = b""
    ack = 0
    out_seq = 1
    rover_token = getattr(config, "ROVER_TOKEN", "")
    if rover_token:
        link.send("AUTH,%s" % rover_token)
    link.send("HELLO,%d,hardware,%s" % (out_seq, VERSION))
    out_seq += 1

    now = time.ticks_ms()
    last_drive = now
    last_motor = now
    last_status = 0
    targets = (0, 0, 0, 0)
    drive_active = False
    failsafe_announced = False

    if getattr(config, "DEBUG", False):
        print("Link up:", link.label())

    while True:
        now = time.ticks_ms()

        try:
            chunk = link.recv()
            if not chunk:
                if link.eof_on_empty:
                    raise OSError(104, "bridge closed")
                # USB: no bytes this tick; keep the failsafe/ramp loop running.
                chunk = b""
            if chunk:
                buf += chunk
                if len(buf) > 4096:
                    print("Input buffer overflow; dropping garbage")
                    buf = b""
                while b"\n" in buf:
                    raw, buf = buf.split(b"\n", 1)
                    try:
                        text = raw.decode().strip()
                    except Exception:  # noqa: BLE001 - ignore non-ASCII noise
                        continue
                    msg = roverc.parse_line(text)
                    if msg is None or msg["seq"] <= ack:
                        continue
                    kind = msg["type"]
                    if kind == "DRIVE":
                        targets = roverc.mecanum(msg["linear"], msg["angular"], msg["speedMode"], msg["strafe"])
                        drive_active = msg["linear"] != 0 or msg["angular"] != 0 or msg["strafe"] != 0
                        last_drive = now
                        failsafe_announced = False
                    elif kind == "HEAD":
                        rover.set_head(msg["yaw"], msg["pitch"])
                    elif kind == "LIGHT":
                        rover.set_light(msg["brightness"], msg["visionMode"])
                    ack = msg["seq"]
                    if getattr(config, "DEBUG", False):
                        print("rx", text)
        except OSError as err:
            if _is_timeout(err):
                pass
            else:
                raise

        # Layer 2 failsafe: no DRIVE for 300 ms while moving → stop now.
        if drive_active and _ticks_diff(now, last_drive) > config.FAILSAFE_MS:
            rover.stop()
            targets = (0, 0, 0, 0)
            drive_active = False
            if not failsafe_announced and getattr(config, "FAILSAFE_NOTE", True):
                print("FAILSAFE: no DRIVE for", config.FAILSAFE_MS, "ms — motors stopped")
                failsafe_announced = True

        # Ramp at 50 Hz, braking through zero before reversing.
        if _ticks_diff(now, last_motor) >= config.MOTOR_PERIOD_MS:
            last_motor = now
            for i in range(4):
                rover.actual[i] = roverc.next_wheel_output(
                    rover.actual[i], targets[i], config.MOTOR_RAMP_STEP
                )
            rover.set_motors(*rover.actual)

        # STATUS at 1 Hz, including the last processed sequence.
        if _ticks_diff(now, last_status) >= config.STATUS_INTERVAL_MS:
            last_status = now
            link.send("STATUS,%d,%.2f,%d" % (out_seq, rover.battery_voltage(), ack))
            out_seq = (out_seq + 1) % 1000000000
            gc.collect()


def run_wifi(rover):
    wlan = connect_wifi()
    del wlan
    while True:
        link = None
        try:
            link = TcpLink(open_link())
            run_session(link, rover)
        except OSError as err:
            print("Link lost:", err)
        except Exception as exc:  # noqa: BLE001 - never leave motors running
            print("Unexpected error:", exc)
        finally:
            rover.stop()
            if link is not None:
                link.close()
            time.sleep_ms(1000)


def run_usb(rover):
    while True:
        link = None
        try:
            link = UsbLink()
            run_session(link, rover)
        except Exception as exc:  # noqa: BLE001 - never leave motors running
            print("USB link error:", exc)
        finally:
            rover.stop()
            if link is not None:
                link.close()
            time.sleep_ms(1000)


def main():
    rover = Rover()
    mode = getattr(config, "LINK_MODE", "wifi")
    if mode == "usb":
        run_usb(rover)
    else:
        run_wifi(rover)


main()
