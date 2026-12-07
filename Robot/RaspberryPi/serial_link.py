#!/usr/bin/env python3
"""Serial ⇄ TCP adapter for the USB-connected RoverC.

The M5StickC speaks the same newline ASCII protocol over USB as it does over
Wi-Fi. This adapter makes the USB port look like a rover dialling the Node
bridge, so the bridge and the browser need no special mode:

    M5StickC (USB) ── /dev/ttyACM0 ── this script ── 127.0.0.1:8766 ── bridge

Run it as the veil-serial-link service (install-serial-link.sh). Env/args:
    SERIAL_PORT=/dev/ttyACM0  SERIAL_BAUD=115200
    BRIDGE_HOST=127.0.0.1     BRIDGE_PORT=8766
"""

from __future__ import annotations

import argparse
import os
import select
import socket
import sys
import time

try:
    import serial
except ImportError:
    print("pyserial is missing: sudo apt-get install -y python3-serial", file=sys.stderr)
    raise SystemExit(1)


def log(message: str) -> None:
    print(time.strftime("%H:%M:%S"), message, file=sys.stderr, flush=True)


def env(name: str, default: str) -> str:
    return os.environ.get(name, default)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Forward the M5StickC USB serial link to the VEIL bridge")
    p.add_argument("--serial", default=env("SERIAL_PORT", "/dev/ttyACM0"))
    p.add_argument("--baud", type=int, default=int(env("SERIAL_BAUD", "115200")))
    p.add_argument("--bridge-host", default=env("BRIDGE_HOST", "127.0.0.1"))
    p.add_argument("--bridge-port", type=int, default=int(env("BRIDGE_PORT", "8766")))
    return p.parse_args()


def open_serial(path: str, baud: int) -> serial.Serial:
    return serial.Serial(
        path,
        baudrate=baud,
        timeout=0,
        write_timeout=1,
        dsrdtr=False,
        rtscts=False,
        exclusive=False,
    )


def open_bridge(host: str, port: int) -> socket.socket:
    sock = socket.create_connection((host, port), timeout=5)
    sock.setblocking(False)
    return sock


def run(args: argparse.Namespace) -> None:
    ser: serial.Serial | None = None
    sock: socket.socket | None = None
    try:
        ser = open_serial(args.serial, args.baud)
        sock = open_bridge(args.bridge_host, args.bridge_port)
        log(f"serial {args.serial} @ {args.baud} ↔ tcp {args.bridge_host}:{args.bridge_port}")

        while True:
            readable, _, _ = select.select([ser.fileno(), sock], [], [], 0.2)
            if ser.fileno() in readable:
                data = ser.read(ser.in_waiting or 1)
                if data:
                    sock.sendall(data)
            if sock in readable:
                data = sock.recv(4096)
                if not data:
                    raise ConnectionError("bridge closed the connection")
                ser.write(data)
                ser.flush()
    finally:
        if sock is not None:
            try:
                sock.close()
            except OSError:
                pass
        if ser is not None:
            try:
                ser.close()
            except Exception:  # noqa: BLE001 - closing a vanished USB device can raise
                pass


def main() -> None:
    args = parse_args()
    while True:
        try:
            run(args)
        except KeyboardInterrupt:
            return
        except Exception as exc:  # noqa: BLE001 - keep the robot link alive across reconnects
            log(f"link lost: {exc}; retrying in 2 s")
            time.sleep(2)


if __name__ == "__main__":
    main()
