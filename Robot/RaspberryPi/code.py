#!/usr/bin/env python3
"""CN360 robot server for the Raspberry Pi (_docs/system-design.md §7).

One origin for everything VEIL needs:
  /            the built UI (UI/dist)
  /ws          CN360 Protocol v1 (one operator at a time)
  /cam/whep    proxied to MediaMTX on localhost (WebRTC media itself goes UDP 8189 direct)

  python3 code.py [--port 8443 --cert c.pem --key k.pem] [--http-port 8080] [--dist ../../UI/dist] [--mock]

Safety: the drive loop runs in its own thread at 50 Hz and writes all four wheels every
tick. No DRIVE for 300 ms, or the operator socket closing → wheels 0. The RoverC also
stops on its own when I2C goes quiet (failsafe layer 2).
"""
from __future__ import annotations

import argparse
import asyncio
import os
import logging
import signal
import ssl
import subprocess
import threading
import time
from pathlib import Path
from typing import Optional

from aiohttp import ClientSession, ClientTimeout, WSMsgType, web

import health
import protocol as proto
from hardware import ActLed, ConnectionLeds, PanTilt, RoverC, UsbRoverC

VERSION = "cn360-pi/0.1"
FAILSAFE_S = 0.300
DRIVE_HZ = 50
# speed_mode → max wheel value. Proposal from system-design.md §9 (1 = 50 %, 2 = 100 %), pending team decision.
MAX_SPEED = {1: 64, 2: 127}

log = logging.getLogger("cn360")


class DriveLoop:
    """50 Hz I2C writer with failsafe layer 1. Independent of the asyncio loop."""

    def __init__(self, rover: RoverC | UsbRoverC | None) -> None:
        self.rover = rover
        self.lock = threading.Lock()
        self.cmd: Optional[proto.Drive] = None
        self.at = 0.0
        self.generation = 0
        self.alive = True
        self.thread = threading.Thread(target=self._run, name="drive", daemon=True)

    def start(self) -> None:
        self.thread.start()

    def set(self, cmd: proto.Drive, generation: int) -> None:
        with self.lock:
            self.cmd, self.at, self.generation = cmd, time.monotonic(), generation

    def stop(self) -> None:
        with self.lock:
            self.cmd = None

    def _run(self) -> None:
        moving = False
        retry_at = 0.0
        usb = self.rover if isinstance(self.rover, UsbRoverC) else None
        period = 1.0 / DRIVE_HZ
        while self.alive:
            t0 = time.monotonic()
            if usb and usb.port is None:
                self.stop()
                if t0 >= retry_at:
                    usb.open()
                    retry_at = time.monotonic() + 2
            with self.lock:
                cmd, at = self.cmd, self.at
                if usb and self.generation != usb.generation:
                    cmd = None
            if cmd is None or t0 - at > FAILSAFE_S:
                if moving and cmd is not None:
                    log.warning("failsafe: no DRIVE for %d ms, wheels stopped", FAILSAFE_S * 1000)
                wheels = (0, 0, 0, 0)
            else:
                wheels = proto.mecanum(cmd.linear, cmd.angular, cmd.strafe, MAX_SPEED[cmd.speed_mode])
            moving = any(wheels)
            if self.rover:
                try:
                    self.rover.write(wheels)
                except OSError as e:
                    log.warning("RoverC write failed: %s", e)
                    if usb:
                        self.stop()
                        usb.close()
            time.sleep(max(0.0, period - (time.monotonic() - t0)))

    def close(self) -> None:
        self.alive = False
        self.thread.join(timeout=3)


class Robot:
    def __init__(self, mock: bool) -> None:
        self.mock = mock
        self.pantilt: Optional[PanTilt] = None
        self.led: Optional[ActLed] = None
        self.rover: RoverC | UsbRoverC | None = None
        if not mock:
            pt, led = PanTilt(), ActLed()
            rv = UsbRoverC() if os.environ.get("CN360_ROVER_LINK") == "usb" else RoverC()
            self.pantilt = pt if pt.open() else None
            self.led = led if led.open() else None
            self.rover = rv if isinstance(rv, UsbRoverC) or rv.open() else None
        log.info("hardware: pan/tilt=%s  light=%s  drive=%s",
                 *("ok" if x else ("mock" if mock else "absent") for x in (self.pantilt, self.led, self.rover)))
        self.drive = DriveLoop(self.rover)
        self.drive.start()

    def drive_available(self) -> bool:
        if isinstance(self.rover, UsbRoverC):
            return self.rover.generation > 0 and self.rover.ready and time.monotonic() - self.rover.last_status < 2
        return self.mock or self.rover is not None

    def drive_generation(self) -> int:
        return self.rover.generation if isinstance(self.rover, UsbRoverC) else 0

    def apply(self, cmd: proto.Command, generation: int) -> None:
        if isinstance(cmd, proto.Drive):
            if self.drive_available():
                self.drive.set(cmd, generation)
            else:
                self.drive.stop()
        elif isinstance(cmd, proto.Head):
            if self.pantilt:
                self.pantilt.set_head(cmd.yaw, cmd.pitch)
        elif isinstance(cmd, proto.Light):
            if self.led:
                self.led.set_level(cmd.level)

    def close(self) -> None:
        self.drive.close()
        for part in (self.rover, self.pantilt, self.led):
            if part:
                part.close()


class Link:
    """State of the single operator connection."""

    def __init__(self) -> None:
        self.ws: Optional[web.WebSocketResponse] = None
        self.connected_at = 0.0
        self.gate = proto.SeqGate()
        self.ack = 0
        self.out = 0
        self.invalid = 0
        self.generation = 0
        self.drive_was_ready = False

    def next_seq(self) -> int:
        self.out += 1
        return self.out


ROBOT = web.AppKey("robot", Robot)
LINK = web.AppKey("link", Link)
HTTP = web.AppKey("http", ClientSession)
STARTED = time.monotonic()


def origin_allowed(request: web.Request) -> bool:
    origin = request.headers.get("Origin")
    if origin is None or origin == f"{request.scheme}://{request.host}":
        return True
    allowed = os.environ.get("CN360_ALLOW_ORIGINS", "").split(",")
    return origin in {entry.strip() for entry in allowed if entry.strip()}


async def ws_handler(request: web.Request) -> web.WebSocketResponse:
    robot, link = request.app[ROBOT], request.app[LINK]
    if not origin_allowed(request):
        raise web.HTTPForbidden()
    ws = web.WebSocketResponse(protocols=("veil-v1",), heartbeat=5.0, max_msg_size=4096)
    await ws.prepare(request)
    generation = robot.drive_generation()
    drive_ready = robot.drive_available()
    old = link.ws
    if old is not None and not old.closed:
        if request.query.get("takeover") != "1":
            log.info("rejected second operator from %s", request.remote)
            await ws.close(code=1013, message=b"Another operator is already connected")
            return ws
        # Explicit takeover: stop the wheels first, then hand over. 4001 tells the old tab
        # not to grab control back on its own.
        robot.drive.stop()
        link.ws = None
        log.info("operator takeover from %s", request.remote)
        await old.close(code=4001, message=b"Control taken over by another operator")

    link.ws, link.ack, link.invalid = ws, 0, 0
    link.connected_at = time.monotonic()
    link.generation = generation
    link.drive_was_ready = drive_ready
    link.gate.reset()
    log.info("operator connected from %s (drive=%s)", request.remote, "ready" if drive_ready else "standby")
    await ws.send_str(f"HELLO,{link.next_seq()},{'mock' if robot.mock else 'hardware'},{VERSION}")
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            now_ready = robot.drive_available()
            if generation != robot.drive_generation() or (drive_ready and not now_ready) or (not drive_ready and now_ready):
                await ws.close(code=1012, message=b"RoverC state changed")
                break
            for line in msg.data.splitlines():
                cmd = proto.parse(line)
                if cmd is None:
                    link.invalid += 1
                    log.debug("dropped invalid line %r", line[:64])
                    continue
                if not link.gate.accept(cmd.seq):
                    continue
                robot.apply(cmd, generation)
                link.ack = cmd.seq
    finally:
        # Only the current operator's exit stops the wheels; a replaced one must not stop the new operator.
        if link.ws is ws:
            link.ws = None
            robot.drive.stop()
            log.info("operator disconnected (invalid lines: %d), wheels stopped", link.invalid)
        else:
            log.info("previous operator closed after takeover")
    return ws


def connected_to_veil() -> bool:
    try:
        result = subprocess.run(
            ["nmcli", "-t", "-e", "no", "-f", "IN-USE,SSID", "device", "wifi", "list", "--rescan", "no"],
            capture_output=True, text=True, timeout=2, check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return result.returncode == 0 and "*:veil" in result.stdout.splitlines()


async def connection_led_task(link: Link) -> None:
    leds = ConnectionLeds()
    if not leds.open():
        return
    try:
        while True:
            wifi = await asyncio.to_thread(connected_to_veil)
            # Discovery closes immediately after HELLO. An idle control room stays open.
            operator = (link.ws is not None and not link.ws.closed
                        and time.monotonic() - link.connected_at >= 2)
            leds.show(("green" if operator else "yellow") if wifi else "red")
            await asyncio.sleep(1)
    except Exception:
        log.exception("Connection LED monitoring failed")
    finally:
        leds.close()


async def status_task(app: web.Application) -> None:
    robot, link = app[ROBOT], app[LINK]
    while True:
        await asyncio.sleep(1.0)
        ws = link.ws
        if ws is not None and not ws.closed:
            now_ready = robot.drive_available()
            if link.generation != robot.drive_generation() or (link.drive_was_ready and not now_ready) or (not link.drive_was_ready and now_ready):
                await ws.close(code=1012, message=b"RoverC state changed")
                continue
            # No ADS1115 fitted yet: 0.00 V means "not measured", never a made-up voltage.
            try:
                await ws.send_str(f"STATUS,{link.next_seq()},0.00,{link.ack}")
            except ConnectionError:
                pass


async def camera_state(app: web.Application) -> str:
    """up | down: does MediaMTX answer for the front camera path?"""
    try:
        async with app[HTTP].options(f"{app['mediamtx']}/cam/whep", timeout=ClientTimeout(total=2)) as res:
            return "up" if res.status < 500 else "down"
    except Exception:  # noqa: BLE001
        return "down"


async def health_task(app: web.Application) -> None:
    """Every 2 s: refresh /health, log transitions, and protect the Pi from its own servos."""
    robot, link = app[ROBOT], app[LINK]
    last_codes: set[str] = set()
    while True:
        camera = await camera_state(app)
        snap = await asyncio.to_thread(
            health.snapshot,
            hardware={
                "pantilt": bool(robot.pantilt),
                "light": bool(robot.led),
                "drive": not robot.mock and robot.drive_available(),
                "mock": robot.mock,
            },
            camera=camera, operator=link.ws is not None and not link.ws.closed,
            dist=app["dist"], started=STARTED,
        )
        app["live"]["health"] = snap
        undervolt = bool(snap["power"]) and "under_voltage" in snap["power"]["now"]
        if robot.pantilt and robot.pantilt.paused != undervolt:
            robot.pantilt.pause(undervolt)
            log.warning("under-voltage %s: servos %s", "detected" if undervolt else "cleared", "paused" if undervolt else "resumed")
        codes = {p["code"] for p in snap["problems"]}
        for p in snap["problems"]:
            if p["code"] not in last_codes:
                log.warning("health: %s", p["text"])
        for c in last_codes - codes:
            log.info("health: %s cleared", c)
        last_codes = codes
        await asyncio.sleep(2.0)


async def health_handler(request: web.Request) -> web.Response:
    snap = request.app["live"].get("health") or {"problems": [], "starting": True}
    # Read-only and contains no secrets: allow a VEIL page on another origin (?robot=) to show it.
    return web.json_response(snap, headers={"Cache-Control": "no-store", "Access-Control-Allow-Origin": "*"})


BROKEN_UI = """<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>VEIL — UI damaged</title><body style="background:#060809;color:#e7ece9;font:15px ui-monospace,monospace;padding:32px">
<h1 style="color:#f2a93b;font-size:20px">VEIL UI FILES ARE DAMAGED</h1>
<p>The robot server is running, but the web app on the SD card is empty or incomplete
(usually after the Pi lost power during an update).</p>
<p>Fix: rebuild the UI and run <code>sudo Robot/RaspberryPi/install-pi-server.sh</code> again.
Robot status: <a style="color:#f2a93b" href="/health">/health</a></p></body>"""


PASS_REQ = ("Content-Type", "Authorization", "If-Match", "Accept")
PASS_RES = ("Content-Type", "Location", "ETag", "Link", "Accept-Patch")


async def whep_proxy(request: web.Request) -> web.StreamResponse:
    """/cam/... and /camrear/... → MediaMTX WebRTC server on localhost."""
    if not origin_allowed(request):
        raise web.HTTPForbidden()
    origin = request.headers.get("Origin")
    cors = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "OPTIONS, POST, PATCH, DELETE",
        "Access-Control-Allow-Headers": ", ".join(PASS_REQ),
        "Access-Control-Expose-Headers": ", ".join(PASS_RES),
        "Vary": "Origin",
    } if origin else {}
    if request.method == "OPTIONS" and "Access-Control-Request-Method" in request.headers:
        return web.Response(status=204, headers=cors)
    url = f"{request.app['mediamtx']}{request.rel_url.path_qs}"
    headers = {h: request.headers[h] for h in PASS_REQ if h in request.headers}
    body = await request.read()
    try:
        async with request.app[HTTP].request(request.method, url, headers=headers, data=body or None) as res:
            data = await res.read()
            out = {h: res.headers[h] for h in PASS_RES if h in res.headers}
            return web.Response(status=res.status, body=data, headers={**out, **cors})
    except Exception as e:  # noqa: BLE001
        log.warning("MediaMTX unreachable: %s", e)
        return web.Response(status=502, text="camera server (MediaMTX) is not running", headers=cors)


def make_app(robot: Robot, dist: Optional[Path], mediamtx: str) -> web.Application:
    app = web.Application()
    app[ROBOT] = robot
    app[LINK] = Link()
    app["mediamtx"] = mediamtx.rstrip("/")
    app["dist"] = dist
    app["live"] = {}  # mutable runtime state (the app itself is frozen once started)
    app.router.add_get("/ws", ws_handler)
    app.router.add_get("/health", health_handler)
    app.router.add_route("*", r"/{stream:cam|camrear}/{tail:.*}", whep_proxy)

    if dist and (dist / "index.html").exists() and not health.dist_ok(dist):
        log.error("UI build at %s is damaged (empty files) — serving a repair page", dist)

        async def serve_broken(_: web.Request) -> web.Response:
            return web.Response(text=BROKEN_UI, content_type="text/html", status=503)

        app.router.add_get("/", serve_broken)
    elif dist and (dist / "index.html").exists():
        index = dist / "index.html"

        async def serve_index(_: web.Request) -> web.FileResponse:
            return web.FileResponse(index, headers={"Cache-Control": "no-cache"})

        app.router.add_get("/", serve_index)
        app.router.add_static("/", dist)
    else:
        log.warning("no UI build at %s — only /ws and /cam are served", dist)

    async def lifecycle(app: web.Application):
        app[HTTP] = ClientSession(timeout=ClientTimeout(total=15))
        tasks = [asyncio.create_task(status_task(app)), asyncio.create_task(health_task(app))]
        if not robot.mock:
            tasks.append(asyncio.create_task(connection_led_task(app[LINK])))
        yield
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        await app[HTTP].close()

    app.cleanup_ctx.append(lifecycle)
    return app


async def main() -> None:
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8443, help="HTTPS port (needs --cert/--key)")
    ap.add_argument("--http-port", type=int, default=8080, help="plain HTTP port, 0 = off")
    ap.add_argument("--cert")
    ap.add_argument("--key")
    ap.add_argument("--dist", default=str(here.parent.parent / "UI" / "dist"))
    ap.add_argument("--mediamtx", default="http://127.0.0.1:8889")
    ap.add_argument("--mock", action="store_true", help="no hardware access; HELLO says mock")
    ap.add_argument("--verbose", action="store_true")
    a = ap.parse_args()
    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    robot = Robot(a.mock)
    runner = web.AppRunner(make_app(robot, Path(a.dist), a.mediamtx))
    await runner.setup()
    if a.http_port:
        await web.TCPSite(runner, "0.0.0.0", a.http_port).start()
        log.info("serving http://0.0.0.0:%d", a.http_port)
    if a.cert and a.key:
        ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
        ctx.load_cert_chain(a.cert, a.key)
        await web.TCPSite(runner, "0.0.0.0", a.port, ssl_context=ctx).start()
        log.info("serving https://0.0.0.0:%d", a.port)

    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(sig, stop.set)
    await stop.wait()
    log.info("shutting down")
    await runner.cleanup()
    robot.close()


if __name__ == "__main__":
    asyncio.run(main())
