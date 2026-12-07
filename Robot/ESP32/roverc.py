"""Pure protocol and RoverC math. No MicroPython imports, so this runs on a PC.

The M5StickC firmware (code.py) imports this file; the unit tests in tests/ run
it with CPython. RoverC-Pro register map (M5Stack K036-B):
  I2C 0x38, motor speeds INT8 at 0x00..0x03, servo angles UINT8 at 0x10..0x11.
"""

YAW_LIMIT = 90.0
PITCH_LIMIT = 45.0
ROLL_LIMIT = 45.0


def clamp(value, low, high):
    try:
        value = float(value)
    except (TypeError, ValueError):
        value = 0.0
    if value != value:  # NaN
        value = 0.0
    return max(low, min(high, value))


def clamp_int(value, low, high):
    return int(round(clamp(value, low, high)))


def _number(text):
    """Finite float or None. Rejects NaN/Infinity, which would poison mixing."""
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    if value != value or value in (float("inf"), float("-inf")):
        return None
    return value


def parse_line(raw):
    """Parse 'DRIVE|HEAD|LIGHT,<seq>,...' or return None. Never raises."""
    if not isinstance(raw, str):
        return None
    line = raw.strip()
    if not line:
        return None
    parts = line.split(",")
    if len(parts) < 2:
        return None
    try:
        seq = int(parts[1])
    except (TypeError, ValueError):
        return None
    if seq < 0:
        return None

    name = parts[0]
    if name == "DRIVE":
        # 5 fields, or 6 with the optional strafe (mecanum slide, + = right).
        if len(parts) not in (5, 6):
            return None
        linear = _number(parts[2])
        angular = _number(parts[3])
        mode = _number(parts[4])
        strafe = _number(parts[5]) if len(parts) == 6 else 0.0
        if linear is None or angular is None or mode is None or strafe is None:
            return None
        return {
            "type": "DRIVE",
            "seq": seq,
            "linear": clamp(linear, -1.0, 1.0),
            "angular": clamp(angular, -1.0, 1.0),
            "speedMode": 2 if int(mode) == 2 else 1,
            "strafe": clamp(strafe, -1.0, 1.0),
        }

    if name == "HEAD":
        if len(parts) != 5:
            return None
        yaw = _number(parts[2])
        pitch = _number(parts[3])
        roll = _number(parts[4])
        if yaw is None or pitch is None or roll is None:
            return None
        return {
            "type": "HEAD",
            "seq": seq,
            "yaw": clamp(yaw, -YAW_LIMIT, YAW_LIMIT),
            "pitch": clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT),
            "roll": clamp(roll, -ROLL_LIMIT, ROLL_LIMIT),
        }

    if name == "LIGHT":
        # LIGHT,<seq>,<level 0..100> (0 = off). The legacy 4-field form
        # LIGHT,<seq>,<brightness>,<vision 0|1> is still accepted.
        if len(parts) not in (3, 4):
            return None
        brightness = _number(parts[2])
        vision = _number(parts[3]) if len(parts) == 4 else 0
        if brightness is None or vision is None:
            return None
        return {
            "type": "LIGHT",
            "seq": seq,
            "brightness": clamp_int(brightness, 0, 100),
            "visionMode": 1 if int(vision) else 0,
        }

    return None


def mecanum(linear, angular, speed_mode=1, strafe=0.0):
    """Protocol linear/angular/strafe → RoverC's four wheel speeds (-127..127).

    Uses M5Stack's official setSpeed(x=strafe, y=forward, z=rotate) mixing.
    Strafe is the optional 6th DRIVE field (+ = slide right). Speed mode 1 caps at 60%.
    """
    scale = 1.0 if speed_mode == 2 else 0.6
    y = int(round(clamp(linear, -1.0, 1.0) * scale * 127))
    z = int(round(clamp(angular, -1.0, 1.0) * scale * 127))
    x = int(round(clamp(strafe, -1.0, 1.0) * scale * 127))

    def wheel(v):
        return max(-127, min(127, v))

    # Registers 0x00..0x03 = M1, M2, M3, M4 (the library fills 0,1,3,2).
    return (
        wheel(y + x - z),  # M1
        wheel(y - x + z),  # M2
        wheel(y - x - z),  # M3
        wheel(y + x + z),  # M4
    )


def servo_angle(value, center, gain, invert=False):
    """Protocol degrees → servo angle 0..180, with calibration per axis."""
    sign = -1.0 if invert else 1.0
    return clamp_int(center + value * gain * sign, 0, 180)


def step_towards(current, target, step):
    """Move an int8 wheel speed towards target by at most `step`."""
    step = abs(int(step))
    if current < target:
        return min(target, current + step)
    if current > target:
        return max(target, current - step)
    return target


def next_wheel_output(current, target, step):
    """Ramp normally, but brake to zero first when the direction reverses.

    The RoverC can brown out the ESP32 on a fast direction change, especially at
    low battery. Going through zero costs a few 20 ms ticks and avoids it.
    """
    if target and current and (target > 0) != (current > 0):
        return step_towards(current, 0, step)
    return step_towards(current, target, step)
