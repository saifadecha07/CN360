#!/usr/bin/env node
/**
 * VEIL ⇄ RoverC Wi-Fi bridge.
 *
 *   Browser (PICO / desktop)
 *        │  WebSocket /ws  (same origin as the UI)
 *        ▼
 *   this bridge  ── serves UI/dist  ── proxies nothing else
 *        │  newline ASCII over TCP :8766
 *        ▼
 *   M5StickC Plus + RoverC Pro (MicroPython, Robot/ESP32/code.py)
 *
 * Why a bridge at all: WebXR needs HTTPS, and an HTTPS page cannot open a
 * plain ws:// socket to the M5StickC (mixed content). The bridge serves the UI
 * and /ws on the same origin and speaks plain TCP to the rover on the LAN.
 *
 * Protocol v1 is unchanged. The bridge validates the shape of every command,
 * forwards STATUS/HELLO from the rover, allows one operator, and closes the
 * operator with 1013 when the rover goes away. It does NOT fabricate battery
 * values or video, and it does NOT send a continuous DRIVE stream of its own:
 * the M5StickC firmware has the authoritative 300 ms failsafe.
 *
 *   node tools/veil-bridge.mjs [options]
 *
 *   --port 8765          HTTP/WS port (HTTPS when --cert/--key are given)
 *   --host 0.0.0.0       bind address for HTTP/WS
 *   --rover-host 0.0.0.0 bind address for the rover TCP listener
 *   --rover-port 8766    TCP port the M5StickC connects to
 *   --dist ../dist       static UI build to serve (default UI/dist)
 *   --cert file.pem      enable HTTPS/WSS (PICO needs this for WebXR)
 *   --key file.pem
 *   --mock               no rover needed; HELLO says mock, battery is fake
 *   --no-ui              serve only /ws and /healthz (use with Vite dev)
 *   --rover-timeout 6000 close the operator if the rover is silent this long
 *   --quiet
 *
 * Env:
 *   VEIL_BRIDGE_TOKEN=…          require sign-in before serving the UI or /ws
 *   VEIL_ROVER_TOKEN=…           require the same token from the M5StickC before commands flow
 *   VEIL_BRIDGE_ALLOW_ORIGIN=…   extra browser origins for cross-origin /ws
 *                                (e.g. https://veil-rho-six.vercel.app)
 */
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { createServer as createTcpServer } from "node:net";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const UI_ROOT = resolve(HERE, "..");

const opts = {
  port: 8765,
  host: "0.0.0.0",
  roverHost: "0.0.0.0",
  roverPort: 8766,
  dist: join(UI_ROOT, "dist"),
  cert: "",
  key: "",
  mock: false,
  ui: true,
  quiet: false,
  roverTimeout: 6000,
  token: process.env.VEIL_BRIDGE_TOKEN ?? "",
  roverToken: process.env.VEIL_ROVER_TOKEN ?? "",
  allowOrigins: (process.env.VEIL_BRIDGE_ALLOW_ORIGIN ?? "")
    .split(",").map((s) => s.trim()).filter(Boolean),
};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const next = () => argv[++i];
  switch (a) {
    case "--port": opts.port = Number(next()); break;
    case "--host": opts.host = next() ?? opts.host; break;
    case "--rover-host": opts.roverHost = next() ?? opts.roverHost; break;
    case "--rover-port": opts.roverPort = Number(next()); break;
    case "--dist": opts.dist = resolve(next() ?? opts.dist); break;
    case "--cert": opts.cert = resolve(next() ?? ""); break;
    case "--key": opts.key = resolve(next() ?? ""); break;
    case "--mock": opts.mock = true; break;
    case "--no-ui": opts.ui = false; break;
    case "--quiet": opts.quiet = true; break;
    case "--rover-timeout": opts.roverTimeout = Number(next()); break;
    case "-h": case "--help":
      console.log("Usage: node tools/veil-bridge.mjs [--port 8765] [--rover-port 8766] [--rover-host 0.0.0.0] [--cert cert.pem --key key.pem] [--mock] [--no-ui] [--dist dir] [--quiet]");
      process.exit(0);
      break;
    default:
      if (a.startsWith("-")) { console.error(`[bridge] unknown option ${a}`); process.exit(2); }
  }
}
if (!Number.isInteger(opts.port) || opts.port <= 0 || !Number.isInteger(opts.roverPort) || opts.roverPort <= 0) {
  console.error("[bridge] --port and --rover-port must be positive integers");
  process.exit(2);
}
if (!!opts.cert !== !!opts.key) {
  console.error("[bridge] --cert and --key must be given together");
  process.exit(2);
}
if (opts.token && opts.token.length < 24) {
  console.error("[bridge] VEIL_BRIDGE_TOKEN must be at least 24 characters (use `openssl rand -hex 32`)");
  process.exit(2);
}
if (opts.roverToken && opts.roverToken.length < 24) {
  console.error("[bridge] VEIL_ROVER_TOKEN must be at least 24 characters (use `openssl rand -hex 32`)");
  process.exit(2);
}

const log = (...args) => { if (!opts.quiet) console.log("[bridge]", ...args); };
const startedAt = Date.now();

let operator = null;
let rover = null;
let roverReady = false;
let roverVersion = "";
let lastRoverLine = 0;
let outSeq = 0;
const mock = { ack: 0, battery: 8.2, driveAt: 0 };

// --------------------------------------------------------------------------
// HTTP(S): UI build + /healthz

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

const COOKIE_NAME = "veil_bridge_session";
const SESSION_MS = 12 * 60 * 60 * 1000;
const sessions = new Map();
const loginFailures = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, exp] of sessions) if (exp <= now) sessions.delete(id);
  for (const [ip, f] of loginFailures) if (f.resetAt <= now) loginFailures.delete(ip);
}, 10 * 60 * 1000).unref();

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(text);
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function sessionValid(req) {
  const id = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (!id) return false;
  const exp = sessions.get(id);
  if (!exp) return false;
  if (exp <= Date.now()) { sessions.delete(id); return false; }
  return true;
}

/** Token presented by a browser as a WebSocket subprotocol, or by a script as a Bearer token. */
function presentedToken(req) {
  const auth = String(req.headers.authorization ?? "");
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  const protocols = String(req.headers["sec-websocket-protocol"] ?? "")
    .split(",").map((s) => s.trim());
  const match = protocols.find((p) => p.startsWith("veil-token."));
  return match ? match.slice("veil-token.".length) : "";
}

function secretValid(given, expected) {
  if (!expected) return true;
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function tokenValid(given) {
  return secretValid(given, opts.token);
}

function authorized(req) {
  return !opts.token || sessionValid(req) || tokenValid(presentedToken(req));
}

function secureCookie(req) {
  if (req.socket.encrypted) return true;
  return String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim() === "https";
}

function cookieFor(id, req) {
  return `${COOKIE_NAME}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_MS / 1000)}${secureCookie(req) ? "; Secure" : ""}`;
}

function clearCookieFor(req) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie(req) ? "; Secure" : ""}`;
}

/** A browser may only open /ws from this host or an explicitly allowed origin. */
function originAllowed(req) {
  const origin = String(req.headers.origin ?? "");
  if (!origin) return true; // non-browser client (tests, scripts)
  try {
    if (new URL(origin).host === req.headers.host) return true;
  } catch { return false; }
  return opts.allowOrigins.includes(origin);
}

/** Caddy terminates TLS, so the socket peer is loopback and the real client is in X-Forwarded-For. */
function clientIp(req) {
  let ip = req.socket.remoteAddress ?? "";
  if (ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1") {
    const chain = String(req.headers["x-forwarded-for"] ?? "")
      .split(",").map((s) => s.trim()).filter(Boolean);
    if (chain.length) ip = chain[chain.length - 1];
  }
  return ip;
}

function tooManyFailures(ip) {
  const f = loginFailures.get(ip);
  return Boolean(f && f.resetAt > Date.now() && f.count >= 10);
}

function noteFailure(ip) {
  const now = Date.now();
  const f = loginFailures.get(ip);
  if (!f || f.resetAt <= now) loginFailures.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
  else f.count += 1;
}

function readBody(req, limit = 4096) {
  return new Promise((ok, bad) => {
    let size = 0;
    const chunks = [];
    req.on("data", (d) => {
      size += d.length;
      if (size > limit) { bad(new Error("body too large")); req.destroy(); return; }
      chunks.push(d);
    });
    req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
    req.on("error", bad);
  });
}

function loginPage(showError) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>VEIL bridge sign-in</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
         background: #070a0d; color: #e8eef4;
         font: 16px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { width: min(92vw, 24rem); padding: 2rem; border: 1px solid #26313c;
         border-radius: 14px; background: #0d1319; }
  h1 { margin: 0 0 .25rem; font-size: 1.15rem; letter-spacing: .04em; }
  p { margin: 0 0 1.25rem; color: #8fa1b3; font-size: .875rem; }
  label { display: block; margin-bottom: .4rem; font-size: .8rem; color: #a9bac9; }
  input { width: 100%; padding: .7rem .8rem; border-radius: 8px; border: 1px solid #33414f;
          background: #070a0d; color: inherit; font: inherit; }
  input:focus-visible, button:focus-visible { outline: 2px solid #4cc9f0; outline-offset: 2px; }
  button { width: 100%; margin-top: 1rem; padding: .75rem; border: 0; border-radius: 8px;
           background: #4cc9f0; color: #041015; font: inherit; font-weight: 650; cursor: pointer; }
  .err { margin: 0 0 1rem; padding: .6rem .75rem; border-radius: 8px;
         background: #3a1418; color: #ffb4b4; font-size: .85rem; }
</style></head>
<body><main>
  <h1>VEIL BRIDGE</h1>
  <p>Enter the bridge token to reach the operator interface.</p>
  ${showError ? `<p class="err" role="alert">Wrong token. Try again.</p>` : ""}
  <form method="post" action="/login">
    <label for="token">Bridge token</label>
    <input id="token" name="token" type="password" autocomplete="current-password"
           autocapitalize="off" spellcheck="false" required autofocus>
    <button type="submit">Sign in</button>
  </form>
</main></body></html>`;
}

function sendLogin(res, req, showError = false) {
  res.writeHead(showError ? 401 : 200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  });
  res.end(loginPage(showError));
}

async function handler(req, res) {
  const url = new URL(req.url ?? "/", "http://bridge.local");
  if (url.pathname === "/healthz") {
    sendJson(res, 200, {
      ok: true,
      mock: opts.mock,
      rover: roverReady,
      roverVersion,
      operator: !!operator,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    });
    return;
  }
  if (url.pathname === "/login") {
    if (!opts.token) { res.writeHead(303, { Location: "/" }); res.end(); return; }
    if (req.method === "GET" || req.method === "HEAD") {
      if (sessionValid(req)) { res.writeHead(303, { Location: "/" }); res.end(); return; }
      sendLogin(res, req, url.searchParams.get("error") === "1");
      return;
    }
    if (req.method !== "POST") { sendJson(res, 405, { error: "method_not_allowed" }); return; }
    const ip = clientIp(req);
    if (tooManyFailures(ip)) {
      res.writeHead(429, { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "300", "Cache-Control": "no-store" });
      res.end("Too many attempts. Try again in 5 minutes.\n");
      return;
    }
    let body;
    try { body = await readBody(req); } catch { sendJson(res, 413, { error: "too_large" }); return; }
    const given = (new URLSearchParams(body).get("token") ?? "").trim();
    if (!tokenValid(given)) {
      noteFailure(ip);
      await new Promise((r) => setTimeout(r, 250));
      sendLogin(res, req, true);
      return;
    }
    loginFailures.delete(ip);
    const id = randomBytes(32).toString("base64url");
    sessions.set(id, Date.now() + SESSION_MS);
    res.writeHead(303, { "Set-Cookie": cookieFor(id, req), "Location": "/", "Cache-Control": "no-store" });
    res.end();
    log(`operator signed in from ${ip}`);
    return;
  }
  if (url.pathname === "/logout") {
    const id = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (id) sessions.delete(id);
    res.writeHead(303, { "Set-Cookie": clearCookieFor(req), "Location": "/login", "Cache-Control": "no-store" });
    res.end();
    return;
  }
  if (opts.token && !authorized(req)) {
    if (req.method === "GET" || req.method === "HEAD") {
      res.writeHead(302, { Location: "/login", "Cache-Control": "no-store" });
      res.end();
      return;
    }
    sendJson(res, 401, { error: "unauthorized" });
    return;
  }
  if (!opts.ui) { sendJson(res, 404, { error: "no_ui", hint: "started with --no-ui" }); return; }

  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { pathname = "/"; }
  let file = normalize(join(opts.dist, pathname));
  if (!file.startsWith(opts.dist + sep) && file !== opts.dist) {
    sendJson(res, 403, { error: "forbidden" });
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) {
    // Hash routing: any extensionless path falls back to index.html.
    if (extname(pathname)) { sendJson(res, 404, { error: "not_found", path: pathname }); return; }
    file = join(opts.dist, "index.html");
  }
  if (!existsSync(file)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("VEIL UI build not found. Run `npm run build` in UI/ or pass --dist.\n");
    return;
  }
  const type = MIME[extname(file).toLowerCase()] ?? "application/octet-stream";
  const cache = file.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable";
  res.writeHead(200, { "Content-Type": type, "Content-Length": statSync(file).size, "Cache-Control": cache });
  if (req.method === "HEAD") { res.end(); return; }
  createReadStream(file).pipe(res);
}

let server;
const route = (req, res) => {
  handler(req, res).catch((e) => {
    console.error(`[bridge] request failed: ${e instanceof Error ? e.message : e}`);
    if (!res.headersSent) sendJson(res, 500, { error: "internal" });
    else res.end();
  });
};
try {
  if (opts.cert) {
    server = createHttpsServer({ cert: readFileSync(opts.cert), key: readFileSync(opts.key) }, route);
  } else {
    server = createHttpServer(route);
  }
} catch (e) {
  console.error(`[bridge] cannot read certificate: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}

// --------------------------------------------------------------------------
// Browser WebSocket: protocol v1, one operator

const wss = new WebSocketServer({
  noServer: true,
  // The token travels as a subprotocol, so it never appears in a URL or proxy log.
  handleProtocols: (protocols) => (protocols.has("veil-v1") ? "veil-v1" : false),
});
const send = (line) => {
  if (operator?.readyState === WebSocket.OPEN) operator.send(line);
};

function denyUpgrade(socket, status, text) {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
  socket.destroy();
}

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url ?? "/", "http://bridge.local");
  if (url.pathname !== "/ws") { socket.destroy(); return; }
  if (!originAllowed(req)) { denyUpgrade(socket, 403, "Forbidden origin"); return; }
  if (!authorized(req)) { denyUpgrade(socket, 401, "Unauthorized"); return; }
  if (operator?.readyState === WebSocket.OPEN) {
    wss.handleUpgrade(req, socket, head, (ws) => ws.close(1013, "Another operator is already connected"));
    return;
  }
  if (!opts.mock && !roverReady) {
    wss.handleUpgrade(req, socket, head, (ws) => ws.close(1013, "RoverC not connected"));
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
});

wss.on("connection", (ws, req) => {
  if (operator?.readyState === WebSocket.OPEN) { ws.close(1013, "Another operator is already connected"); return; }
  if (!opts.mock && !roverReady) { ws.close(1013, "RoverC not connected"); return; }
  operator = ws;
  outSeq = 0;
  ws.send(`HELLO,${++outSeq},${opts.mock ? "mock" : "hardware"},roverc-bridge/1.0`);
  log(`operator connected from ${req.socket.remoteAddress}`);
  ws.on("message", (data) => handleOperatorLine(String(data)));
  ws.on("close", () => {
    if (operator === ws) operator = null;
    log("operator disconnected");
  });
  ws.on("error", (e) => log(`operator socket error: ${e.message}`));
});

/** Only the three outbound protocol messages, fully numeric. */
function validCommand(line) {
  const p = line.split(",");
  if (!["DRIVE", "HEAD", "LIGHT"].includes(p[0])) return false;
  const seq = Number(p[1]);
  if (!Number.isInteger(seq) || seq < 0) return false;
  // DRIVE: 5 fields, or 6 with the optional strafe. LIGHT: 3 (level), or 4 (legacy level,vision).
  const ok = p[0] === "DRIVE" ? [5, 6] : p[0] === "LIGHT" ? [3, 4] : [5];
  if (!ok.includes(p.length)) return false;
  for (let i = 2; i < p.length; i++) if (!Number.isFinite(Number(p[i]))) return false;
  return true;
}

function handleOperatorLine(raw) {
  const line = raw.trim();
  if (!line) return;
  if (!validCommand(line)) { log(`dropped invalid command: ${line.slice(0, 80)}`); return; }
  if (opts.mock) {
    const seq = Number(line.split(",")[1]);
    if (line.startsWith("DRIVE,")) mock.driveAt = Date.now();
    if (seq > mock.ack) mock.ack = seq;
    return;
  }
  if (!rover || !roverReady || rover.destroyed) { closeOperator("RoverC disconnected"); return; }
  rover.write(line + "\n");
}

function closeOperator(reason) {
  if (operator?.readyState === WebSocket.OPEN) operator.close(1013, reason);
  operator = null;
}

// --------------------------------------------------------------------------
// Rover TCP: newline-delimited ASCII

function onRoverLine(line) {
  if (line.startsWith("HELLO,")) {
    roverVersion = line.split(",")[3] ?? "";
    log(`rover HELLO ${roverVersion || "(no version)"}`);
    return;
  }
  if (line.startsWith("STATUS,") && operator?.readyState === WebSocket.OPEN) {
    operator.send(line);
    return;
  }
  log(`ignored rover frame: ${line.slice(0, 80)}`);
}

if (!opts.mock) {
  const roverServer = createTcpServer((socket) => {
    if (rover) { log("replacing previous rover connection"); rover.destroy(); }
    rover = socket;
    roverReady = !opts.roverToken;
    lastRoverLine = Date.now();
    log(`RoverC connected from ${socket.remoteAddress}:${socket.remotePort}${opts.roverToken ? " (awaiting AUTH)" : ""}`);
    const authTimer = opts.roverToken
      ? setTimeout(() => {
        if (rover === socket && !roverReady) { log("RoverC auth timed out; closing"); socket.destroy(); }
      }, 5000)
      : null;
    authTimer?.unref?.();
    socket.setEncoding("utf8");
    let buf = "";
    socket.on("data", (chunk) => {
      lastRoverLine = Date.now();
      buf += chunk;
      if (buf.length > 8192) { log("rover sent too much data; closing"); socket.destroy(); return; }
      let idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        if (!roverReady) {
          if (line.startsWith("AUTH,") && secretValid(line.slice(5), opts.roverToken)) {
            roverReady = true;
            if (authTimer) clearTimeout(authTimer);
            log("RoverC authenticated");
          } else {
            log("RoverC auth failed; closing");
            socket.destroy();
            return;
          }
          continue;
        }
        onRoverLine(line);
      }
    });
    socket.on("close", () => {
      if (authTimer) clearTimeout(authTimer);
      if (rover !== socket) return;
      rover = null;
      roverReady = false;
      roverVersion = "";
      log("RoverC disconnected");
      closeOperator("RoverC disconnected");
    });
    socket.on("error", (e) => log(`rover socket error: ${e.message}`));
  });
  roverServer.on("error", (e) => {
    console.error(`[bridge] rover TCP port ${opts.roverPort}: ${e.message}`);
    process.exit(1);
  });
  roverServer.listen(opts.roverPort, opts.roverHost, () => {
    log(`waiting for RoverC on tcp://${opts.roverHost}:${opts.roverPort}`);
  });

  // A rover that stops sending STATUS is gone, even if TCP has not noticed.
  setInterval(() => {
    if (rover && Date.now() - lastRoverLine > opts.roverTimeout) {
      log(`rover silent for ${opts.roverTimeout} ms; closing`);
      rover.destroy();
    }
  }, 1000).unref();
}

// Mock mode still speaks the real protocol shape so the test bench works
// without hardware. HELLO says "mock", so VEIL labels it SIMULATED.
if (opts.mock) {
  setInterval(() => {
    if (operator?.readyState !== WebSocket.OPEN) return;
    mock.battery = Math.max(6.6, mock.battery - 0.0004);
    send(`STATUS,${++outSeq},${mock.battery.toFixed(2)},${mock.ack}`);
  }, 1000);
}

// --------------------------------------------------------------------------
// Boot

server.on("error", (e) => {
  console.error(`[bridge] ${opts.host}:${opts.port} — ${e.message}`);
  process.exit(1);
});
server.listen(opts.port, opts.host, () => {
  const scheme = opts.cert ? "https" : "http";
  const wsScheme = opts.cert ? "wss" : "ws";
  log(`VEIL ${scheme}://${opts.host}:${opts.port}  ·  ${wsScheme}://${opts.host}:${opts.port}/ws`);
  if (!opts.ui) log("static UI disabled (--no-ui)");
  else if (!existsSync(join(opts.dist, "index.html"))) log(`no index.html in ${opts.dist} — run npm run build`);
  if (opts.mock) log("MOCK mode: HELLO says mock; battery is fake");
  if (!opts.cert) log("HTTP only: WebXR on PICO needs HTTPS (pass --cert and --key)");
  if (opts.token) log("token sign-in required (/login)");
  else log("WARNING: no VEIL_BRIDGE_TOKEN — anyone who can reach this port can drive");
  if (opts.roverToken) log("rover AUTH required on the TCP link");
  else log("WARNING: no VEIL_ROVER_TOKEN — any TCP client can impersonate the rover");
  if (opts.allowOrigins.length) log(`extra WebSocket origins: ${opts.allowOrigins.join(", ")}`);
});

const shutdown = () => {
  log("shutting down");
  try { closeOperator("Bridge shutting down"); } catch { /* ignore */ }
  try { rover?.destroy(); } catch { /* ignore */ }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
