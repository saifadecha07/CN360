import "@fontsource-variable/inter/index.css";
import "@fontsource/ibm-plex-sans-thai/thai-400.css";
import "@fontsource/ibm-plex-sans-thai/thai-500.css";
import "@fontsource/ibm-plex-sans-thai/thai-600.css";
import "@fontsource/ibm-plex-sans-thai/thai-700.css";
import "@fontsource/ibm-plex-sans-thai/latin-400.css";
import "@fontsource/ibm-plex-sans-thai/latin-500.css";
import "@fontsource/ibm-plex-sans-thai/latin-600.css";
import "@fontsource/ibm-plex-sans-thai/latin-700.css";
import "./styles/veil.css";
import type { Mood } from "./cockpit/companionAdvice";
import { installPatterns } from "./brand/patterns";
import { h } from "./ui/dom";
import { resetEndpoints } from "./services/config";
import { isLauncherHost, probeRobot, robotEndpoints, type FoundRobot } from "./services/discovery";

installPatterns();

const root = document.querySelector<HTMLElement>("#app")!;
let cancel = () => {};
let roomOpen = false;

const piLauncher = isLauncherHost(location.hostname) &&
  !new URLSearchParams(location.search).has("robot");

function home(autoEnter = !piLauncher, userInitiated = false): void {
  cancel();
  roomOpen = false;
  const scan = new AbortController();
  let retryTimer = 0;
  cancel = () => { scan.abort(); window.clearTimeout(retryTimer); };
  const status = h("h2", { role: "status" }, "กำลังค้นหาหุ่นยนต์…");
  const content = h("div", { class: "discovery-content" });
  const retry = h("button", { class: "primary", onclick: () => home(autoEnter, true) }, "ค้นหาอีกครั้ง");
  const endpoints = robotEndpoints();
  const localRobot = endpoints.find((robot) => {
    const host = new URL(robot.wsUrl).hostname;
    return host.endsWith(".local") || host === "192.168.4.1";
  });
  const directPiHref = localRobot
    ? new URL("/", localRobot.wsUrl).href.replace(/^ws(s?):/, "http$1:")
    : (location.protocol === "https:" ? "https://veil.local:8443/" : "http://veil.local:8080/");
  const localLink = window.isSecureContext && localRobot
    ? h("a", { class: "local-link", href: directPiHref },
      directPiHref.startsWith("https:") ? "เปิดเว็บบน Pi โดยตรง (HTTPS :8443 สำหรับ PICO 4)" : "เปิดเว็บบน Pi โดยตรง")
    : null;

  const manualHost = h("input", {
    class: "manual-input",
    type: "text",
    placeholder: location.protocol === "https:" ? "IP หรือ Host เช่น 192.168.4.1:8443" : "IP หรือ Host เช่น 192.168.4.1:8080",
    "aria-label": "ที่อยู่ IP หรือ Host ของหุ่นยนต์",
  }) as HTMLInputElement;
  const connectManual = (raw: string) => {
    const cleaned = raw.trim().replace(/^https?:\/\//i, "").replace(/^wss?:\/\//i, "").replace(/\/+$/, "");
    if (!cleaned) return;
    const url = new URL(location.href);
    url.searchParams.set("robot", cleaned);
    location.href = url.toString();
  };
  const manualForm = h("form", {
    class: "manual-connect",
    onsubmit: (e: Event) => { e.preventDefault(); connectManual(manualHost.value); },
  },
  h("label", { class: "manual-label" }, "หรือระบุ IP ของ Pi / Bridge โดยตรง (เมื่อ .local ไม่ทำงานบน PICO 4)"),
  h("div", { class: "manual-row" },
    manualHost,
    h("button", { type: "submit", class: "manual-btn" }, "เชื่อมต่อ")),
  h("div", { class: "manual-presets" },
    h("button", { type: "button", class: "preset-btn", onclick: () => connectManual("192.168.4.1:8443") }, "192.168.4.1:8443"),
    h("button", { type: "button", class: "preset-btn", onclick: () => connectManual("veil.local:8443") }, "veil.local:8443"),
    h("button", { type: "button", class: "preset-btn", onclick: () => { resetEndpoints(); location.href = location.pathname; } }, "รีเซ็ตค่า")));
  let permission: PermissionStatus | undefined;
  const step = (number: string, ...copy: Array<string | HTMLElement>) =>
    h("li", {}, h("span", { class: "step-number", "aria-hidden": "true" }, number), h("span", {}, ...copy));
  const preview = h("div", { class: "companion-preview" });
  let mood: Mood = "thinking";
  function setMood(next: Mood) {
    mood = next;
    preview.dispatchEvent(new Event("moodchange"));
  }
  const defaultCaption = "แตะเพื่อทักทาย · แตะรัว ๆ เพื่อจั๊กจี้ · กดค้างเพื่อกอด";
  const hint = h("p", { class: "companion-caption", "aria-live": "polite" }, defaultCaption);
  let captionTimer: number | undefined;
  preview.addEventListener("companionreact", (event) => {
    const caption = (event as CustomEvent<{ caption?: string }>).detail?.caption;
    if (!caption) return;
    hint.textContent = caption;
    hint.classList.add("is-reacting");
    window.clearTimeout(captionTimer);
    captionTimer = window.setTimeout(() => {
      hint.textContent = defaultCaption;
      hint.classList.remove("is-reacting");
    }, 3200);
  }, { signal: scan.signal });
  scan.signal.addEventListener("abort", () => window.clearTimeout(captionTimer), { once: true });
  root.replaceChildren(
    h("div", { class: "home" },
      h("header", { class: "masthead" }, h("img", { src: `${import.meta.env.BASE_URL}veil/identity/veil-light.svg`, width: "122", height: "36", alt: "VEIL" })),
      h("div", { class: "home-grid" },
        h("section", { class: "intro" },
          h("h1", {}, "ค้นหาหุ่นยนต์"),
          h("p", {}, "เชื่อมต่อหุ่นยนต์บน Wi-Fi เดียวกัน แล้วเข้าสู่ห้องขับ 360°"),
          preview, hint),
        h("section", { class: "discovery", "aria-label": "หุ่นยนต์ในเครือข่าย" },
          h("div", { class: "discovery-heading" }, h("span", { class: "indicator", "aria-hidden": "true" }), status),
          content)),
    ),
  );

  void import("./three/companionPreview")
    .then(({ showCompanion }) => showCompanion(preview, scan.signal, () => mood))
    .catch(() => {
      preview.hidden = true;
      hint.textContent = "เปิดโมเดล 3D ไม่สำเร็จ";
    });

  if (piLauncher) {
    setMood("happy");
    const piHost = import.meta.env.VITE_VEIL_PI_HOST || "veil.local";
    const piUrl = new URL(`https://${piHost}:8443/`);
    const relayUrl = parseRelayUrl(import.meta.env.VITE_VEIL_RELAY_URL);
    const connect = h("button", { class: "primary", onclick: () => void checkPi() }, "เชื่อมต่อ");

    async function checkPi(): Promise<void> {
      setMood("thinking");
      status.textContent = "กำลังตรวจว่า Pi พร้อมเปิดเว็บ…";
      connect.disabled = true;
      const request = new AbortController();
      const timeout = window.setTimeout(() => request.abort(), 5000);
      try {
        const response = await fetch(new URL("/health", piUrl), {
          signal: request.signal, cache: "no-store", credentials: "omit", redirect: "error",
        });
        if (!response.ok) throw new Error("Pi health unavailable");
        const health: { ui_ok?: boolean; operator?: boolean } = await response.json();
        if (scan.signal.aborted) return;
        if (typeof health.ui_ok !== "boolean") throw new Error("Pi health unavailable");
        if (health.ui_ok === true && health.operator !== true) {
          status.textContent = "Pi พร้อมแล้ว กำลังเปิดห้องขับ…";
          location.assign(piUrl.href);
          return;
        }
        setMood("concerned");
        status.textContent = health.operator === true ? "มีผู้ควบคุมหุ่นอยู่" : "Pi ตอบแล้ว แต่เว็บยังไม่พร้อม";
        content.replaceChildren(h("p", { class: "network-note" }, health.operator === true
          ? "ปิดห้องขับเดิมแล้วกดเชื่อมต่ออีกครั้ง"
          : "ตรวจว่าหน้าเว็บของ Pi ติดตั้งเรียบร้อย แล้วกดเชื่อมต่ออีกครั้ง"), connect);
      } catch {
        if (scan.signal.aborted) return;
        if (relayUrl) {
          status.textContent = "กำลังเปิดห้องขับผ่านอินเทอร์เน็ต…";
          location.assign(relayUrl.href);
          return;
        }
        setMood("concerned");
        status.textContent = "ยังตรวจเว็บของ Pi ไม่สำเร็จ";
        content.replaceChildren(
          h("ol", { class: "steps" },
            step("1", "ให้เครื่องนี้และ Pi อยู่บน Wi-Fi เดียวกัน"),
            step("2", "เปิดเว็บบน Pi โดยตรงเพื่อตรวจเครือข่ายและใบรับรอง แล้วกดเชื่อมต่ออีกครั้ง")),
          connect,
          h("a", { class: "local-link", href: piUrl.href },
            "เปิดเว็บบน Pi เพื่อตรวจว่าเบราว์เซอร์เข้าถึงได้"),
        );
      } finally {
        window.clearTimeout(timeout);
        connect.disabled = false;
      }
    }

    status.textContent = "เชื่อมต่อกับ Raspberry Pi";
    content.replaceChildren(connect);
    return;
  }

  const instructions = () => h("ol", { class: "steps" },
    step("1", "เปิด Pi และเชื่อมต่อกับ Wi-Fi"),
    step("2", "เชื่อมต่ออุปกรณ์นี้กับ Wi-Fi เดียวกัน"),
    step("3", "รีโหลดหน้าเว็บหรือกดค้นหาอีกครั้ง"));
  const showEmpty = () => {
    setMood("curious");
    const access = permission?.state;
    status.textContent = access === "prompt" ? "อนุญาตให้เว็บค้นหาหุ่นยนต์"
      : access === "denied" ? "เบราว์เซอร์ปิดสิทธิ์เครือข่ายภายใน" : "ยังไม่พบหุ่นยนต์";
    retry.textContent = access === "prompt" ? "อนุญาตและค้นหา" : "ค้นหาอีกครั้ง";
    const note = access === "denied"
      ? "เปิดสิทธิ์เครือข่ายภายในในการตั้งค่าเว็บไซต์ของเบราว์เซอร์ แล้วกดค้นหาอีกครั้ง"
      : "ถ้าเบราว์เซอร์ถาม ให้กดอนุญาตการเข้าถึงเครือข่ายภายใน";
    content.replaceChildren(instructions(), h("p", { class: "network-note" }, note), retry, manualForm);
    if (localLink) content.append(
      h("p", { class: "network-note" }, "ถ้า Pi ใช้ใบรับรอง HTTPS แบบ self-signed อาจต้องเปิดเว็บบน Pi และยืนยันใบรับรองครั้งแรก จากนั้นปิดแท็บ Pi แล้วกลับมาค้นหาอีกครั้ง"),
      localLink,
    );
  };

  const busyNote = (names: string[]) => h("p", { class: "network-note" },
    `${names.join(", ")} กำลังถูกใช้งาน ปิดห้องขับในแท็บหรือแอปที่เปิดอยู่ แล้วค่อยเปิดจากเบราว์เซอร์นี้`);

  function showBusy(names: string[]): void {
    setMood("concerned");
    status.textContent = "พบหุ่นยนต์ แต่มีผู้ควบคุมอยู่";
    retry.textContent = "ค้นหาอีกครั้ง";
    content.replaceChildren(busyNote(names), retry, manualForm);
  }

  function showNotReady(items: Array<{ name: string; reason: string }>): void {
    setMood("alert");
    status.textContent = "พบบอร์ด Pi แล้ว แต่ RoverC ยังไม่พร้อม";
    retry.textContent = "ตรวจสอบอีกครั้ง";
    const msg = h("p", { class: "network-note" },
      `บอร์ด Pi ตอบสนองแล้ว (${items.map((x) => `${x.name}: ${x.reason}`).join(", ")}) — กรุณาตรวจสาย USB ระหว่าง Pi กับ M5StickC และเปิดสวิตช์ RoverC`);
    content.replaceChildren(msg, retry, manualForm);
    if (localLink) content.append(localLink);
  }

  async function enter(robot: FoundRobot): Promise<void> {
    if (scan.signal.aborted) return;
    status.textContent = "กำลังเชื่อมต่อ…";
    content.replaceChildren(h("p", {}, robot.name));
    try {
      const { openDriveRoom } = await import("./screens/driveRoom");
      if (scan.signal.aborted) return;
      scan.abort();
      cancel = openDriveRoom(root, robot, {
        back: () => history.back(),
        connecting: () => {
          history.pushState(null, "", "#/drive");
          roomOpen = true;
        },
        failed: () => {
          status.textContent = "เชื่อมต่อหุ่นยนต์ไม่สำเร็จ";
          content.replaceChildren(instructions(), retry, manualForm);
          if (localLink) content.append(localLink);
        },
      });
    } catch (error) {
      console.error(error);
      status.textContent = "เปิดห้องขับไม่สำเร็จ";
      content.replaceChildren(retry);
    }
  }

  function scheduleDetection(): void {
    if (!permission || permission.state === "granted") {
      retryTimer = window.setTimeout(() => void detect(), 5000);
    }
  }

  async function detect(): Promise<void> {
    const results = await Promise.all(endpoints.map((robot) => probeRobot(robot, scan.signal)));
    if (scan.signal.aborted) return;
    const found = results.flatMap((result) => result?.state === "available" ? [result.robot] : []);
    const busy = [...new Set(results.flatMap((result) => result?.state === "busy" ? [result.name] : []))];
    const notReady = results.flatMap((result) => result?.state === "not-ready" ? [{ name: result.name, reason: result.reason }] : []);
    if (!found.length) {
      if (busy.length) showBusy(busy);
      else if (notReady.length) showNotReady(notReady);
      else showEmpty();
      scheduleDetection();
      return;
    }
    setMood("happy");
    status.textContent = `พบหุ่นยนต์ ${found.length + busy.length} ตัว`;
    content.replaceChildren(...found.map((robot) => h("button", {
      class: "robot", onclick: () => void enter(robot),
    }, `เชื่อมต่อ ${robot.name}`, robot.source === "mock" ? " · จำลอง" : "", h("span", { "aria-hidden": "true" }, "↗"))));
    if (busy.length) content.append(busyNote(busy));
    // When discovery found more than one robot, let the operator choose.
    if (found.length === 1 && !busy.length && autoEnter) void enter(found[0]);
  }
  const crossOriginLocal = localRobot && new URL(localRobot.wsUrl).host !== location.host;
  if (userInitiated || !crossOriginLocal || !window.isSecureContext || !navigator.permissions) {
    void detect();
  }
  if (crossOriginLocal && window.isSecureContext && navigator.permissions) {
    void navigator.permissions.query({ name: "local-network" as PermissionName }).then((result) => {
      if (scan.signal.aborted) return;
      permission = result;
      result.addEventListener("change", () => home(autoEnter), { signal: scan.signal });
      if (userInitiated) return;
      if (result.state === "granted") void detect();
      else showEmpty();
    }).catch(() => { if (!scan.signal.aborted && !userInitiated) void detect(); });
  }
}

function parseRelayUrl(value: string | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && url.origin !== location.origin) {
      return url;
    }
  } catch {
    // Keep direct mode available if the relay has not been configured correctly.
  }
  return null;
}

window.addEventListener("popstate", () => {
  if (roomOpen && location.hash !== "#/drive") home(false);
});
if (location.hash) history.replaceState(null, "", location.pathname + location.search);
home();
