"""Tests for Robot/RaspberryPi/protocol.py.

    python3 -m unittest TestTools/test_protocol.py      (or: pytest TestTools)
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "Robot" / "RaspberryPi"))
import protocol as p  # noqa: E402


class ParseValid(unittest.TestCase):
    # Lines exactly as UI/src/services/protocol.ts encodes them.
    def test_drive_from_ui(self):
        self.assertEqual(p.parse("DRIVE,12,0.50,-0.25,2"), p.Drive(12, 0.5, -0.25, 2, 0.0))

    def test_drive_with_strafe(self):
        self.assertEqual(p.parse("DRIVE,13,0.00,0.00,1,-0.40"), p.Drive(13, 0.0, 0.0, 1, -0.4))

    def test_head_from_ui(self):
        self.assertEqual(p.parse("HEAD,4,12.5,-3.0,0.0"), p.Head(4, 12.5, -3.0, 0.0))

    def test_light_from_ui(self):
        self.assertEqual(p.parse("LIGHT,9,60"), p.Light(9, 60))
        self.assertEqual(p.parse("LIGHT,10,0"), p.Light(10, 0))

    def test_trailing_newline(self):
        self.assertEqual(p.parse("LIGHT,1,5\n"), p.Light(1, 5))


class ParseClamp(unittest.TestCase):
    def test_drive_clamped(self):
        d = p.parse("DRIVE,1,9,-9,7,3")
        self.assertEqual((d.linear, d.angular, d.speed_mode, d.strafe), (1, -1, 1, 1))

    def test_head_clamped(self):
        h = p.parse("HEAD,1,400,-90,60")
        self.assertEqual((h.yaw, h.pitch, h.roll), (80, -80, 45))

    def test_light_clamped_and_rounded(self):
        self.assertEqual(p.parse("LIGHT,1,140").level, 100)
        self.assertEqual(p.parse("LIGHT,1,-5").level, 0)
        self.assertEqual(p.parse("LIGHT,1,49.6").level, 50)


class ParseMalformed(unittest.TestCase):
    def test_rejected(self):
        for line in [
            None, "", "DRIVE", "DRIVE,1", "DRIVE,1,0.5,0", "DRIVE,1,0,0,1,0,9",
            "DRIVE,x,0,0,1", "DRIVE,-1,0,0,1", "DRIVE,1.5,0,0,1", "DRIVE,1,nan,0,1", "DRIVE,1,inf,0,1",
            "HEAD,1,1,2", "LIGHT,1,50,1", "LIGHT,1,abc", "STATUS,1,8.2,1", "FOO,1,2",
            "LIGHT,1," + "1" * 200,
        ]:
            self.assertIsNone(p.parse(line), line)


class Seq(unittest.TestCase):
    def test_stale_and_duplicate_dropped(self):
        g = p.SeqGate()
        self.assertTrue(g.accept(1))
        self.assertTrue(g.accept(3))
        self.assertFalse(g.accept(3))
        self.assertFalse(g.accept(2))
        g.reset()
        self.assertTrue(g.accept(1))


class Mecanum(unittest.TestCase):
    def test_forward(self):
        self.assertEqual(p.mecanum(1, 0, 0, 127), (-127, -127, -127, -127))

    def test_rotate_right(self):
        self.assertEqual(p.mecanum(0, 1, 0, 64), (-64, 64, -64, 64))

    def test_strafe_right(self):
        self.assertEqual(p.mecanum(0, 0, 1, 100), (100, -100, -100, 100))

    def test_saturates(self):
        self.assertTrue(all(-127 <= w <= 127 for w in p.mecanum(1, 1, 1, 127)))

    def test_stop(self):
        self.assertEqual(p.mecanum(0, 0, 0, 127), (0, 0, 0, 0))


if __name__ == "__main__":
    unittest.main()
