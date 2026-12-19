// PQ Safe Signer (clawdbotatg/wedgie-pqsafe) on a virtual RP2040 (rp2040js, the real MicroPython build:
// tools/rp2040/chip.mjs), sent what a hacked page would send. It warns, it never refuses, so the test is:
//  - every warning is on the screen, none under the buttons (each page is read off the LCD's wire);
//  - a plain ETH send takes one press; so does a call its descriptor reads with nothing red (a USDC send, with
//    the bundle wedgie.dev/pqsafe sends from public/clear); an unknown chain takes a 3 s hold of green; a call
//    it can't read, a delegatecall, a new owner or a gas refund takes a red page and a 6 s hold. A tap, or a
//    shorter hold, never signs;
//  - red says no at every page; numbers that aren't whole numbers are refused before any question.
// The virtual chip has no secure chip, so a yes ends at the chip step with its error: "reached the chip".
// Then a whole signature in the REPL with a stand-in chip: it must be, byte for byte, the one wedgie-pq's signer
// makes on this computer (which gives ethereum/lean-sphincs's own test vectors), it must check in src/pq/lsp.ts, and the RAM
// is searched for the secret after (it must be gone). The key's saved tree comes from this computer: making it
// on the chip is 2 minutes of its time (tools/pqreal.mjs does that). --no-sign skips that part; --only-sign runs just it. Then both keys
// (a Safe whose owner needs the chip's P-256 key too): --only-both runs just that.
//   node tools/pqchip.mjs [--app <wedgie-pqsafe checkout>] [--shots <dir>]      (default: the shelf's copy)
// Needs uv (the flash image: littlefs-python), cc, and ../wedgie-pq (mp/lsp/lsp.c; or WEDGIE_PQ=<a checkout>).
//   node tools/pqchip.mjs --slh --app <wedgie-slhdsasafe checkout>: SLH-DSA Safe Signer (clawdbotatg/wedgie-slhdsasafe),
//     the same run. Its signature is wedgie-pq's mp/slh/slh.c's, byte for byte, and checks in src/pq/slh.ts. No
//     count and no saved tree; in their place: a saved key that isn't the seed's, a signature damaged before its
//     last check (no byte leaves), a new key saved only after its test signature, the key started on the wedgie.
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";
import { firmware, image } from "./rp2040/image.mjs";
import { host } from "./rp2040/chip.mjs";
import * as E from "../src/safe/eth.ts";
import * as Clear from "../src/safe/clear.ts";

import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
const root0 = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const SLH = args.includes("--slh"), MOD = SLH ? "slhdsasafe" : "pqsafe", NAME = SLH ? "SLH-DSA Safe Signer" : "PQ Safe Signer";
/** A REPL script written for pqsafe, for this app: the module under the same name. */
const PY = (t) => SLH ? t.replace(/^(import [^\n]*\b)pqsafe, save/m, "$1slhdsasafe as pqsafe, save") : t;
const appDir = args.includes("--app") ? args[args.indexOf("--app") + 1] : null;
const shots = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
const F = firmware();
if (appDir) {
  const a = JSON.parse(readFileSync(join(appDir, "wedgie.json"), "utf8")).apps[0];
  const i = F.carts.findIndex((c) => c.mod === MOD);
  if (i >= 0) F.carts.splice(i, 1);
  a.chipuse = true;                   // as the release says of it (tools/release.mjs: its code opens the chip)
  F.app(a, Object.fromEntries(a.files.filter((n) => existsSync(join(appDir, n))).map((n) => [n, readFileSync(join(appDir, n))])));
}
const cart = F.carts.find((c) => c.mod === MOD);
if (!cart) { console.log(`FAIL ${NAME} is not on the shelf: --app <its checkout>`); process.exit(1); }
console.log(`${NAME} (${appDir || "the shelf's copy"}): ${cart.files.join(" ")}`);

const PK = SLH ? "58298df8c9806d76f925edc92afa2f07" + "00112233445566778899aabbccddeeff" : "58298df8c9806d76f925edc92afa2f07a1b2" + "00112233445566778899aabbccddeeff0c1d";
const KEYS = { A: 15, B: 17, X: 19, Y: 21, up: 2, down: 18, left: 16, right: 20, press: 3 };
const BAD = /MemoryError|memory allocation failed|wedgie broke/;
let all = "", failed = 0, id = 100;
if (args.includes("--log")) process.on("exit", () => writeFileSync(args[args.indexOf("--log") + 1], all));     // all the chip said
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };

const SAFE = "0x8aafd464ecbd1a5061b896a050bbcdcf274a683c", TO = "0x1111111111111111111111111111111111111111", Z = "0x" + "0".repeat(40);
const BASE = { chainId: 1, safe: SAFE, to: TO, value: "2000000000000000", data: "0x", operation: 0, safeTxGas: "0", baseGas: "0", gasPrice: "0", gasToken: Z, refundReceiver: Z, nonce: 0 };
if (!args.includes("--only-sign") && !args.includes("--only-both")) {
Clear.loadFrom(async (p) => { try { return JSON.parse(readFileSync(join(root0, "public", "clear", `${p}.json`), "utf8")); } catch { return null; } });
const h = host({ fs: image(F, MOD, { [SLH ? "saves/slhdsasafe/pk.json" : "saves/pqsafe/spk.json"]: Buffer.from(JSON.stringify(PK)) }), onData: (b) => { all += Buffer.from(b).toString("latin1"); } });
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
const isRed = (x, y) => { const v = frame.readUInt16BE(2 * (y * 240 + x)), r = v >> 11, g = (v >> 5) & 63; return r > 20 && g < 20; };
/** A page's look: "red" (a red screen, or a black one with a red title: both take the long hold), "black" or
 *  "other". The background is read at the left edge, where no text reaches; the title is rows 54-70. */
const bg = () => {
  const v = frame.readUInt16BE(2 * (100 * 240 + 1)), r = v >> 11, g = (v >> 5) & 63;
  if (r > 20 && g < 20) return "red";
  if (!(r < 6 && g < 12)) return "other";
  for (let y = 54; y < 70; y++) for (let x = 0; x < 240; x++) if (isRed(x, y)) return "red";
  return "black";
};
const snap = () => Buffer.from(frame).toString("latin1");
/** A question is up: the green bar and the red bar are at the bottom (the busy screen and home have none). */
const asked = () => { const px = (y) => frame.readUInt16BE(2 * (y * 240 + 3)), g = px(200), r = px(230); return ((g >> 5) & 63) > 40 && (g >> 11) < 10 && (r >> 11) > 20 && ((r >> 5) & 63) < 20; };

if (!h.until((b) => b.includes('"ready"'), 30000, 20)) { console.log("no ready line:", JSON.stringify(h.out.slice(-400))); process.exit(1); }
h.chip.run(1500);
const hi = h.req({ type: "hello", id: ++id }, 8000);
check(hi?.running === MOD && hi?.pq === PK, `hello: running ${MOD} (${hi?.app}), its key (${hi?.ram} B free)`);
if (shots) png(join(shots, "home.png"));
if (SLH) {     // green starts a key only when there is none
  tap("A"); h.chip.run(1500);
  check(!asked() && !/pq_key|refused/.test(h.out), "a wedgie with a key: green at home asks nothing");
}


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
function sign(tx, steps, name, wait = 0, cb = null) {
  still();
  const pre = [], looks = [], mark = all.length;
  if (Array.isArray(cb)) {              // a batch call by call (version 20): the data, then [place, bundle] each and a pq_pre
    let at = 0;
    for (let o = 2; o < tx.data.length; o += hi.pq_chunk) {
      const hex = tx.data.slice(o, o + hi.pq_chunk), a = h.req({ id: ++id, type: "pq_data", at, hex }, 20000);
      at += hex.length / 2;
      if (a?.type !== "pq_data" || a.have !== at) { console.log("     piece:", JSON.stringify(a)); break; }
    }
    for (const [i, b] of cb) {
      for (let o = 0; o < b.length; o += hi.pq_chunk) {
        const a = h.req({ id: ++id, type: "pq_clear", at: o / 2, hex: b.slice(o, o + hi.pq_chunk), ...(o ? {} : { n: b.length / 2 }) }, 20000);
        if (a?.type !== "pq_clear") console.log("     clear piece:", JSON.stringify(a));
      }
      pre.push(h.req({ id: ++id, type: "pq_pre", call: i, chainId: tx.chainId, safe: tx.safe }, 90000));
      h.chip.run(600);                      // the busy screen stays up between calls: no home screen, no redraw
      looks.push(snap());
    }
    tx = { ...tx, data: "@" };
    cb = null;
  }
  for (let o = 0; cb && o < cb.length; o += hi.pq_chunk) {     // the clear-signing bundle first, in pieces
    const a = h.req({ id: ++id, type: "pq_clear", at: o / 2, hex: cb.slice(o, o + hi.pq_chunk), ...(o ? {} : { n: cb.length / 2 }) }, 20000);
    if (a?.type !== "pq_clear") console.log("     clear piece:", JSON.stringify(a));
  }
  if (tx.data && tx.data.length > 2 + 2 * 200) {     // a long one: its data in pieces, then "@"
    let at = 0;
    for (let o = 2; o < tx.data.length; o += hi.pq_chunk) {
      const hex = tx.data.slice(o, o + hi.pq_chunk), a = h.req({ id: ++id, type: "pq_data", at, hex }, 20000);
      at += hex.length / 2;
      if (a?.type !== "pq_data" || a.have !== at) { console.log("     piece:", JSON.stringify(a)); break; }
    }
    tx = { ...tx, data: "@" };
  }
  const rid = ++id, re = new RegExp(`\\{[^\\n]*"id": ${rid}[,}][^\\n]*\\n`), before = all.length;
  let got = null;
  const answered = () => { const m = h.out.match(re); if (m) got = JSON.parse(m[0]); return !!m; };
  still();                                  // the home screen from the last test is drawn
  h.take();
  let was = snap();
  h.chip.write(JSON.stringify({ id: rid, type: "pq_sign", tx }) + "\n");
  const pages = [];
  for (let i = 0; i < steps.length && !got; i++) {
    h.until(() => answered() || (snap() !== was && asked()), i ? 4000 : 60000, 20);      // the next page starts to draw (or it's the same page)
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
  return { got, pages, pre, looks: new Set(looks).size, out: all.slice(before), said: (all.slice(mark).match(/pqsafe: [^\r\n]*/g) || []).join(" | ") };
}
/** After a test that must not have signed: say no, so the app is back home. */
const clear = () => { h.take(); tap("Y"); h.until((b) => b.includes("refused"), 4000, 20); h.take(); h.chip.run(500); };
const atChip = (r) => r.got && r.got.type === "error" && !/bad tx|too much|no key/.test(r.got.error || "") && !BAD.test(r.out);
const say = (r) => `${r.got?.type || "no answer"}${r.got?.error ? " (" + r.got.error.slice(0, 40) + ")" : ""}`;

// ---- a Uniswap sell from a Safe: approve, Permit2, swap, in one batch (--sell: only this). One bundle for all three
// is 7.3 KB and a wedgie holds 6.6: the swap's descriptor was left out and it came up "Unknown" on a real wedgie
// (Austin, 12-10). Call by call, each is read. tools/pqchip-sell.json: real router calls from Ethereum.
{
  const { asSafeTx, unbatch } = await import("clear-signing-safe-kit");
  const V = JSON.parse(readFileSync(join(root0, "tools", "pqchip-sell.json"), "utf8"));
  const WBTC = "0x2260fac5e5542a773aa44fbcfedf7c193bc2c599", P2 = "0x000000000022d473030f116ddee9f6b43ac78ba3";
  const calls = (d) => [{ to: WBTC, value: 0n, data: E.call("approve(address,uint256)", [E.aword(P2), E.word((1n << 256n) - 1n)]) },
    { to: P2, value: 0n, data: E.call("approve(address,address,uint160,uint48)", [E.aword(WBTC), E.aword(V.router), E.word((1n << 160n) - 1n), E.word(1799536794n)]) },
    { to: V.router, value: 0n, data: d }];
  const cbs1 = (one) => one.length / 2 < 5000;
  const perCall = async (t) => (await Promise.all(unbatch(t.data).map(async (c, i) => [i, await Clear.bundle(hi.pq_clear, t.chainId, { to: c.to, data: c.data, operation: 0, safe: t.safe })]))).filter((x) => x[1]);
  check(hi.pq_pre === 1, `hello says it reads a batch call by call (pq_pre: ${hi.pq_pre})`);
  for (const [n, d] of V.sells.slice(0, args.includes("--sell") ? 3 : 1).map((x, i) => [i + 1, x.data])) {
    const b = asSafeTx(calls(d)), t = { ...BASE, to: b.to, value: "0", data: b.data, operation: b.operation };
    const one = await Clear.bundle(hi.pq_clear, 1, t);
    let r = sign(t, [...Array(20).fill("tap"), 3300], `sell${n}-old`, 0, one);
    check(r.got?.type !== "pq_sig" && cbs1(one) && r.pages.length >= 3, `sell ${n}, one bundle for all (${one.length / 2} B: the swap's descriptor is left out): ${r.pages.length} pages, not signed`);
    clear();
    const cbs = await perCall(t);
    r = sign(t, [...Array(20).fill("tap"), 3300], `sell${n}`, 0, cbs);
    const np = r.pages.length;
    check(cbs.length === 3 && r.pre.every((a) => a?.type === "pq_pre" && a.read === true), `sell ${n}, call by call (${cbs.map((x) => x[1].length / 2).join(", ")} B): each call is read (${JSON.stringify(r.pre.map((a) => a?.read ?? a?.error))}${r.said ? " " + r.said : ""})`);
    check(r.looks === 1, `sell ${n}: one busy screen through all three reads, no flashing (${r.looks} different screens)`);
    check(r.got?.type !== "pq_sig" && np >= 3 && !/no memory/.test(r.said), `sell ${n}: ${np} pages, no memory error; taps and a 3.3 s hold don't sign (${say(r)}${r.said ? " " + r.said : ""})`);
    clear();
    r = sign(t, [...Array(np - 1).fill("tap"), 6400], null, 40000, cbs);
    check(atChip(r) && r.pages.length === np, `sell ${n}: a 6.4 s hold on the last: reached the chip (${say(r)})`);
  }
  {     // the data sent, then a pq_sign with no pq_pre at all: read as before; "@" with nothing sent: refused
    const g = h.req({ id: ++id, type: "pq_sign", tx: { ...BASE, data: "@" } }, 8000);
    check(g?.type === "error" && /no data/.test(g.error), `"@" with no data sent ahead: an error, no question (${g?.error})`);
    const g2 = h.req({ id: ++id, type: "pq_pre", call: 0, chainId: 1, safe: SAFE }, 8000);
    check(g2?.type === "error" && /data first/.test(g2.error), `a pq_pre with no data sent ahead: an error (${g2?.error})`);
  }
  if (args.includes("--sell")) { console.log(failed ? `${failed} FAILED` : "all checks passed"); process.exit(failed ? 1 : 0); }
}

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

// ---- a call nothing reads (no bundle): a red "Unknown" page, hold 6 s
const DATA = { ...BASE, value: "0", data: "0xdeadbeef" + "00".repeat(64) };
r = sign(DATA, ["tap", "tap", 3300], "unknown");
check(!r.got && r.pages.length === 1 && r.pages[0].bg === "red", `a call it can't read: a red page; a tap and a 3.3 s hold don't sign (${say(r)})`);
clear();
r = sign(DATA, [6400], null, 40000);
check(atChip(r) && r.pages.length === 1, `a call it can't read: a 6.4 s hold: reached the chip (${say(r)})`);
r = sign(DATA, ["no"]);
check(r.got?.type === "refused", `a call it can't read: red says no (${say(r)})`);

// ---- read from its descriptor, as wedgie.dev/pqsafe sends it (public/clear/<its tag>)
const USDC = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", OWNER = "0x" + "77".repeat(20);
const withClear = async (t) => [t, await Clear.bundle(hi.pq_clear, t.chainId, t)];
{
  const [t, cb] = await withClear({ ...BASE, to: USDC, value: "0", data: E.call("transfer(address,uint256)", [E.aword(TO), E.word(25_000000n)]) });
  check(!!cb, `a bundle for a USDC send from clear/${hi.pq_clear} (${cb ? cb.length / 2 : 0} B)`);
  r = sign(t, ["no"], "usdc", 0, cb);
  check(r.got?.type === "refused" && r.pages.length === 1 && r.pages[0].bg === "black", `a USDC send, read: 1 black page, red says no (${say(r)})`);
  r = sign(t, ["tap", "tap", 1500], null, 0, cb);
  check(!r.got && r.pages.length === 2, `a USDC send, read: a second page says "not audited"; a tap and a 1.5 s hold don't sign (${say(r)})`);
  clear();
  r = sign(t, ["tap", 3300], "usdc-b", 40000, cb);
  check(atChip(r) && r.pages.length === 2, `a USDC send, read: next, then a 3.3 s hold: reached the chip (${say(r)})`);
  r = sign(t, ["tap", 3300], "usdc-junk", 0, "00".repeat(300));
  check(!r.got && r.pages[0]?.bg === "red", `the same with a junk bundle: a red page, never an error (${say(r)})`);
  clear();
  r = sign(t, ["tap", 3300], "usdc-nobundle");
  check(!r.got && r.pages[0]?.bg === "red", `the same with no bundle: a red page, a tap and a 3.3 s hold don't sign (${say(r)})`);
  clear();
}
// A new owner (audit 12-10, A1). This wedgie's own owner contract: "THIS wedgie", one press. Anyone else's: a red
// page after it, hold 6 s, alone or inside a batch. Version 15 and before took a stranger with one press.
check(/^0x[0-9a-fA-F]{40}$/.test(hi.pq_owner || ""), `hello gives its owner contract (${hi.pq_owner})`);
for (const [what, slug, data] of [["add this wedgie as an owner", "addme", E.addOwnerData(hi.pq_owner, 1)], ["remove an owner", "removeowner", E.removeOwnerData(E.SENTINEL, OWNER, 1)]]) {
  const [t, cb] = await withClear({ ...BASE, to: SAFE, value: "0", data });
  check(!!cb, `a bundle for "${what}" (${cb ? cb.length / 2 : 0} B)`);
  r = sign(t, ["no"], slug, 0, cb);
  check(r.got?.type === "refused" && r.pages.length === 1 && r.pages[0].bg === "black", `${what}, read: 1 black page, red says no (${say(r)})`);
  r = sign(t, ["tap"], null, 40000, cb);
  check(atChip(r) && r.pages.length === 1, `${what}, read: one press of green: reached the chip (${say(r)})`);
}
{
  const { asSafeTx } = await import("clear-signing-safe-kit");
  const b = asSafeTx([{ to: TO, value: 10n ** 15n, data: "0x" }, { to: SAFE, value: 0n, data: E.call("swapOwner(address,address,address)", [E.aword(E.SENTINEL), E.aword(hi.pq_owner), E.aword(OWNER)]) }]);
  for (const [what, slug, tx] of [["add an owner that isn't this wedgie's", "addowner", { ...BASE, to: SAFE, value: "0", data: E.addOwnerData(OWNER, 1) }],
    ["a batch that swaps this wedgie for someone else", "swapbatch", { ...BASE, to: b.to, value: String(b.value), data: b.data, operation: b.operation }]]) {
    const [t, cb] = await withClear(tx);
    r = sign(t, [...Array(8).fill("tap"), 3300], slug, 0, cb);
    const np = r.pages.length;
    check(!r.got && np >= 2 && r.pages[np - 1].bg === "red", `${what}: ${np} pages, the last red; taps and a 3.3 s hold don't sign (${say(r)})`);
    clear();
    r = sign(t, [...Array(np - 1).fill("tap"), 6400], null, 40000, cb);
    check(atChip(r) && r.pages.length === np, `${what}: a 6.4 s hold on the last: reached the chip (${say(r)})`);
  }
}
{     // a batch: a USDC send and an ETH send, one page each
  const calls = [{ to: USDC, value: 0n, data: E.call("transfer(address,uint256)", [E.aword(TO), E.word(1_000000n)]) }, { to: TO, value: 10n ** 15n, data: "0x" }];
  const { asSafeTx } = await import("clear-signing-safe-kit");
  const b = asSafeTx(calls);
  const [t, cb] = await withClear({ ...BASE, to: b.to, value: String(b.value), data: b.data, operation: b.operation });
  r = sign(t, ["tap", "tap", 3300], "batch", 40000, cb);
  check(atChip(r) && r.pages.length >= 2 && r.pages.every((p) => p.bg === "black"), `a batch of a USDC send and an ETH send, read: ${r.pages.length} black pages, a 3.3 s hold on the last: reached the chip (${say(r)})`);
}

// ---- an unknown chain
r = sign({ ...BASE, chainId: 31337 }, ["tap", "tap", 1500], "chain");
check(!r.got && r.pages.length === 2, `unknown chain: a warning page; a tap and a 1.5 s hold don't sign (${say(r)})`);
clear();
r = sign({ ...BASE, chainId: 31337 }, ["tap", 3300], null, 40000);
check(atChip(r) && r.pages.length === 2, `unknown chain: a 3.3 s hold: reached the chip (${say(r)})`);

// ---- each thing that can take everything: red, hold 6 s
const EVIL = "0x" + "66".repeat(20), TOKEN = "0x" + "a0b8".repeat(10);
const L2 = [["delegatecall", 1, { ...BASE, operation: 1, data: "0x12345678" }],
  ["a call to the Safe itself it can't read", 1, { ...BASE, to: SAFE, value: "0", data: "0x12345678" + "00".repeat(64) }],
  ["a gas refund in ETH", 2, { ...BASE, baseGas: "1000000000", gasPrice: "1000000000000", refundReceiver: EVIL }],
  ["a gas refund in a token", 2, { ...BASE, gasPrice: "1", baseGas: "1000000", gasToken: TOKEN, refundReceiver: EVIL }],
  ["a gas refund to whoever runs it", 2, { ...BASE, gasPrice: "5" }]];
for (const [what, np, t] of L2) {
  const slug = what.replace(/[^a-z]+/gi, "-");
  r = sign(t, [...Array(np).fill("tap"), "tap", 3300], slug);
  check(!r.got && r.pages.length === np && r.pages[np - 1].bg === "red", `${what}: ${np} page(s), the last red; a tap and a 3.3 s hold don't sign (${say(r)})`);
  clear();
  r = sign(t, [...Array(np - 1).fill("tap"), 6400], null, 40000);
  check(atChip(r) && r.pages.length === np, `${what}: a 6.4 s hold: reached the chip (${say(r)})`);
}

// ---- all of it at once, with the longest numbers there are: every page shown, nothing lost
const ALL = { ...BASE, chainId: "115792089237316195423570985008687907853269984665640564039457584007913129639935", to: SAFE, value: "115792089237316195423570985008687907853269984665640564039457584007913129639935",
  operation: 1, data: "0x" + "ab".repeat(2000), gasPrice: "1", gasToken: TOKEN, refundReceiver: EVIL };
// Every red page is held (version 17, audit 12-10, A7): a tap or a short hold doesn't get past the first one.
if (SLH) {     // SLH-DSA Safe Signer holds once, on the last page (as PQ Safe Signer 19 does again)
  r = sign(ALL, ["tap", "tap", "tap", "tap", "tap"], "all");
  const n = r.pages.length;
  check(!r.got && n >= 2 && r.pages.every((p) => p.bg === "red"), `everything at once: ${n} pages, all red, taps never sign (${say(r)})`);
  clear();
  r = sign(ALL, [...Array(n - 1).fill("tap"), 6400], null, 40000);
  check(atChip(r), `everything at once: next through ${n - 1} page(s), a 6.4 s hold on the last: reached the chip (${say(r)})`);
} else {
  r = sign(ALL, ["tap", "tap", 3300]);
  check(!r.got && r.pages.length === 1 && r.pages[0].bg === "red", `everything at once: taps and a 3.3 s hold don't get past the first red page (${say(r)})`);
  clear();
  r = sign(ALL, Array(8).fill(6400), "all", 40000);
  const n = r.pages.length;
  check(atChip(r) && n >= 2 && r.pages.every((p) => p.bg === "red"), `everything at once: ${n} pages, all red, a 6.4 s hold on each: reached the chip (${say(r)})`);
}
r = sign(ALL, [SLH ? "tap" : 6400, "no"]);
check(r.got?.type === "refused", `everything at once: red on the second page says no (${say(r)})`);

// ---- a plain send with the longest amount: all of it on the page
r = sign({ ...BASE, value: "115792089237316195423570985008687907853269984665640564039457584007913129639935" }, ["no"], "long");
check(r.got?.type === "refused" && r.pages.length >= 1, `the longest amount: ${r.pages.length} page(s), red says no (${say(r)})`);

// ---- a press sent over USB is not a press
r = (() => { const rid = ++id; h.take(); h.chip.write(JSON.stringify({ id: rid, type: "pq_sign", tx: BASE }) + "\n"); h.chip.run(1500);
  for (const k of ["A", "press"]) h.chip.write(JSON.stringify({ id: ++id, type: "key", key: k }) + "\n" + JSON.stringify({ id: ++id, type: "press", k }) + "\n");
  h.chip.run(3000); return { signed: /pq_sig|@sig/.test(h.out), out: h.out }; })();
check(!r.signed && !BAD.test(r.out), "USB messages while the question is up sign nothing");
clear();

// "tries left: 3" is the planned first step (a kept block goes back, the bundle stays). Less means words were lost.
const low = all.split("\n").filter((x) => new RegExp(MOD + ": no memory, tries left: [012]").test(x));
check(!low.length, `the reader never gave up a bundle for want of memory${low.length ? ": " + low.join(" | ") : ""}`);
check(!BAD.test(all.replace(new RegExp(MOD + ": no memory, tries left: 3[^\\n]*", "g"), "")), "no other memory error anywhere");
const end = h.req({ type: "hello", id: ++id }, 8000);
console.log(`     free heap at the end: ${end?.ram} bytes`);
}

// ---- the stand-in chip's key, made on this computer: the chip derives sha256(label + "a test word"), so the
// seed is known here. wedgie-pq's signer (built for this computer) gives the public key, the 1,024 kept leaves
// (what "Make the key" saves as t.bin) and the signature the wedgie must give for the same hash.
async function standIn() {
  const { createHash } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  if (SLH) {     // two derives (the labels "... a" and "... b"): SK.seed, SK.prf | PK.seed, 16 spare
    const c = join(process.env.WEDGIE_PQ || join(root0, "..", "wedgie-pq"), "mp", "slh", "slh.c");
    if (!existsSync(c)) { console.log(`FAIL no ${c}: set WEDGIE_PQ to a wedgie-pq checkout`); process.exit(1); }
    const dir = mkdtempSync(join(tmpdir(), "pqchip-")), bin = join(dir, "slhhost");
    execFileSync("cc", ["-O2", "-DSLH_HOST", "-o", bin, c]);
    const d = (l) => createHash("sha256").update(Buffer.concat([Buffer.from("slh-dsa safe owner 0 " + l), Buffer.from("a test word")])).digest();
    const a = d("a"), b = d("b"), hx = (x) => x.toString("hex");
    const sign = (hash) => {
      const [root, sig] = execFileSync(bin, ["1", hx(a.subarray(0, 16)), hx(a.subarray(16, 32)), hx(b.subarray(0, 16)), "0000" + hash.replace(/^0x/, "")], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n");
      return { pk: hx(b.subarray(0, 16)) + root, sig };
    };
    return { seed: a, pk: sign("00".repeat(32)).pk, sign, nodes: null };
  }
  const c = join(process.env.WEDGIE_PQ || join(root0, "..", "wedgie-pq"), "mp", "lsp", "lsp.c");
  if (!existsSync(c)) { console.log(`FAIL no ${c}: set WEDGIE_PQ to a wedgie-pq checkout`); process.exit(1); }
  const dir = mkdtempSync(join(tmpdir(), "pqchip-")), bin = join(dir, "lsphost");
  execFileSync("cc", ["-O2", "-DLSP_HOST", "-o", bin, c]);
  const seed = createHash("sha256").update(Buffer.concat([Buffer.from("leansphincs safe owner 0"), Buffer.from("a test word")])).digest();
  const sign = (hash) => {
    const [P, root, sig] = execFileSync(bin, ["dev", seed.toString("hex"), hash.replace(/^0x/, "") + "00000000"], { env: { ...process.env, LSP_CACHE: join(dir, "nodes.bin") }, stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n");
    return { pk: P + root, sig };
  };
  const { pk } = sign("00".repeat(32));
  return { seed, pk, sign, nodes: readFileSync(join(dir, "nodes.bin")) };
}
/** In the REPL: the stand-in chip, the saves in a dict (no app is running), the key and its saved tree. */
const STAND = (pk) => SLH ? `import gc, hashlib, lcd, ui, slhdsasafe as pqsafe, save, binascii, time
import wedgie as W
class C:
    def derive(self, slot, n, data, method=None):
        return hashlib.sha256(data + b"a test " + b"word").digest()[:n]
pqsafe._chip = lambda: (C(), 0)
pqsafe.d = lcd.LCD()
SAVED = {}
save.store = lambda k, v: SAVED.__setitem__(k, v)
save.load = lambda k, d=None: SAVED.get(k, d)
import os
save.game = "slhdsasafe"            # the signature's file is a real one: the app writes it, reads it back, sends it
for p in ("/saves", "/saves/slhdsasafe"):
    try: os.mkdir(p)
    except OSError: pass
pqsafe.key = "${pk}"
print("PK", pqsafe.key, pqsafe.same_key())
pqsafe.confirm = lambda x: True
ui.progress = lambda *a, **k: None
` : `import gc, hashlib, lcd, ui, pqsafe, save, binascii, time
import wedgie as W
class C:
    def derive(self, slot, n, data, method=None):
        return hashlib.sha256(data + b"a test " + b"word").digest()[:n]
pqsafe._chip = lambda: (C(), 0)
pqsafe.d = lcd.LCD()
SAVED = {}
save.store = lambda k, v: SAVED.__setitem__(k, v)
save.load = lambda k, d=None: SAVED.get(k, d)
import os
save.game = "pqsafe"                # the kept nodes are real files: the app reads them itself, into its own block
for p in ("/saves", "/saves/pqsafe"):
    try: os.mkdir(p)
    except OSError: pass
f = open("/nodes.bin", "rb")
with open("/saves/pqsafe/t.bin", "wb") as o:
    for i in range(16): o.write(f.read(1152))
f.close()
pqsafe.key = "${pk}"
print("PK", pqsafe.key, pqsafe.same_key())
pqsafe.confirm = lambda x: True
ui.progress = lambda *a, **k: None
`;

// ---- a whole signature, then the RAM searched for the secret (audit 11-30, F5)
// No app running, the REPL: a chip that derives from a fixed word stands in for the Trust M (its answers are
// plain bytes, as the real driver's are), the question is answered yes. After it no part of the secret may be
// anywhere in RAM.
if (SLH && !args.includes("--no-sign") && !args.includes("--only-both")) {
  const { createHash } = await import("node:crypto");
  const K = await standIn(), slh = await import("../src/pq/slh.ts"), SIG = slh.sigSize("128f");
  const b = createHash("sha256").update("slh-dsa safe owner 0 b" + "a test word").digest();
  const secrets = { "SK.seed": K.seed.subarray(0, 16), "SK.prf": K.seed.subarray(16, 32) };
  const g = host({ fs: image(F, null, Object.fromEntries(cart.files.map((n) => [n, F.file(n)])), ["main.py"]) });
  g.until((b) => b.includes(">>> "), 30000, 20);
  const find = () => Object.entries(secrets).filter(([, v]) => [v, v.subarray(0, 8), v.subarray(8)].some((x) => Buffer.from(g.chip.mcu.sram.buffer, g.chip.mcu.sram.byteOffset, g.chip.mcu.sram.length).includes(x))).map(([k]) => k);
  const t0 = g.chip.ms;
  const size = `print("SIZE", os.stat("/saves/slhdsasafe/sig.bin")[6])\n`;
  const o = g.exec(STAND(K.pk) + `W.send = lambda m: print("MSG", m.get("type"), m.get("safeTxHash"), m.get("count"), m.get("error"))
import slhdsasafe_slh as S
gc.collect()
print("FREE", gc.mem_free())
t = time.ticks_ms()
pqsafe.on_sign(1, ${JSON.stringify(BASE)})
print("MS", time.ticks_diff(time.ticks_ms(), t))
${size}gc.collect()
print("FREE", gc.mem_free())
print("CASE2")
good = pqsafe.key
pqsafe.key = good[:32] + "00" * 16
pqsafe.on_sign(2, ${JSON.stringify(BASE)})
${size}print("CASE3")
pqsafe.key = "11" * 16 + good[32:]
pqsafe.on_sign(3, ${JSON.stringify(BASE)})
${size}pqsafe.key = good
print("CASE4")
layer, n = S.layer, [0]
def bad(st, part):                      # one bit of one part, after the signer made and checked it: only the
    r = layer(st, part)                 # check of the whole signature (read back from its file) can find it
    n[0] += 1
    if n[0] == 9:
        part[300] ^= 4
    return r
S.layer = bad
pqsafe.on_sign(4, ${JSON.stringify(BASE)})
S.layer = layer
print("LAYERS", n[0])
${size}print("CASE5")
def stop(st, part):
    raise ValueError("fault")
S.layer = stop
pqsafe.on_sign(5, ${JSON.stringify(BASE)})
S.layer = layer
${size}print("CASE6")
pqsafe.on_sign(6, ${JSON.stringify({ ...BASE, nonce: 1 })})
gc.collect()
print("FREE", gc.mem_free())
print("END")
`, 3600000);
  const secs = ((g.chip.ms - t0) / 1000).toFixed(1);
  const part = (a, b) => o.slice(o.indexOf(a), b ? o.indexOf(b) : undefined), sigOf = (t) => [...t.matchAll(/@sig "([0-9a-f]+)"/g)].map((x) => x[1]).join("");
  const m = o.match(/MSG pq_sig (0x[0-9a-f]{64}) None /), free = [...o.matchAll(/FREE (\d+)/g)].map((x) => x[1]);
  const first = o.slice(0, o.indexOf("CASE2")), sig = sigOf(first);
  if (!m || !o.includes("END")) console.log("     it said:", JSON.stringify(o.replace(/@sig "[0-9a-f]+"\r?\n/g, "").slice(-900)));
  check(/PK [0-9a-f]{64} True/.test(o), "the stand-in chip's key is the one made on this computer");
  check(!!m && sig.length === 2 * SIG, `a whole signature on the chip: ${sig.length / 2} bytes in ${((o.match(/MS (\d+)/) || [])[1] / 1000).toFixed(1)} s of its time (free heap ${free[0]} B before, ${free[1]} after; ${secs} s with the rest)`);
  check(!!m && sig === K.sign(m[1]).sig, "it is, byte for byte, the signature wedgie-pq's signer makes on this computer");
  check(!!m && slh.verify("128f", E.bytes("0x" + K.pk), slh.wrap(E.bytes(m[1])), E.bytes("0x" + sig)), "src/pq/slh.ts (the page's check) says it is good for that key and hash");
  check([...first.matchAll(/@sig "([0-9a-f]+)"/g)].every((x, i, a) => x[1].length === 512 || i === a.length - 1), "its lines carry 256 bytes each");
  const c2 = part("CASE2", "CASE3"), c3 = part("CASE3", "CASE4"), c4 = part("CASE4", "CASE5"), c5 = part("CASE5", "CASE6"), c6 = part("CASE6");
  check(/MSG error None None the chip's key is not the saved one/.test(c2) && !/@sig/.test(c2), `a saved key whose root isn't the seed's: the signer refuses it, an error and no byte of a signature (${(c2.match(/MSG [^\r\n]*/) || [""])[0].slice(0, 70)})`);
  check(/MSG error None None the chip's key is not the saved one/.test(c3) && !/@sig/.test(c3), "a saved key with another PK.seed: the same");
  check(/LAYERS 22/.test(c4) && /MSG error None None the wedgie found a fault/.test(c4) && !/@sig/.test(c4), `one bit of the finished signature changed before its last check: found a fault, and no byte of it leaves (${(c4.match(/MSG [^\r\n]*/) || [""])[0].slice(0, 60)})`);
  check(/MSG error None None the wedgie found a fault/.test(c5) && !/@sig/.test(c5), "a fault a step finds itself: the same, no byte leaves");
  const sizes = [...o.matchAll(/SIZE (\d+)/g)].map((x) => x[1]);
  check(sizes.length === 5 && sizes.every((x) => x === "0"), `after each of them the signature's file is empty (${sizes.join(" ")})`);
  const m6 = c6.match(/MSG pq_sig (0x[0-9a-f]{64}) None /), s6 = sigOf(c6);
  check(!!m6 && m6[1] !== m?.[1] && s6 === K.sign(m6[1]).sig, `and the next signing is whole and right again (free heap ${free[2]} B after)`);
  const left = find();
  check(!left.length, `after signing, the secret is nowhere in the chip's RAM${left.length ? ": FOUND " + left.join(", ") : " (SK.seed and SK.prf; whole and in halves)"}`);
  g.exec(`keep = hashlib.sha256(b"slh-dsa safe owner 0 a" + b"a test " + b"word").digest()\n`, 20000);
  check(find().length >= 2, "(the search finds the secret when it is there)");
}
if (!SLH && !args.includes("--no-sign") && !args.includes("--only-both")) {
  const { createHash } = await import("node:crypto");
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const K = await standIn(), lsp = await import("../src/pq/lsp.ts");
  const secrets = { "the seed's first half": K.seed.subarray(0, 16), "its second half": K.seed.subarray(16, 32) };
  const g = host({ fs: image(F, null, { ...Object.fromEntries(cart.files.map((n) => [n, F.file(n)])), "nodes.bin": K.nodes }, ["main.py"]) });
  g.until((b) => b.includes(">>> "), 30000, 20);
  const find = () => Object.entries(secrets).filter(([, v]) => [v, v.subarray(0, 8), v.subarray(8)].some((x) => Buffer.from(g.chip.mcu.sram.buffer, g.chip.mcu.sram.byteOffset, g.chip.mcu.sram.length).includes(x))).map(([k]) => k);
  const t0 = g.chip.ms;
  const o = g.exec(STAND(K.pk) + `W.send = lambda m: print("MSG", m.get("type"), m.get("safeTxHash"), m.get("count"), m.get("error"))
gc.collect()
print("FREE", gc.mem_free())
t = time.ticks_ms()
pqsafe.on_sign(1, ${JSON.stringify(BASE)})
print("MS", time.ticks_diff(time.ticks_ms(), t))
gc.collect()
print("FREE", gc.mem_free())
f = open("/saves/pqsafe/t.bin", "r+b"); f.seek(7 * 1152); f.write(bytes(1152)); f.close()
pqsafe.on_sign(2, ${JSON.stringify(BASE)})
print("COUNT", pqsafe.count, SAVED.get("signed"))
`, 3600000);
  const secs = ((g.chip.ms - t0) / 1000).toFixed(1);
  const m = o.match(/MSG pq_sig (0x[0-9a-f]{64}) 1 /), free = [...o.matchAll(/FREE (\d+)/g)].map((x) => x[1]);
  const first = o.slice(0, o.indexOf("MS "));
  const sig = [...first.matchAll(/@sig "([0-9a-f]+)"/g)].map((x) => x[1]).join("");
  if (!m) console.log("     it said:", JSON.stringify(o.replace(/@sig "[0-9a-f]+"\r?\n/g, "").slice(-600)));
  check(/PK [0-9a-f]{72} True/.test(o), "the stand-in chip's key is the one made on this computer");
  check(!!m && sig.length === 2 * lsp.SIG, `a whole signature on the chip: ${sig.length / 2} bytes in ${((o.match(/MS (\d+)/) || [])[1] / 1000).toFixed(1)} s of its time (free heap ${free[0]} B before, ${free[1]} after; ${secs} s with the start)`);
  check(!!m && sig === K.sign(m[1]).sig, "it is, byte for byte, the signature wedgie-pq's signer makes on this computer");
  check(!!m && lsp.verify(E.bytes("0x" + K.pk), E.cat(E.bytes(m[1]), new Uint8Array(4)), E.bytes("0x" + sig)), "src/pq/lsp.ts (the page's check) says it is good for that key and hash");
  const second = o.slice(o.indexOf("MS "));
  check(/MSG error None None (the key's saved tree|the wedgie found a fault)/.test(second) && !/@sig/.test(second), "a damaged saved tree: the signature doesn't check on the wedgie, so an error and no byte of it leaves");
  check(/COUNT 2 2/.test(o), `each signing is counted and the count saved, the broken one too (${(o.match(/COUNT [^\r\n]*/) || [""])[0]})`);
  const left = find();
  check(!left.length, `after signing, the secret is nowhere in the chip's RAM${left.length ? ": FOUND " + left.join(", ") : " (the seed's two halves; whole and in halves)"}`);
  // the search itself works: put the secret back and look
  g.exec(`keep = hashlib.sha256(b"leansphincs safe owner 0" + b"a test " + b"word").digest()\n`, 20000);
  check(find().length >= 2, "(the search finds the secret when it is there)");
}

// ---- both keys (12-05): a Safe whose owner is wedgie-pq's BothSigner. The chip's P-256 key signs the Safe tx
// hash as a WebAuthn message, the post-quantum key signs the hash tied to the chain and the owner contract.
// The REPL again: the stand-in chip derives, and a P-256 key held here stands in for the chip's (it signs the
// very digest the wedgie hands its chip). Checked: the owner address the wedgie works out is the page's
// (src/safe/pqaddr.ts), the digest is the WebAuthn message of the Safe tx hash, the post-quantum signature is good
// for BothSigner.slhHash and not for the bare hash, and without "both" nothing changes.
if (!args.includes("--no-sign") && !Buffer.from(F.file(MOD + ".mpy")).includes("pq_curve")) console.log("     (this PQ Safe Signer is from before version 8: one key, the both-keys part is skipped)");
else if (!args.includes("--no-sign")) {
  const { p256 } = await import("@noble/curves/p256");
  const { sha256 } = await import("@noble/hashes/sha256");
  const A = await import(SLH ? "../src/safe/pqaddrslh.ts" : "../src/safe/pqaddr.ts");
  const slh = await import("../src/pq/slh.ts");
  const lsp = SLH ? { SIG: slh.sigSize("128f"), verify: (pk, msg, sig) => slh.verify("128f", pk, slh.wrap(msg.subarray(0, 32)), sig) } : await import("../src/pq/lsp.ts"), K = await standIn();
  const key = 0xA11CEn, pub = p256.ProjectivePoint.BASE.multiply(key).toAffine();
  const curve = { x: "0x" + pub.x.toString(16).padStart(64, "0"), y: "0x" + pub.y.toString(16).padStart(64, "0") };
  const hash = E.safeTxHash(BASE.chainId, BASE.safe, BASE);
  const auth = E.cat(sha256(new TextEncoder().encode("wedgie.dev")), new Uint8Array([5, 0, 0, 0, 0]));
  const fields = '"origin":"https://wedgie.dev"';
  const cdj = `{"type":"webauthn.get","challenge":"${Buffer.from(E.bytes(hash)).toString("base64url")}",${fields}}`;
  const dg = sha256(E.cat(auth, sha256(new TextEncoder().encode(cdj))));
  const sg = p256.sign(dg, key);
  const g = host({ fs: image(F, null, { ...Object.fromEntries(cart.files.map((n) => [n, F.file(n)])), ...(K.nodes ? { "nodes.bin": K.nodes } : {}) }, ["main.py"]) });
  g.until((b) => b.includes(">>> "), 30000, 20);
  const o = g.exec(STAND(K.pk) + `out = []
W.send = lambda m: out.append(m)
T = ${JSON.stringify(BASE)}
T["both"] = True
pqsafe.on_sign(1, dict(T))
print("B1", out[-1].get("type"), out[-1].get("error"))
pqsafe.find_owner()
print("O1", pqsafe.owner)
fc, an = pqsafe.find_curve, pqsafe._answer
pqsafe.find_curve = lambda make=False: "none"
pqsafe._answer = lambda *a, **k: False
pqsafe.on_make(9)
print("MK", out[-1].get("type"), out[-1].get("curve_error"))
pqsafe.find_curve, pqsafe._answer = fc, an
pqsafe.curve = {"x": "${curve.x}", "y": "${curve.y}"}
pqsafe.owner = None
pqsafe.find_owner()
print("O2", pqsafe.owner)
def cs(dg):
    print("DG", binascii.hexlify(dg).decode())
    return ${sg.r}, ${sg.s}
pqsafe._curve_sign = cs
gc.collect()
print("FREE", gc.mem_free())
print("SIGA")
pqsafe.on_sign(2, dict(T))
m = out[-1]
print("B2", m.get("type"), m.get("safeTxHash"), m.get("slhHash"), m.get("error"))
print("CV", m.get("curve"))
gc.collect()
print("FREE", gc.mem_free())
`, 3600000);
  const T = (n) => (o.match(new RegExp(`${n} ([^\r\n]*)`)) || [])[1] || "";
  const pk = T("PK").split(" ")[0], both = pk ? A.bothAt(pk, curve) : "";
  if (!T("B2")) console.log("     it said:", JSON.stringify(o.replace(/@sig "[0-9a-f]+"\r?\n/g, "").slice(-900)));
  check(/^error this wedgie has no second key yet/.test(T("B1")), `both keys asked of a wedgie with one: an error, nothing signed (${T("B1")})`);
  check(!!pk && T("O1") === A.ownerAt(pk), `one key: the wedgie's owner address is the page's (${T("O1")})`);
  check(T("MK") === "pq_key refused", `'Add the chip key?' draws (it fits the screen), and a no makes no key (${T("MK")})`);
  check(!!pk && T("O2") === both, `both keys: the wedgie's owner address is the page's (${T("O2")})`);
  check(T("DG") === Buffer.from(dg).toString("hex"), `the chip is handed the WebAuthn message of the Safe tx hash (${T("DG").slice(0, 16)}...)`);
  const want = pk ? A.slhHash(BASE.chainId, both, hash) : "";
  check(T("B2").startsWith(`pq_sig ${hash} ${want} `), `it says the Safe tx hash, and the hash its post-quantum key signed: BothSigner's (${T("B2").slice(0, 40)}...)`);
  const sig = E.bytes("0x" + [...o.slice(o.indexOf("SIGA")).matchAll(/@sig "([0-9a-f]+)"/g)].map((x) => x[1]).join(""));
  const pkb = E.bytes("0x" + pk);
  check(sig.length === lsp.SIG && lsp.verify(pkb, E.cat(E.bytes(want), new Uint8Array(4)), sig), `the post-quantum signature (${sig.length} bytes) is good for that hash`);
  check(sig.length === lsp.SIG && !lsp.verify(pkb, E.cat(E.bytes(hash), new Uint8Array(4)), sig), "and no good for the Safe tx hash itself: the key's own contract would refuse it");
  const cv = T("CV");
  check(cv.includes(sg.r.toString(16).padStart(64, "0")) && cv.includes(sg.s.toString(16).padStart(64, "0")) && cv.includes(Buffer.from(auth).toString("hex")) && cv.includes("https://wedgie.dev"),
    `the P-256 half comes back whole: r, s, authenticatorData, clientDataFields`);
  const free = [...o.matchAll(/FREE (\d+)/g)].map((x) => x[1]);
  console.log(`     free heap ${free[0]} B before, ${free[1]} after`);
  // --both-out <file>: what the wedgie signed, packed as /pqsafe packs it (src/safe/pq.ts sign), for wedgie-pq's
  // fork test (contracts/test/wedgie.json): the real BothSigner must take these very bytes
  if (args.includes("--both-out") && sig.length === lsp.SIG) {
    const cvm = { r: "0x" + sg.r.toString(16).padStart(64, "0"), s: "0x" + sg.s.toString(16).padStart(64, "0"), authenticatorData: E.hex(auth), clientDataFields: fields };
    writeFileSync(args[args.indexOf("--both-out") + 1], JSON.stringify({ chainId: BASE.chainId, hash, x: curve.x, y: curve.y, seed: "0x" + pk.slice(0, 32), root: "0x" + pk.slice(32),
      owner: both, signature: E.hex(E.encode([E.dynBytes(E.webauthnSig(cvm)), E.dynBytes(sig)])) }, null, 1) + "\n");
  }
}

// ---- locking the secret in the chip (audit 11-30, F4): a stand-in chip that keeps the Trust M's rules
if (!args.includes("--no-sign") && !args.includes("--only-both")) {
  const g = host({ fs: image(F, null, Object.fromEntries(cart.files.map((n) => [n, F.file(n)])), ["main.py"]) });
  g.until((b) => b.includes(">>> "), 30000, 20);
  const o = g.exec(PY(`import gc, hashlib, lcd, ui, pqsafe, save
import wedgie as W
class C:
    """A data object as a Trust M keeps one: its lifecycle (C0) only goes up; a write or a metadata change needs
    the change rule (D0) to allow it; e1 fc 07 allows while the lifecycle is below 07."""
    def __init__(self):
        self.m, self.data, self.log = {0xC0: b"\\x01", 0xD0: b"\\xe1\\xfc\\x07"}, None, []
    def _open(self, tag=0xD0):
        r = self.m.get(tag, b"\\x00")
        return r == b"\\x00" or (r[:2] == b"\\xe1\\xfc" and self.m[0xC0][0] < r[2])
    def metadata(self, slot):
        return dict(self.m)
    def set_metadata(self, slot, tags):
        if not self._open():
            raise OSError("chip: refused")
        if 0xC0 in tags and tags[0xC0][0] < self.m[0xC0][0]:
            raise OSError("chip: a lifecycle only goes up")
        self.log.append(sorted(tags))
        self.m.update(tags)
    def random(self, n):
        return bytes(range(n))
    def write(self, slot, data, erase=False):
        if not self._open():
            raise OSError("chip: refused")
        self.data = bytes(data)
    def derive(self, slot, n, data, method=None):
        if not self._open(0xD3):
            raise OSError("chip: derive refused")
        return hashlib.sha256(data + (self.data or b"")).digest()[:n]
c = C()
pqsafe._chip = lambda: (c, 0)
pqsafe.d = lcd.LCD()
ui.progress = lambda *a, **k: None
asked = []
def ask(q, lines, yes, hold=0, look=0):
    asked.append((q, yes, hold))
    return ANSWER
pqsafe.ask = ask
out = []
W.send = lambda m: out.append(m)
SAVED = {}
save.store = lambda k, v: SAVED.__setitem__(k, v)       # no app is running here: its saves, in a dict
save.load = lambda k, d=None: SAVED.get(k, d)
${SLH ? `import binascii, os
pkey = pqsafe.public_key
real_make = pqsafe.make_key
pqsafe.make_key = lambda: pkey()        # the real one (a test signature) runs in the last cases` : `import pqsafe_lsp, binascii
def pkey():
    """The key the chip gives now: its P (what same_key compares), and no root. Making the whole key is 2 minutes."""
    p = pqsafe.parts(); P = bytearray(18); pqsafe_lsp.param(p, P)
    return binascii.hexlify(P).decode() + "00" * 18
pqsafe.make_key = lambda mid: pkey()`}
def run(f):
    del out[:]; del asked[:]
    try:
        f(1)
    except Exception as e:
        out.append({"type": "raised", "error": str(e)})
    return out[-1] if out else None
# 1. a key made as version 5 made it: the secret written, never locked
c.write(0, c.random(64), erase=True)
c.set_metadata(0, {0xE8: b"\\x21", 0xD1: b"\\xff", 0xD3: b"\\x00"})
pqsafe.key = pkey(); pqsafe.locked = False
k0 = pqsafe.key
print("T1", pqsafe.is_locked(), c.m[0xC0])
ANSWER = False
r = run(pqsafe.on_lock); print("T2", r.get("type"), asked, c.m[0xC0], pqsafe.locked)
del c.log[:]
ANSWER = True
r = run(pqsafe.on_lock); print("T3", r.get("type"), r.get("locked"), asked, c.log, c.m[0xC0], pqsafe.locked, save.load("locked", None), pkey() == k0)
try:
    c.write(0, b"x" * 64, erase=True); print("T4 written")
except OSError as e:
    print("T4", e)
try:
    c.set_metadata(0, {0xD1: b"\\x00"}); print("T5 readable")
except OSError as e:
    print("T5", e)
r = run(pqsafe.on_lock); print("T6", r.get("type"), r.get("locked"), asked)
# 2. the saved key is not the chip's: nothing is locked, nothing asked
c2 = C(); c2.write(0, b"y" * 64, erase=True); c2.set_metadata(0, {0xE8: b"\\x21", 0xD1: b"\\xff", 0xD3: b"\\x00"})
c = c2; pqsafe.locked = False
r = run(pqsafe.on_lock); print("T7", r.get("type"), asked, c.m[0xC0])
# 3. bytes in the slot that this app didn't set up as its secret: never locked
c3 = C(); c3.write(0, c3.random(64), erase=True)
c = c3; pqsafe.key = pkey()
r = run(pqsafe.on_lock); print("T8", r.get("type"), r.get("error"), c.m[0xC0])
# 4. a new key: made, then locked at once
c4 = C(); c = c4; pqsafe.key = None; pqsafe.locked = False
r = run(pqsafe.on_make); print("T9", r.get("type"), r.get("locked"), c.m[0xC0], c.m.get(0xD1), c.log, pqsafe.locked, r.get("pk") == pkey())
# 5. a chip whose slot may always be changed (no closing rule yet): the rule is set first, then the lifecycle
c5 = C(); c5.m[0xD0] = b"\\x00"; c5.write(0, c5.random(64), erase=True); c5.set_metadata(0, {0xE8: b"\\x21", 0xD1: b"\\xff", 0xD3: b"\\x00"})
c = c5; pqsafe.key = pkey(); pqsafe.locked = False; del c.log[:]
r = run(pqsafe.on_lock)
try:
    c.write(0, b"x" * 64, erase=True); w = "written"
except OSError as e:
    w = str(e)
print("T10", r.get("type"), c.log, c.m[0xC0], w)
# 6. a secret whose derive rule would close at the lock (it works today, never after): opened first, then locked
c6 = C(); c6.write(0, c6.random(64), erase=True); c6.set_metadata(0, {0xE8: b"\\x21", 0xD1: b"\\xff", 0xD3: b"\\xe1\\xfc\\x07"})
c = c6; pqsafe.key = pkey(); pqsafe.locked = False; del c.log[:]
k6 = pqsafe.key
r = run(pqsafe.on_lock); print("T11", r.get("type"), c.log, c.m[0xC0], pkey() == k6)
# 7. a slot something else fixed at 07 with a change rule that stays open: never called locked
c7 = C(); c7.m[0xD0] = b"\\x00"; c7.write(0, c7.random(64), erase=True); c7.set_metadata(0, {0xE8: b"\\x21", 0xD1: b"\\xff", 0xD3: b"\\x00"}); c7.m[0xC0] = b"\\x07"
c = c7; pqsafe.key = pkey(); pqsafe.locked = False
print("T12", pqsafe.is_locked())
r = run(pqsafe.on_lock); print("T13", r.get("type"), r.get("error"), pqsafe.locked)
# 8. a slot with an update rule from outside (D8): not locked
c8 = C(); c8.write(0, c8.random(64), erase=True); c8.set_metadata(0, {0xE8: b"\\x21", 0xD1: b"\\xff", 0xD3: b"\\x00", 0xD8: b"\\x21\\xe0\\xe8"})
c = c8; pqsafe.key = pkey(); pqsafe.locked = False
r = run(pqsafe.on_lock); print("T14", r.get("type"), r.get("error"), c.m[0xC0])
${SLH ? `# 9. a new key is saved only after its test signature checked
import slhdsasafe_slh as S
save.game = "slhdsasafe"
for p in ("/saves", "/saves/slhdsasafe"):
    try: os.mkdir(p)
    except OSError: pass
pqsafe.make_key = real_make
c9 = C(); c = c9; pqsafe.key = None; pqsafe.locked = False; SAVED.clear()
chk, n = S.check, [0]
def bad(st, part):
    n[0] += 1
    if n[0] == 40:
        raise ValueError("fault")
    return chk(st, part)
S.check = bad
r = run(pqsafe.on_make); print("T15", r.get("type"), r.get("error"), n[0], SAVED.get("pk"), pqsafe.key, SAVED.get("mine"), c.m[0xC0])
S.check = chk
# 10. started on the wedgie (no request): the same, its answer has no id. The secret is the one the first try locked
begin, t = S.begin_hash, []
def bh(*a):
    t.append(len(a) > 7 and a[7])
    return begin(*a)
S.begin_hash = bh
del out[:]; del asked[:]
pqsafe.on_make(None)
S.begin_hash = begin
r = out[-1]
print("T16", r.get("type"), r.get("id", "none"), r.get("scheme"), r.get("locked"), r.get("pk") == pkey(), SAVED.get("pk") == r.get("pk"), pqsafe.key == r.get("pk"), t, asked[0][0], len(r.get("pk") or ""))
print("T17", os.stat("/saves/slhdsasafe/sig.bin")[6])
` : ""}`), 3600000);
  const T = (n) => (o.match(new RegExp(`T${n} ([^\r\n]*)`)) || [])[1] || "";
  if (!T(14)) console.log("     it said:", JSON.stringify(o.slice(-900)));
  check(/^False b'\\x01'/.test(T(1)), `a version 5 key: the chip says not locked (${T(1)})`);
  check(/^refused \[\('Lock the key\?', 'hold 3 seconds', 3000\)\] b'\\x01' False/.test(T(2)), `Lock the key: it asks, with a 3 second hold; no leaves it as it was (${T(2)})`);
  check(/^pq_lock True .*\[\[192\]\] b'\\x07' True True True/.test(T(3)), `yes: the lifecycle goes to 07, the change rule was the closing one already, the same key after (${T(3)})`);
  check(/chip: refused/.test(T(4)) && /chip: refused/.test(T(5)), `locked: a new secret is refused, and so is making it readable (${T(4)}; ${T(5)})`);
  check(/^pq_lock True \[\]/.test(T(6)), `asked again: already locked, no question (${T(6)})`);
  // it asks first: the chip derives nothing before the hold (the app's audit, A12). Then an error, and not locked
  check(/^error \[\('Lock the key\?', 'hold 3 seconds', 3000\)\] b'\\x01'/.test(T(7)), `the saved key isn't the chip's: it asks, then an error, not locked (${T(7)})`);
  check(/^raised no secret of this app's in the chip b'\\x01'/.test(T(8)), `bytes this app didn't set up as its secret are never locked (${T(8)})`);
  check(/^pq_key True b'\\x07' b'\\xff' .* True True/.test(T(9)), `a new key: made, read never, locked at once, the same key after (${T(9)})`);
  check(/^pq_lock \[\[211\], \[192\]\] b'\\x07' True/.test(T(11)), `a secret whose deriving would close at the lock: opened first, then locked, the same key after (${T(11)})`);
  check(/^False/.test(T(12)) && /^raised the chip's slot is fixed in a state this app can't lock.* False/.test(T(13)), `a slot fixed at 07 that can still be rewritten is never called locked (${T(12)}; ${T(13)})`);
  check(/^raised the chip's slot takes updates from outside: not locked b'\\x01'/.test(T(14)), `a slot that takes updates from outside is not locked (${T(14)})`);
  check(/^pq_lock \[\[208\], \[192\]\] b'\\x07' chip: refused/.test(T(10)), `a slot with no closing rule: the rule first, then the lifecycle; a write is refused after (${T(10)})`);
  if (SLH) {
    check(/^error the chip gave two different keys, or the new key's test signature did not check.* 40 None None True b'\\x07'/.test(T(15)), `a new key whose test signature does not check: an error, no key saved (${T(15).slice(0, 110)})`);
    check(/^pq_key None slh-dsa-sha2-128f True True True True \[True\] Make a new key\? 64/.test(T(16)), `the key started on the wedgie: it asks, signs the test message (never a Safe's), saves the key, and answers with no id (${T(16)})`);
    console.log(`     the test signature's file after "Make the key": ${T(17)} bytes`);
  }
}

// ---- the key is started on the wedgie: a real green press at "No key yet", never a press sent over USB.
// No secure chip here, so the start ends at the chip step (its error is the proof it started).
if (SLH && !args.includes("--only-sign") && !args.includes("--only-both")) {
  const g = host({ fs: image(F, MOD) });
  for (const p of Object.values(KEYS)) g.chip.mcu.gpio[p].setInputValue(true);
  const up = g.until((b) => b.includes('"ready"'), 30000, 20);
  g.chip.run(1500);
  const hi = g.req({ type: "hello", id: ++id }, 8000);
  check(up && hi?.running === MOD && !hi?.pq, `a wedgie with no key runs ${hi?.app}`);
  g.take();
  for (const k of ["A", "press"]) g.chip.write(JSON.stringify({ id: ++id, type: "key", key: k }) + "\n" + JSON.stringify({ id: ++id, type: "press", k }) + "\n");
  g.chip.run(4000);
  const usb = g.out;
  check(!/on_make|pq_key|Traceback/.test(usb), "no key: presses sent over USB start nothing");
  g.take();
  const a = g.chip.mcu.gpio[KEYS.A]; a.setInputValue(false); g.chip.run(150); a.setInputValue(true);
  g.until((b) => /on_make|pq_key|refused/.test(b), 20000, 20);
  g.chip.run(500);
  check(/on_make/.test(g.out), `no key: a real press of green starts "Make the key" (${(g.out.match(/\n(\w*Error[^\r\n]*)/) || ["", "it reached the chip step"])[1].slice(0, 60)})`);
  const e = g.req({ type: "hello", id: ++id }, 8000);
  check(e?.running === MOD && !e?.pq, "and with no chip to make it from, the app is still up, still no key");
}

console.log(failed ? `${failed} FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
