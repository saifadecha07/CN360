"""Pi self-diagnostics for /health (outside Protocol v1: plain JSON on the same origin).

Everything here is read-only and must never raise: a missing file means "unknown", not a crash.
The decode functions are pure so they can be unit-tested off the Pi.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Optional

# get_throttled bits (https://www.raspberrypi.com/documentation/computers/os.html#get_throttled)
NOW_BITS = {0: "under_voltage", 1: "freq_capped", 2: "throttled", 3: "soft_temp_limit"}
EVER_BITS = {16: "under_voltage", 17: "freq_capped", 18: "throttled", 19: "soft_temp_limit"}

TEMP_WARN_C = 75.0
TEMP_CRIT_C = 82.0
DISK_WARN_FREE = 0.05


def decode_throttled(value: int) -> dict:
    """0x50005 → {"now": [...], "since_boot": [...]}."""
    return {
        "raw": f"0x{value:x}",
        "now": [name for bit, name in NOW_BITS.items() if value & (1 << bit)],
        "since_boot": [name for bit, name in EVER_BITS.items() if value & (1 << bit)],
    }


def parse_throttled(text: str) -> Optional[int]:
    """Accepts 'throttled=0x50000' (vcgencmd) or '50000' (sysfs hex)."""
    t = text.strip().split("=")[-1].strip()
    try:
        return int(t, 16)
    except ValueError:
        return None


def read_throttled() -> Optional[int]:
    sysfs = Path("/sys/devices/platform/soc/soc:firmware/get_throttled")
    try:
        if sysfs.exists():
            return parse_throttled(sysfs.read_text())
    except OSError:
        pass
    try:
        out = subprocess.run(["vcgencmd", "get_throttled"], capture_output=True, text=True, timeout=2)
        return parse_throttled(out.stdout) if out.returncode == 0 else None
    except (OSError, subprocess.SubprocessError):
        return None


def read_temp_c() -> Optional[float]:
    try:
        return int(Path("/sys/class/thermal/thermal_zone0/temp").read_text()) / 1000.0
    except (OSError, ValueError):
        return None


def read_uptime_s() -> Optional[float]:
    try:
        return float(Path("/proc/uptime").read_text().split()[0])
    except (OSError, ValueError, IndexError):
        return None


def disk_free_ratio(path: str = "/") -> Optional[float]:
    try:
        u = shutil.disk_usage(path)
        return u.free / u.total if u.total else None
    except OSError:
        return None


def dist_ok(dist: Optional[Path]) -> bool:
    """A UI build that survived the SD card: index.html and at least one non-empty asset."""
    if not dist:
        return False
    try:
        index = dist / "index.html"
        assets = [p for p in (dist / "assets").iterdir() if p.is_file()]
        return index.stat().st_size > 0 and bool(assets) and all(p.stat().st_size > 0 for p in assets)
    except OSError:
        return False


def problems(h: dict) -> list[dict]:
    """Operator-facing issues, most severe first. level: err | warn."""
    out: list[dict] = []
    thr = h.get("power") or {}
    if "under_voltage" in thr.get("now", []):
        out.append({"level": "err", "code": "under_voltage",
                    "text": "Under-voltage now — the Pi may reboot. Servos are paused."})
    elif "under_voltage" in thr.get("since_boot", []):
        out.append({"level": "warn", "code": "under_voltage_seen",
                    "text": "Under-voltage happened since boot — use a 5 V 3 A supply and power the servos separately."})
    temp = h.get("temp_c")
    if temp is not None and temp >= TEMP_CRIT_C:
        out.append({"level": "err", "code": "hot", "text": f"Pi at {temp:.0f} °C — throttling. Let it cool."})
    elif temp is not None and temp >= TEMP_WARN_C:
        out.append({"level": "warn", "code": "warm", "text": f"Pi at {temp:.0f} °C."})
    if h.get("camera") == "down":
        out.append({"level": "err", "code": "camera_server", "text": "Camera server (MediaMTX) is not responding."})
    if not h.get("ui_ok", True):
        out.append({"level": "err", "code": "ui_corrupt", "text": "UI files on the SD card are damaged — reinstall."})
    free = h.get("disk_free")
    if free is not None and free < DISK_WARN_FREE:
        out.append({"level": "warn", "code": "disk", "text": f"SD card almost full ({free * 100:.0f} % free)."})
    order = {"err": 0, "warn": 1}
    return sorted(out, key=lambda p: order[p["level"]])


def snapshot(*, hardware: dict, camera: str, operator: bool, dist: Optional[Path], started: float) -> dict:
    thr = read_throttled()
    h = {
        "at": time.time(),
        "uptime_s": read_uptime_s(),
        "server_uptime_s": round(time.monotonic() - started, 1),
        "power": decode_throttled(thr) if thr is not None else None,
        "temp_c": read_temp_c(),
        "disk_free": disk_free_ratio(),
        "camera": camera,           # up | down | unknown
        "hardware": hardware,       # {"pantilt": bool, "light": bool, "drive": bool}
        "operator": operator,
        "ui_ok": dist_ok(dist),
        "pid": os.getpid(),
    }
    h["problems"] = problems(h)
    return h
