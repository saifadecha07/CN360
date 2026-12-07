"""Pure-logic tests for the RoverC firmware. Run on a PC: python3 -m unittest discover -s Robot/ESP32/tests"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import roverc  # noqa: E402


class ParseTests(unittest.TestCase):
    def test_drive(self):
        msg = roverc.parse_line("DRIVE,7,0.5,-0.2,2")
        self.assertEqual(msg["type"], "DRIVE")
        self.assertEqual(msg["seq"], 7)
        self.assertAlmostEqual(msg["linear"], 0.5)
        self.assertAlmostEqual(msg["angular"], -0.2)
        self.assertEqual(msg["speedMode"], 2)

    def test_drive_strafe_is_optional(self):
        self.assertEqual(roverc.parse_line("DRIVE,7,0.5,-0.2,2")["strafe"], 0.0)
        msg = roverc.parse_line("DRIVE,8,0,0,1,-0.75")
        self.assertAlmostEqual(msg["strafe"], -0.75)
        self.assertEqual(roverc.parse_line("DRIVE,9,0,0,1,7")["strafe"], 1.0)
        self.assertIsNone(roverc.parse_line("DRIVE,9,0,0,1,nan"))

    def test_drive_is_clamped(self):
        msg = roverc.parse_line("DRIVE,1,9,-9,1")
        self.assertEqual(msg["linear"], 1.0)
        self.assertEqual(msg["angular"], -1.0)
        self.assertEqual(msg["speedMode"], 1)

    def test_head_is_clamped_and_roll_kept(self):
        msg = roverc.parse_line("HEAD,3,200,-90,12.5")
        self.assertEqual(msg["yaw"], 90.0)
        self.assertEqual(msg["pitch"], -45.0)
        self.assertEqual(msg["roll"], 12.5)

    def test_light_rounds(self):
        msg = roverc.parse_line("LIGHT,4,71.6,1")
        self.assertEqual(msg["brightness"], 72)
        self.assertEqual(msg["visionMode"], 1)

    def test_light_single_level(self):
        msg = roverc.parse_line("LIGHT,5,40")
        self.assertEqual(msg["brightness"], 40)
        self.assertEqual(msg["visionMode"], 0)
        self.assertEqual(roverc.parse_line("LIGHT,6,0")["brightness"], 0)

    def test_rejects_malformed(self):
        for line in [
            "",
            "NOPE,1,0",
            "DRIVE,1,0.5,0",
            "DRIVE,notaseq,0,0,1",
            "DRIVE,-1,0,0,1",
            "HEAD,1,1,2",
            "LIGHT,1,50,2,extra",
            "DRIVE,1,nan,0,1",
            None,
        ]:
            self.assertIsNone(roverc.parse_line(line), line)

    def test_unknown_type(self):
        self.assertIsNone(roverc.parse_line("STATUS,1,8.2,1"))


class MecanumTests(unittest.TestCase):
    def test_forward_full_in_mode_2(self):
        self.assertEqual(roverc.mecanum(1, 0, 2), (127, 127, 127, 127))

    def test_strafe_right_full_in_mode_2(self):
        # M5 setSpeed(x, 0, 0): M1 +x, M2 -x, M3 -x, M4 +x.
        self.assertEqual(roverc.mecanum(0, 0, 2, 1), (127, -127, -127, 127))

    def test_backward_full_in_mode_2(self):
        self.assertEqual(roverc.mecanum(-1, 0, 2), (-127, -127, -127, -127))

    def test_turn_right_full_in_mode_2(self):
        self.assertEqual(roverc.mecanum(0, 1, 2), (-127, 127, -127, 127))

    def test_mode_1_is_60_percent(self):
        self.assertEqual(roverc.mecanum(1, 0, 1), (76, 76, 76, 76))

    def test_combined_is_bounded(self):
        for linear in (-1, -0.3, 0, 0.4, 1):
            for angular in (-1, 0, 1):
                for wheel in roverc.mecanum(linear, angular, 2):
                    self.assertGreaterEqual(wheel, -127)
                    self.assertLessEqual(wheel, 127)

    def test_zero_stops(self):
        self.assertEqual(roverc.mecanum(0, 0, 2), (0, 0, 0, 0))


class ServoTests(unittest.TestCase):
    def test_centre_and_gain(self):
        self.assertEqual(roverc.servo_angle(0, 90, 0.5), 90)
        self.assertEqual(roverc.servo_angle(90, 90, 0.5), 135)
        self.assertEqual(roverc.servo_angle(-90, 90, 0.5), 45)

    def test_invert(self):
        self.assertEqual(roverc.servo_angle(90, 90, 0.5, invert=True), 45)

    def test_clamped_to_servo_range(self):
        self.assertEqual(roverc.servo_angle(360, 90, 2), 180)
        self.assertEqual(roverc.servo_angle(-360, 90, 2), 0)


class RampTests(unittest.TestCase):
    def test_step_towards(self):
        self.assertEqual(roverc.step_towards(0, 127, 18), 18)
        self.assertEqual(roverc.step_towards(10, 127, 18), 28)
        self.assertEqual(roverc.step_towards(-10, -127, 18), -28)
        self.assertEqual(roverc.step_towards(5, 0, 18), 0)

    def test_reverse_brakes_through_zero(self):
        self.assertEqual(roverc.next_wheel_output(10, -127, 18), 0)
        self.assertEqual(roverc.next_wheel_output(0, -127, 18), -18)
        self.assertEqual(roverc.next_wheel_output(-127, 0, 18), -109)

    def test_same_direction_ramps(self):
        self.assertEqual(roverc.next_wheel_output(0, 127, 18), 18)
        self.assertEqual(roverc.next_wheel_output(120, 127, 18), 127)


if __name__ == "__main__":
    unittest.main()
