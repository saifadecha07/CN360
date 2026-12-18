"""CN360 Command Protocol v1 — parse, validate and clamp. No I/O.

Accepts exactly what UI/src/services/protocol.ts produces (see _docs/protocol.md):

    DRIVE,<seq>,<linear -1..1>,<angular -1..1>,<speed_mode 1|2>[,<strafe -1..1>]
    HEAD,<seq>,<yaw deg>,<pitch deg>,<roll deg>
    LIGHT,<seq>,<level 0..100>                      (0 = off)

Parsing never raises. Malformed lines return None and the caller counts them.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Optional, Union

# Same values as LIMITS in UI/src/services/protocol.ts. The robot clamps again.
YAW = (-80.0, 80.0)      # pan servo, 160° sweep
PITCH = (-80.0, 80.0)    # tilt servo, 160° sweep
ROLL = (-45.0, 45.0)
LIGHT = (0, 100)
MAX_LINE = 128


@dataclass(frozen=True)
class Drive:
    seq: int
    linear: float
    angular: float
    speed_mode: int
    strafe: float = 0.0


@dataclass(frozen=True)
class Head:
    seq: int
    yaw: float
    pitch: float
    roll: float


@dataclass(frozen=True)
class Light:
    seq: int
    level: int


Command = Union[Drive, Head, Light]


def clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else hi if v > hi else v


def _num(s: str) -> Optional[float]:
    try:
        v = float(s)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def parse(raw: object) -> Optional[Command]:
    """One protocol line → a clamped command, or None if malformed."""
    if not isinstance(raw, str) or len(raw) > MAX_LINE:
        return None
    parts = raw.strip().split(",")
    if len(parts) < 3:
        return None
    try:
        seq = int(parts[1])
    except ValueError:
        return None
    if seq < 0:
        return None
    nums = [_num(p) for p in parts[2:]]
    if any(n is None for n in nums):
        return None
    kind = parts[0]

    if kind == "DRIVE" and len(nums) in (3, 4):
        linear, angular, mode = nums[0], nums[1], nums[2]
        strafe = nums[3] if len(nums) == 4 else 0.0
        return Drive(seq, clamp(linear, -1, 1), clamp(angular, -1, 1), 2 if mode == 2 else 1, clamp(strafe, -1, 1))
    if kind == "HEAD" and len(nums) == 3:
        return Head(seq, clamp(nums[0], *YAW), clamp(nums[1], *PITCH), clamp(nums[2], *ROLL))
    if kind == "LIGHT" and len(nums) == 1:
        return Light(seq, int(round(clamp(nums[0], *LIGHT))))
    return None


class SeqGate:
    """Drops commands whose seq is not newer than the last accepted one."""

    def __init__(self) -> None:
        self.last = 0

    def reset(self) -> None:
        self.last = 0

    def accept(self, seq: int) -> bool:
        if seq <= self.last:
            return False
        self.last = seq
        return True


def mecanum(linear: float, angular: float, strafe: float, max_speed: int) -> tuple[int, int, int, int]:
    """M5-RoverC setSpeed(x=strafe, y=forward, z=rotate) mixing → wheel[0..3] in -127..127.

    Matches _docs/pi-pinout.md (strafe 0: w0 = y - z, w1 = y + z, w2 = y - z, w3 = y + z).
    The register → physical wheel order still has to be measured (H-1).
    """
    # The RoverC chassis in this build has its forward motor polarity reversed
    # relative to the protocol/UI convention (linear + = forward). Keep the
    # public command semantics stable and correct the physical axis here.
    y = -linear * max_speed
    x = strafe * max_speed
    z = angular * max_speed
    raw = (y + x - z, y - x + z, y - x - z, y + x + z)
    return tuple(int(round(clamp(v, -127, 127))) for v in raw)  # type: ignore[return-value]
