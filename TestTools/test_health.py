"""Tests for Robot/RaspberryPi/health.py (pure parts; no Pi needed).

    python3 -m unittest TestTools/test_health.py
"""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "Robot" / "RaspberryPi"))
import health  # noqa: E402


class Throttled(unittest.TestCase):
    def test_parse_vcgencmd_and_sysfs(self):
        self.assertEqual(health.parse_throttled("throttled=0x50000\n"), 0x50000)
        self.assertEqual(health.parse_throttled("50005"), 0x50005)
        self.assertIsNone(health.parse_throttled("error"))

    def test_decode(self):
        d = health.decode_throttled(0x50005)
        self.assertEqual(d["now"], ["under_voltage", "throttled"])
        self.assertEqual(d["since_boot"], ["under_voltage", "throttled"])
        self.assertEqual(health.decode_throttled(0)["now"], [])

    def test_value_seen_on_this_robot(self):
        # 2026-11-12: Pi powered from a laptop USB-C port, servos moving.
        d = health.decode_throttled(0x50000)
        self.assertEqual((d["now"], d["since_boot"]), ([], ["under_voltage", "throttled"]))


class Problems(unittest.TestCase):
    def base(self, **kw):
        h = {"power": health.decode_throttled(0), "temp_c": 50.0, "camera": "up", "ui_ok": True, "disk_free": 0.5}
        h.update(kw)
        return h

    def codes(self, h):
        return [p["code"] for p in health.problems(h)]

    def test_healthy(self):
        self.assertEqual(health.problems(self.base()), [])

    def test_undervoltage_now_beats_history(self):
        self.assertEqual(self.codes(self.base(power=health.decode_throttled(0x50005))), ["under_voltage"])

    def test_undervoltage_history_is_a_warning(self):
        p = health.problems(self.base(power=health.decode_throttled(0x50000)))
        self.assertEqual([(x["code"], x["level"]) for x in p], [("under_voltage_seen", "warn")])

    def test_errors_sort_before_warnings(self):
        h = self.base(power=health.decode_throttled(0x10000), camera="down", temp_c=77.0, ui_ok=False, disk_free=0.01)
        levels = [p["level"] for p in health.problems(h)]
        self.assertEqual(levels, sorted(levels, key=lambda l: l != "err"))
        self.assertIn("camera_server", self.codes(h))
        self.assertIn("ui_corrupt", self.codes(h))

    def test_unknown_values_are_not_problems(self):
        self.assertEqual(health.problems({"power": None, "temp_c": None, "camera": "unknown", "disk_free": None}), [])


class DistCheck(unittest.TestCase):
    def test_detects_power_cut_damage(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "assets").mkdir()
            (root / "index.html").write_text("<!doctype html>")
            (root / "assets" / "a.js").write_text("x")
            self.assertTrue(health.dist_ok(root))
            (root / "assets" / "b.js").write_text("")      # 0-byte file left by a power cut
            self.assertFalse(health.dist_ok(root))
            (root / "assets" / "b.js").unlink()
            (root / "index.html").write_text("")
            self.assertFalse(health.dist_ok(root))
        self.assertFalse(health.dist_ok(None))


if __name__ == "__main__":
    unittest.main()
