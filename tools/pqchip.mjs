// PQ Safe Signer (clawdbotatg/wedgie-pqsafe) on a virtual RP2040 (rp2040js, the real MicroPython build:
// tools/rp2040/chip.mjs), sent what a hacked page would send. It warns, it never refuses, so the test is:
//  - every warning is on the screen, none under the buttons (each page is read off the LCD's wire);
//  - a plain ETH send takes one press; call data or an unknown chain takes a 3 s hold of green; delegatecall,
//    a call to the Safe itself or a gas refund takes a red screen and a 6 s hold. A tap, or a shorter hold,
//    never signs;
//  - red says no at every page; numbers that aren't whole numbers are refused before any question.
// The virtual chip has no secure chip, so a yes ends at the chip step with its error: "reached the chip".
//   node tools/pqchip.mjs [--app <wedgie-pqsafe checkout>] [--shots <dir>]      (default: the shelf's copy)
// Needs uv (the flash image: littlefs-python).
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";
import { firmware, image } from "./rp2040/image.mjs";
import { host } from "./rp2040/chip.mjs";

const args = process.argv.slice(2);
const appDir = args.includes("--app") ? args[args.indexOf("--app") + 1] : null;
const shots = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const F = firmware();
if (appDir) {
  const a = JSON.parse(readFileSync(join(appDir, "wedgie.json"), "utf8")).apps[0];
  const i = F.carts.findIndex((c) => c.mod === "pqsafe");
  if (i >= 0) F.carts.splice(i, 1);
  F.app(a, Object.fromEntries(a.files.filter((n) => existsSync(join(appDir, n))).map((n) => [n, readFileSync(join(appDir, n))])));
}
const cart = F.carts.find((c) => c.mod === "pqsafe");
console.log(`PQ Safe Signer (${appDir || "the shelf's copy"}): ${cart.files.join(" ")}`);

const PK = "58298df8c9806d76f925edc92afa2f07" + "00112233445566778899aabbccddeeff";
const KEYS = { A: 15, B: 17, X: 19, Y: 21, up: 2, down: 18, left: 16, right: 20, press: 3 };
const BAD = /MemoryError|memory allocation failed|wedgie broke/;
let all = "", failed = 0, id = 100;
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };

const h = host({ fs: image(F, "pqsafe", { "saves/pqsafe/pk.json": Buffer.from(JSON.stringify(PK)) }), onData: (b) => { all += Buffer.from(b).toString("latin1"); } });
for (const p of Object.values(KEYS)) h.chip.mcu.gpio[p].setInputValue(true);
const A = h.chip.mcu.gpio[KEYS.A];
/** Hold a button down for ms of the chip's time. */
const hold = (k, ms) => { const p = h.chip.mcu.gpio[KEYS[k]]; p.setInputValue(false); h.chip.run(ms); p.setInputValue(true); h.chip.run(120); };
const tap = (k) => hold(k, 150);

// the ST7789 on SPI1 (DC on GP8), read off the wire as src/chip/sim.ts does
const frame = Buffer.alloc(240 * 240 * 2);
{
  const spi = h.chip.mcu.spi[1], dc = h.chip.mcu.gpio[8], lcd = { cmd: 0, args: [], xs: 0, xe: 239, ys: 0, ye: 239, cur: 0 };
  spi.onTransmit = (b) => {
    if (!dc.outputValue) { lcd.cmd = b; lcd.args = []; if (b === 0x2c) lcd.cur = 0; }
    else if (lcd.cmd === 0x2a || lcd.cmd === 0x2b) {
      lcd.args.push(b);
      if (lcd.args.length === 4) {
        const s0 = (lcd.args[0] << 8) | lcd.args[1], e = (lcd.args[2] << 8) | lcd.args[3];
        if (lcd.cmd === 0x2a) { lcd.xs = s0; lcd.xe = e; } else { lcd.ys = s0; lcd.ye = e; }
      }
    } else if (lcd.cmd === 0x2c) {
      const ww = lcd.xe - lcd.xs + 1, p = lcd.cur >> 1, x = lcd.xs + (p % ww), y = lcd.ys + Math.floor(p / ww);
      if (x < 240 && y < 240) frame[(y * 240 + x) * 2 + (lcd.cur & 1)] = b;
      lcd.cur++;
    }
    spi.completeTransmit(0);
  };
}
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
function png(file) {
  const raw = Buffer.alloc((240 * 3 + 1) * 240);
  for (let y = 0; y < 240; y++) for (let x = 0; x < 240; x++) {
    const v = frame.readUInt16BE(2 * (y * 240 + x)), o = y * 721 + 1 + 3 * x;
    raw[o] = (v >> 11) << 3; raw[o + 1] = ((v >> 5) & 63) << 2; raw[o + 2] = (v & 31) << 3;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(240, 0); ihdr.writeUInt32BE(240, 4); ihdr[8] = 8; ihdr[9] = 2;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}
/** The screen's background: "red" (the warning screen), "black" or "other". Read at a corner pixel under the title. */
const bg = () => { const v = frame.readUInt16BE(2 * (36 * 240 + 10)), r = v >> 11, g = (v >> 5) & 63; return r > 20 && g < 20 ? "red" : r < 6 && g < 12 ? "black" : "other"; };
const snap = () => Buffer.from(frame).toString("latin1");

if (!h.until((b) => b.includes('"ready"'), 30000, 20)) { console.log("no ready line:", JSON.stringify(h.out.slice(-400))); process.exit(1); }
h.chip.run(1500);
const hi = h.req({ type: "hello", id: ++id }, 8000);
check(hi?.running === "pqsafe" && hi?.pq === PK, `hello: running pqsafe (${hi?.app}), its key (${hi?.ram} B free)`);
if (shots) png(join(shots, "home.png"));

const SAFE = "0x8aafd464ecbd1a5061b896a050bbcdcf274a683c", TO = "0x1111111111111111111111111111111111111111", Z = "0x" + "0".repeat(40);
const BASE = { chainId: 1, safe: SAFE, to: TO, value: "2000000000000000", data: "0x", operation: 0, safeTxGas: "0", baseGas: "0", gasPrice: "0", gasToken: Z, refundReceiver: Z, nonce: 0 };

/** Send a pq_sign. steps: what to do at each page, in order: "tap", "no", or a number (ms to hold green).
 *  Returns { got, pages: [{bg}], secs }. A page is "new" when the screen changes after a step. */
/** Run until the screen has not changed for 500 ms (or stop() says so). */
function still(stop = () => false) {
  for (let last = snap(), t = h.chip.ms; h.chip.ms - t < 500 && !stop();) {
    h.chip.run(50);
    const now = snap();
    if (now !== last) { last = now; t = h.chip.ms; }
  }
}
function sign(tx, steps, name, wait = 0) {
  const rid = ++id, re = new RegExp(`\\{[^\\n]*"id": ${rid}[,}][^\\n]*\\n`), before = all.length;
  let got = null;
  const answered = () => { const m = h.out.match(re); if (m) got = JSON.parse(m[0]); return !!m; };
  still();                                  // the home screen from the last test is drawn
  h.take();
  let was = snap();
  h.chip.write(JSON.stringify({ id: rid, type: "pq_sign", tx }) + "\n");
  const pages = [];
  for (let i = 0; i < steps.length && !got; i++) {
    h.until(() => answered() || snap() !== was, i ? 4000 : 10000, 20);      // the next page starts to draw (or it's the same page)
    still(answered);                        // ...and is all there
    h.chip.run(700);                        // its first 600 ms are over (ui.SETTLE)
    if (answered()) break;
    if (snap() !== was) {                   // a new page, not the one a tap left as it was
      pages.push({ bg: bg() });
      if (shots && name) png(join(shots, `${name}-${pages.length}.png`));
    }
    was = snap();
    const s = steps[i];
    if (s === "tap") tap("A"); else if (s === "no") tap("Y"); else hold("A", s);
  }
  if (!got) h.until(answered, wait || 2500, 20);
  return { got, pages, out: all.slice(before) };
}
/** After a test that must not have signed: say no, so the app is back home. */
const clear = () => { h.take(); tap("Y"); h.until((b) => b.includes("refused"), 4000, 20); h.take(); h.chip.run(500); };
const atChip = (r) => r.got && r.got.type === "error" && !/bad tx|too much|no key/.test(r.got.error || "") && !BAD.test(r.out);
const say = (r) => `${r.got?.type || "no answer"}${r.got?.error ? " (" + r.got.error.slice(0, 40) + ")" : ""}`;

// ---- bad fields: refused before any question
for (const [what, t] of [["a float value", { ...BASE, value: 1.5 }], ["true as a value", { ...BASE, value: true }], ["a hex string value", { ...BASE, value: "0x10" }],
  ["a negative value", { ...BASE, value: "-1" }], ["operation 2", { ...BASE, operation: 2 }], ["a short address", { ...BASE, to: "0x1234" }], ["no nonce", { ...BASE, nonce: undefined }]]) {
  const r = h.req({ id: ++id, type: "pq_sign", tx: t }, 8000);
  check(r?.type === "error" && /bad tx/.test(r.error), `${what}: an error, no question (${r?.error})`);
}

// ---- a plain send: one black page, one press
let r = sign(BASE, ["no"], "plain");
check(r.got?.type === "refused" && r.pages.length === 1 && r.pages[0].bg === "black", `plain send, red: ${say(r)}, 1 black page`);
r = sign(BASE, ["tap"], null, 40000);
check(atChip(r) && r.pages.length === 1, `plain send, one press of green: reached the chip (${say(r)})`);

// ---- call data to another contract: Careful, hold 3 s
const DATA = { ...BASE, value: "0", data: "0xa9059cbb" + "00".repeat(64) };
r = sign(DATA, ["tap", "tap", 1500], "data");
check(!r.got && r.pages.length === 2 && r.pages[1].bg === "black", `call data: a tap and a 1.5 s hold on the warning don't sign (${say(r)})`);
clear();
r = sign(DATA, ["tap", 3300], null, 40000);
check(atChip(r) && r.pages.length === 2, `call data: next, then a 3.3 s hold: reached the chip (${say(r)})`);
r = sign(DATA, ["tap", "no"]);
check(r.got?.type === "refused", `call data: red on the warning says no (${say(r)})`);

// ---- an unknown chain
r = sign({ ...BASE, chainId: 31337 }, ["tap", 3300], "chain", 40000);
check(atChip(r) && r.pages.length === 2 && r.pages[1].bg === "black", `unknown chain: a warning page, a 3.3 s hold (${say(r)})`);

// ---- each thing that can take everything: a red screen, hold 6 s
const EVIL = "0x" + "66".repeat(20), TOKEN = "0x" + "a0b8".repeat(10);
const L2 = [["delegatecall", { ...BASE, operation: 1, data: "0x12345678" }],
  ["a call to the Safe itself", { ...BASE, to: SAFE, value: "0", data: "0x0d582f13" + "00".repeat(64) }],
  ["a gas refund in ETH", { ...BASE, baseGas: "1000000000", gasPrice: "1000000000000", refundReceiver: EVIL }],
  ["a gas refund in a token", { ...BASE, gasPrice: "1", baseGas: "1000000", gasToken: TOKEN, refundReceiver: EVIL }],
  ["a gas refund to whoever runs it", { ...BASE, gasPrice: "5" }]];
for (const [what, t] of L2) {
  const slug = what.replace(/[^a-z]+/gi, "-");
  r = sign(t, ["tap", "tap", 3300], slug);
  check(!r.got && r.pages.length === 2 && r.pages[1].bg === "red", `${what}: a red page; a tap and a 3.3 s hold don't sign (${say(r)})`);
  clear();
  r = sign(t, ["tap", 6400], null, 40000);
  check(atChip(r) && r.pages.length === 2, `${what}: a 6.4 s hold: reached the chip (${say(r)})`);
}

// ---- all of it at once, with the longest amount there is: every page shown, nothing lost
const ALL = { ...BASE, chainId: "115792089237316195423570985008687907853269984665640564039457584007913129639935", to: SAFE, value: "115792089237316195423570985008687907853269984665640564039457584007913129639935",
  operation: 1, data: "0x" + "ab".repeat(2000), gasPrice: "1", gasToken: TOKEN, refundReceiver: EVIL };
r = sign(ALL, ["tap", "tap", "tap", "tap", "tap"], "all");
const n = r.pages.length;
check(!r.got && n >= 3 && r.pages.slice(1).every((p) => p.bg === "red"), `everything at once: ${n} pages, the warnings red, taps never sign (${say(r)})`);
clear();
r = sign(ALL, ["tap", ...Array(n - 2).fill("tap"), 6400], null, 40000);
check(atChip(r), `everything at once: next through ${n - 1} pages, a 6.4 s hold on the last: reached the chip (${say(r)})`);
r = sign(ALL, ["tap", "no"]);
check(r.got?.type === "refused", `everything at once: red on a middle page says no (${say(r)})`);

// ---- a press sent over USB is not a press
r = (() => { const rid = ++id; h.take(); h.chip.write(JSON.stringify({ id: rid, type: "pq_sign", tx: BASE }) + "\n"); h.chip.run(1500);
  for (const k of ["A", "press"]) h.chip.write(JSON.stringify({ id: ++id, type: "key", key: k }) + "\n" + JSON.stringify({ id: ++id, type: "press", k }) + "\n");
  h.chip.run(3000); return { signed: /pq_sig|@sig/.test(h.out), out: h.out }; })();
check(!r.signed && !BAD.test(r.out), "USB messages while the question is up sign nothing");
clear();

check(!BAD.test(all), "no memory error anywhere");
const end = h.req({ type: "hello", id: ++id }, 8000);
console.log(`     free heap at the end: ${end?.ram} bytes`);
console.log(failed ? `${failed} FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
