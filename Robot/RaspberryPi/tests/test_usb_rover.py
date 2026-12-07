"""USB wheel forwarding preserves stop and status timeout behavior."""
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hardware import UsbRoverC


class FakePort:
    def __init__(self):
        self.in_waiting = 0
        self.sent = []

    def read(self, count):
        return b""

    def write(self, data):
        self.sent.append(json.loads(data))


class UsbRoverTests(unittest.TestCase):
    def setUp(self):
        self.rover = UsbRoverC()
        self.rover.port = FakePort()
        self.rover.ready = True
        self.rover.last_status = 10

    def test_wheels_and_stop_are_forwarded_at_bounded_rate(self):
        with patch("hardware.time.monotonic", return_value=10):
            self.rover.write((30, -30, 30, -30))
            self.rover.write((30, -30, 30, -30))
        self.assertEqual(len(self.rover.port.sent), 1)
        self.assertEqual(self.rover.port.sent[0]["values"], [127, -127, 127, -127])
        with patch("hardware.time.monotonic", return_value=10.06):
            self.rover.write((0, 0, 0, 0))
        self.assertEqual(self.rover.port.sent[-1]["values"], [0, 0, 0, 0])

    def test_small_commands_are_not_scaled_down_twice(self):
        with patch("hardware.time.monotonic", return_value=10):
            self.rover.write((15, -15, 15, -15))
        values = self.rover.port.sent[-1]["values"]
        self.assertEqual(values, [64, -64, 64, -64])

    def test_stale_status_sends_stop_instead_of_motion(self):
        with patch("hardware.time.monotonic", return_value=13):
            with self.assertRaises(OSError):
                self.rover.write((30, -30, 30, -30))
        self.assertEqual(self.rover.port.sent, [{"type": "stop"}])

    def test_status_requires_both_controller_and_base(self):
        self.rover.buffer = b'{"type":"status","i2cOk":true,"controller":false}\n'
        self.rover._read()
        self.assertFalse(self.rover.ready)


if __name__ == "__main__":
    unittest.main()
