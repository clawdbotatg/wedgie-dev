// Every wedgie on this computer's USB. The browser only shows us ports the person granted once
// (requestPort); after that getPorts() and the connect/disconnect events keep the list live.
// Nothing here touches navigator.serial until this browser has asked for a wedgie once (armed): on a
// Mac, Chrome's first look for serial ports (getPorts included) also looks for Bluetooth ones, and
// macOS pops "Chrome would like to use Bluetooth" at a visitor who only came to read.
// Identify: a running wedgie firmware answers {"type":"hello"} without being interrupted; any other
// MicroPython board is stopped, asked for its unique ID in the raw REPL, and soft-reset back into
// whatever it was running.
import { Repl } from "./repl";
import { checkChip, chipNonce, type ChipCheck } from "./chipcheck";
import * as V from "../chip/port";

export const RPI_VID = 0x2e8a;

export type Wedgie = {
  key: number;
  port: SerialPort;
  state: "identifying" | "ready" | "busy" | "error" | "gone";
  uid?: string;          // board unique_id hex
  short?: string;        // what we print next to it
  board?: string;        // Pico 2 W / Pico W / RP2040 board
  cpu?: string;
  micropython?: string;
  files?: string[];
  firmware?: string;     // what it runs, if it said
  kind?: "wedgie" | "wallet" | "micropython";
  version?: string;      // wedgie firmware version
  apps?: string[];
  carts?: { mod: string; v?: string }[];   // 0.1.4+: its apps.json, with the version each went on at (0.2+: its one app)
  running?: string | null; // the app on its screen (null: none, or 0.1.x's menu)
  slot?: boolean;        // 0.2+: runs one app, no menu (slot.py)
  free?: number;         // bytes free on its flash
  ram?: number;          // bytes of heap free when it said hello (0.3.11+)
  chip?: any;            // what answered on I2C: { type, serial? }
  proof?: ChipCheck & { state: "checking" | "done" | "unknown" };   // the chip proven working (once per plug-in)
  proofLater?: boolean;  // its app had the chip busy when it was found: its page checks again (reprove) once it's carrying its net
  error?: string;
  readyAt?: number;      // when identify last finished (the update bench: "it came back after its restart")
  log: string;
  virtual?: boolean;     // a virtual wedgie (wedgie.dev/virtual), not hardware
};

type Listener = () => void;

let nextKey = 1;
const list: Wedgie[] = [];
const listeners = new Set<Listener>();
let probeSrc: Promise<string> | null = null;

export const supported = () => "serial" in navigator;

const ARM = "wedgie.serial";
let armedNow = false;
try { armedNow = localStorage.getItem(ARM) === "1"; } catch {}
const onArm: (() => void)[] = [];
/** This browser has asked for a wedgie here before, so looking at its serial ports prompts nothing new. */
export const armed = () => armedNow;
/** Start looking at serial ports: a deliberate act (a Connect tap, the /test bench). */
export function arm() {
  if (armedNow) return;
  armedNow = true;
  try { localStorage.setItem(ARM, "1"); } catch {}
  onArm.splice(0).forEach((fn) => fn());
}
const whenArmed = (fn: () => void) => (armedNow ? fn() : onArm.push(fn));
const isMac = () => /Mac/.test(navigator.platform || navigator.userAgent);
// Linux lets nobody open a Pico until the udev rules are in (public/linux.sh); Chrome then fails the same way
// as for a port another program holds, so on Linux the error names both.
export const isLinux = () => /Linux/.test(navigator.platform || "") && !/Android|CrOS/.test(navigator.userAgent);
export const LINUX_FIX = "First time on Linux? Run this once, then unplug it and plug it back in: curl -fsSL https://wedgie.dev/linux.sh | sudo sh";
export const wedgies = () => list.filter((w) => w.state !== "gone");
export function onChange(fn: Listener) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => listeners.forEach((fn) => fn());
/** Something about a wedgie changed outside identify (the panel updated it): repaint. */
export const touch = emit;

export function boardName(cpu: string, wifi: boolean, machine = "") {
  if (cpu === "RP2350") return wifi ? "Pico 2 W" : "Pico 2";
  if (cpu === "RP2040") return wifi ? "Pico W" : "RP2040 Pico";
  return machine || "MicroPython board";
}

export const shortId = (uid: string) => uid.slice(-6).toUpperCase();

function add(port: SerialPort) {
  const have = list.find((w) => w.port === port && w.state !== "gone");
  if (have) { if (have.state === "error") identify(have); return have; }   // back after a drop: try again
  const w: Wedgie = { key: nextKey++, port, state: "identifying", log: "", ...(V.isVirtual(port) ? { virtual: true } : {}) };
  list.push(w);
  emit();
  identify(w);
  return w;
}

// One conversation with a wedgie at a time.
const locks = new Map<number, Promise<unknown>>();
export function withRepl<T>(w: Wedgie, fn: (r: Repl) => Promise<T>): Promise<T> {
  const prev = locks.get(w.key) || Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    const r = new Repl(w.port);
    r.onText = (s) => { w.log = (w.log + s.replace(/[\x01-\x08]/g, (c) => "^" + String.fromCharCode(64 + c.charCodeAt(0)))).slice(-30000); };
    await r.open();
    try { return await fn(r); } finally { await r.close(); }
  });
  locks.set(w.key, run);
  return run;
}

export function probe() {
  if (!probeSrc) probeSrc = fetch("/device/probe.py").then((r) => { if (!r.ok) throw new Error("probe.py missing"); return r.text(); });
  return probeSrc;
}

const ID_PY = `import sys, os, machine
m = sys.implementation._machine
w = False
try:
    import network
    w = True
except ImportError:
    pass
v = None
if "wedgie.py" in os.listdir() or "wedgie.mpy" in os.listdir():
    try:
        import wedgie
        v = wedgie.VERSION
    except Exception:
        pass
import json
print("@id", json.dumps({"uid": machine.unique_id().hex(), "machine": m, "mp": os.uname().release, "files": sorted(os.listdir()), "wifi": w, "wedgie": v}))`;

const STUCK = "It isn't answering. Unplug it, then hold both gray buttons on the wedgie while you plug it back in (that skips its app), or hold the Pico's BOOTSEL button while plugging in and open wedgie.dev/connect.";

async function identify(w: Wedgie) {
  w.state = "identifying"; w.error = undefined; emit();
  try {
    // A board that just rebooted or re-plugged its USB can't be opened for a moment: retry that.
    // A board whose app never lets its USB code run (firmware 0.2.0 with Hello did) answers nothing and
    // may not even take our bytes: say so after a while instead of "finding it" forever.
    const stuck = new Promise<never>((_, rej) => setTimeout(() => rej(new Error(STUCK)), 30000));
    for (let tries = 0; ; tries++) {
      try { await Promise.race([talk(w), stuck]); break; } catch (e: any) {
        if (tries >= 12 || !/failed to open|busy|access denied|already open/i.test(e?.message || "")) throw e;
        await new Promise((res) => setTimeout(res, 700));
      }
    }
    w.short = w.uid ? shortId(w.uid) : "??????";
    w.state = "ready";
    w.readyAt = Date.now();
  } catch (e: any) {
    // Unplugged meanwhile (a restart's USB drop, 2026-09-29: "Something else has this wedgie open" after
    // every update): stay gone; its connect event identifies it again.
    if ((w.state as string) === "gone") return;   // set by the disconnect listener while talk() ran
    w.state = "error";
    w.error = e?.message || String(e);
    console.warn("[wedgie] identify failed:", w.error);
    if (/failed to open|busy|access denied|already open/i.test(w.error || "")) w.error = "Another tab has your wedgie. Close other wedgie.dev tabs (or mpremote, Thonny), then try again." + (isLinux() ? " " + LINUX_FIX : "");
  }
  emit();
}

// Plugging in: the WEDGIE drive (0.1.1+) disconnects and reconnects USB about a second after power-up,
// so a wedgie that was just plugged in shows up, vanishes and shows up again as a new port. That's why
// the connect listener waits before identifying, why identify retries a port that won't open yet, and
// why nothing here soft-resets a wedgie: a soft reset used to re-add the drive, drop the port, and
// the replug got identified again (a restart loop). See firmware/boot.py.
// wedgie.dev/batt: the battery firmware (public/device/batt.py) never reads its USB. Up to batt-2 every hello we
// send sits in MicroPython's 260-byte input buffer, and once that's full the board can't hear Ctrl-C either (it
// only sees Ctrl-C on the way into that buffer): 20 s of hellos (~670 bytes) left it deaf until a reset (Austin,
// 12-16: "Read its log" never found it). That page asks 6 times (144 bytes), then goes to the REPL.
let fewHellos = false;
export function askBriefly() { fewHellos = true; }

function talk(w: Wedgie) {
  return withRepl(w, async (r) => {
    await new Promise((res) => setTimeout(res, 150));
    // A wedgie that just plugged in may still be booting (logo, loader, an app making its pictures): keep
    // asking. Ctrl-C only a board that shows a REPL (it echoes our hello, or prints >>>): on a locked wedgie
    // Ctrl-C is the FULL CONTROL? question (hatch.py), which a slow-starting app (Grove 4f7748d, ~5 s)
    // put up after every install (Austin, 2026-10-03). A silent port gets 20 s before the REPL fallback.
    let h: any = null, seen = "";
    const text = r.onText;
    r.onText = (s) => { seen = (seen + s).slice(-400); text?.(s); };
    const repl = () => /type":"hello"|>>>|raw REPL/.test(seen);
    for (let i = 0, end = Date.now() + 20000; !h && (i < 6 || (!fewHellos && !repl() && Date.now() < end)); i++) h = await r.hello(700);
    r.onText = text;
    if (!h) {
      let got: any = null;
      r.onLine = (tag, v) => { if (tag === "id") got = v; };
      await r.write("\r\x03\x03");
      await new Promise((res) => setTimeout(res, 120));
      await r.write("\x01");
      await r.waitFor("raw REPL; CTRL-B to exit\r\n>", 8000).catch(() => { throw new Error("No MicroPython answered. Is it flashed?"); });
      await r.exec(ID_PY, 5000);
      // Back to what it was running, without a soft reset (see above).
      await r.leave({ reset: false });
      if (!got) throw new Error("no answer");
      const cpu = got.machine.includes("RP2350") ? "RP2350" : got.machine.includes("RP2040") ? "RP2040" : "?";
      w.uid = got.uid; w.cpu = cpu; w.micropython = got.mp; w.files = got.files;
      w.board = boardName(cpu, got.wifi, got.machine);
      if (!got.wedgie) {
        w.firmware = got.files.includes("main.py") ? "its own main.py" : "nothing yet";
        w.kind = "micropython";
        return;
      }
      // Wedgie firmware busy in an app that owns the CPU and USB (the Wallet): we stopped it, and main.py
      // (just run by leave) starts it again; the slot (or 0.1.x's menu) may answer now.
      for (let i = 0; i < 8 && !h; i++) h = await r.hello(700);
      if (!h) { w.kind = "wedgie"; w.version = got.wedgie; w.firmware = `wedgie ${got.wedgie}`; w.running = null; return; }
    }
    // wedgie firmware (or the wallet app): take what it says, leave it running.
    w.firmware = `${h.name || "wedgie"} ${h.version || h.fw || ""}`.trim();
    w.kind = String(h.fw || "").startsWith("wedgie-") ? "wedgie" : "wallet";
    w.version = h.version;
    w.apps = h.apps;
    w.carts = h.carts;
    w.free = h.free ?? undefined;
    w.ram = h.ram ?? undefined;
    w.running = w.kind === "wallet" ? "usbwallet" : h.running ?? null;
    w.slot = !!h.slot;
    w.uid = h.uid || h.serial;
    w.micropython = h.micropython;
    w.cpu = h.cpu;
    if (h.backend) w.chip = { type: h.backend === "atecc608" ? "ATECC608" : h.backend, serial: h.serial };
    w.board = h.board || "wedgie";
    if (h.job) w.proof = { state: "unknown", pass: false, facts: [], detail: "It's installing" };   // in install mode: the job owns it
    else if (w.kind === "wedgie" && h.carts) await prove(w, r, false);
    else w.proof = { state: "unknown", pass: false, facts: [],
      detail: w.kind === "wallet" ? "The Wallet is running; it checks the chip itself" : "Update the firmware to check the chip" };
  });
}

/** The chip proven working, once per plug-in, without stopping anything: firmware 0.1.4+
 *  does the chip work on request and the page checks the answer (chipcheck.ts). */
async function prove(w: Wedgie, r: Repl, wait = true) {
  w.proof = { state: "checking", pass: false, detail: "checking the chip", facts: [] };
  emit();
  try {
    // 0.3.53+: busy while its app is using the chip (this check would reset it under the app; 0.3.71+: a whole
    // net fetch, 5-8 s, and an app may fetch several in a row). Wait it out: never call a busy chip broken.
    // An error: ask again a few times before saying "no chip" (10-26: one check caught mid-fetch said wires swapped).
    // Not while it's being found (wait false): until it's ready nobody carries its app's net, so a fetch it's
    // waiting on keeps the chip busy (10-27: ETH Price said No internet for a minute). Busy then: proofLater.
    w.proofLater = false;
    // a new nonce with every ask: the Trust M signs it (0.3.83+), so the answer is this chip's, now (chipcheck.ts)
    let nonce = "";
    const ask = async () => {
      let d = await r.request({ type: "chip", nonce: (nonce = chipNonce()) }, 15000);
      for (let i = 0; d.busy && wait && i < 240; i++) {
        await new Promise((res) => setTimeout(res, 500));
        d = await r.request({ type: "chip", nonce: (nonce = chipNonce()) }, 15000);
      }
      return d;
    };
    let d = await ask();
    for (let i = 0; !d.busy && !d.kind && d.error && i < 3; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      d = await ask();
    }
    if (d.busy) {
      w.proofLater = !wait;
      w.proof = { state: "unknown", pass: false, facts: [], detail: wait ? "Its app is using the chip: check again in a minute" : "Its app is using the chip: checking it soon" };
      return;
    }
    w.chip = d.chip ? { type: d.chip, serial: d.serial, configLocked: d.configLocked } : { type: "none" };
    if (!d.kind) {
      w.proof = { state: "done", pass: false, facts: [], detail: d.error ? `No chip answered, but the I2C lines have power: a data wire and the power wire are probably swapped` :
        "No chip: the I2C lines have no power, so it isn't connected" };
      return;
    }
    w.proof = { state: "done", ...(await checkChip(d, "", nonce, w.version)) };
  } catch (e: any) {
    w.proof = { state: "unknown", pass: false, facts: [], detail: `Couldn't check the chip: ${e?.message || e}` };
  }
}

/** Ask a wedgie to prove its chip again (the detail page's re-check). r: the page's open session. */
export async function reprove(w: Wedgie, r: Repl) { await prove(w, r); emit(); }

// A gone one (its port dropped in a restart) is back as a new entry: that one is identified again.
export function reidentify(w: Wedgie) {
  const live = w.state === "gone" ? list.find((x) => x.uid && x.uid === w.uid && x.state !== "gone") : w;
  if (live) identify(live);
}

/** The wedgie with board ID uid, identified again since `since` (a restart dropped its port; it comes back
 *  as a new port, or as the same one, a new entry either way): null after ms. A checked install's yes
 *  restarts it into install mode (install.ts job()). */
export function waitBack(uid: string, since: number, ms = 20000): Promise<Wedgie | null> {
  const end = Date.now() + ms;
  return new Promise((res) => {
    const look = () => {
      const w = list.find((x) => x.uid === uid && x.state === "ready" && (x.readyAt || 0) > since);
      if (w || Date.now() > end) return res(w || null);
      setTimeout(look, 200);
    };
    look();
  });
}

// A new grant fires no connect event, so the header's count is told directly.
const granted = new Set<() => void>();

// Before the first picker on a Mac: say why the computer is about to ask about Bluetooth.
function explain() {
  return new Promise<boolean>((done) => {
    const el = document.createElement("div");
    el.className = "panel-wrap";
    el.innerHTML = `<div class="card bt-ask" role="dialog" aria-label="Bluetooth access">
      <h3>Your Mac will ask about Bluetooth</h3>
      <p>To find your wedgie, Chrome looks at this computer's serial ports, and macOS counts that as Bluetooth. When it asks, press <b>Allow</b>. wedgie.dev only talks to wedgies plugged into USB.</p>
      <div class="row"><button class="btn" id="bt-no">Not now</button><button class="btn btn-green" id="bt-go">OK, find my wedgie</button></div>
    </div>`;
    const close = (go: boolean) => { el.remove(); done(go); };
    el.addEventListener("click", (e) => { if (e.target === el) close(false); });
    el.querySelector<HTMLElement>("#bt-go")!.onclick = () => close(true);
    el.querySelector<HTMLElement>("#bt-no")!.onclick = () => close(false);
    document.body.appendChild(el);
    el.querySelector<HTMLElement>("#bt-go")!.focus();
  });
}

/** The browser's device picker. Grants this site the port; talks to nothing. */
export async function allow() {
  if (!armedNow && isMac() && !(await explain())) throw new DOMException("not now", "AbortError");
  const pick = navigator.serial.requestPort({ filters: [{ usbVendorId: RPI_VID }] });
  arm(); // picked or cancelled, the Mac has asked by now
  const port = await pick;
  granted.forEach((fn) => fn());
  return port;
}

export async function connectNew() {
  return add(await allow());
}

/** Count plugged-in wedgies without talking to them (the header's Connect button, on any page).
 *  Only ports this site was granted once are visible; opening none of them interrupts nothing. */
// Virtual wedgies (wedgie.dev/virtual, chip/port.ts) count too, armed or not: looking at them asks nothing.
export function watchCount(cb: (n: number) => void) {
  let real = 0;
  const virt = () => V.virtualPorts().length;
  const both = (n = real) => { real = n; cb(real + virt()); };
  V.start();
  V.onVirtual(() => both(), () => both());
  if (!supported()) { both(0); return; }
  if (!armedNow) both(0);
  whenArmed(() => watchPorts(both));
}
function watchPorts(cb: (n: number) => void) {
  const count = async () => cb((await navigator.serial.getPorts()).filter((p) => p.getInfo().usbVendorId === RPI_VID && (p as any).connected !== false).length);
  count();
  granted.add(count);
  navigator.serial.addEventListener("connect", () => setTimeout(count, 300));
  navigator.serial.addEventListener("disconnect", () => setTimeout(count, 300));
}

let virtualOn = false;
export function start() {
  if (!virtualOn) {
    virtualOn = true;
    V.start();
    for (const p of V.virtualPorts()) add(p as unknown as SerialPort);
    V.onVirtual((p) => setTimeout(() => { if (p.connected) add(p as unknown as SerialPort); }, 1200),   // let it boot, as a plugged-in one
      (p) => { for (const w of list) if (w.port === (p as unknown)) w.state = "gone"; emit(); });
  }
  if (supported()) whenArmed(startPorts);
}
async function startPorts() {
  for (const p of await navigator.serial.getPorts()) if (p.getInfo().usbVendorId === RPI_VID) add(p);
  navigator.serial.addEventListener("connect", (e: Event) => {
    const port = ((e as any).port || e.target) as SerialPort;
    setTimeout(() => add(port), 1200); // let it boot
  });
  navigator.serial.addEventListener("disconnect", (e: Event) => {
    const port = ((e as any).port || e.target) as SerialPort;
    for (const w of list) if (w.port === port) w.state = "gone";
    emit();
  });
}
