// PQ Safe Signer (clawdbotatg/wedgie-pqsafe) on a virtual RP2040 WITH a secure chip (src/chip/trustm.ts, the
// software Trust M): the whole of what a person does, on a real heap. A new wedgie makes its key (both
// questions answered with green), then signs "add an owner" for a Safe that needs both keys, the bundle sent
// as wedgie.dev/pqsafe sends it. tools/pqchip.mjs has no secure chip and stubs the second key, so it never
// ran this path: version 8 to 10 ran out of memory here on a real wedgie (Austin, 12-05 and 12-06).
//   node tools/pqreal.mjs [--app <wedgie-pqsafe checkout>] [--log <file>]      (default: the shelf's copy)
//   node tools/pqreal.mjs --slh [--app <wedgie-slhdsasafe checkout>]: SLH-DSA Safe Signer, the same run. Its key
//     is started on the wedgie (green on "No key yet"), never by pq_make; pq_make then only adds the chip key.
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { firmware, image } from "./rp2040/image.mjs";
import { host } from "./rp2040/chip.mjs";
import { trustM, newTrustM } from "../src/chip/trustm.ts";
import * as E from "../src/safe/eth.ts";
import * as Clear from "../src/safe/clear.ts";
import * as A14 from "../src/safe/pqaddr.ts";
import * as ASLH from "../src/safe/pqaddrslh.ts";

const root0 = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const SLH = args.includes("--slh"), MOD = SLH ? "slhdsasafe" : "pqsafe", A = SLH ? ASLH : A14, PK = SLH ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{72}$/;
const appDir = args.includes("--app") ? args[args.indexOf("--app") + 1] : null;
const F = firmware();
if (appDir) {
  const a = JSON.parse(readFileSync(join(appDir, "wedgie.json"), "utf8")).apps[0];
  const i = F.carts.findIndex((c) => c.mod === MOD);
  if (i >= 0) F.carts.splice(i, 1);
  a.chipuse = true;
  F.app(a, Object.fromEntries(a.files.filter((n) => existsSync(join(appDir, n))).map((n) => [n, readFileSync(join(appDir, n))])));
}
const KEYS = { A: 15, B: 17, X: 19, Y: 21, up: 2, down: 18, left: 16, right: 20, press: 3 };
const BAD = /MemoryError|memory allocation failed|wedgie broke/;
let all = "", failed = 0, id = 100;
if (args.includes("--log")) process.on("exit", () => writeFileSync(args[args.indexOf("--log") + 1], all.replace(/@sig "[0-9a-f]+"\r?\n/g, "")));
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; if (args.includes("--log")) writeFileSync(args[args.indexOf("--log") + 1], all.replace(/@sig "[0-9a-f]+"\r?\n/g, "")); };    // the log so far at every check: a run that is stopped still leaves one
const shots = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
// the screen, read off the LCD's wire (as tools/pqchip.mjs does)
const frame = Buffer.alloc(240 * 240 * 2);
function screen(mcu) {
  const spi = mcu.spi[1], dc = mcu.gpio[8], lcd = { cmd: 0, args: [], xs: 0, xe: 239, ys: 0, ye: 239, cur: 0 };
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
/** A page's look: "red" (a red screen, or a black one with a red title: both take the long hold), "black" or "other". */
const bg = () => {
  const v = frame.readUInt16BE(2 * (100 * 240 + 1)), r = v >> 11, g = (v >> 5) & 63;
  if (r > 20 && g < 20) return "red";
  if (!(r < 6 && g < 12)) return "other";
  for (let y = 54; y < 70; y++) for (let x = 0; x < 240; x++) if (isRed(x, y)) return "red";
  return "black";
};
/** A question is up: the green bar and the red bar are at the bottom. */
const asked = () => { const px = (y) => frame.readUInt16BE(2 * (y * 240 + 3)), g = px(200), r = px(230); return ((g >> 5) & 63) > 40 && (g >> 11) < 10 && (r >> 11) > 20 && ((r >> 5) & 63) < 20; };
let h;
const tm = trustM(newTrustM(), () => h.chip.ms, () => {});
h = host({ fs: image(F, MOD), onData: (b) => { all += Buffer.from(b).toString("latin1"); } });
function wire() {     // the buttons up, and the Trust M on I2C0 (GP4/GP5), as src/chip/sim.ts wires it: each byte takes its time at 400 kHz
  const mcu = h.chip.mcu, i2c = mcu.i2c[0];
  screen(mcu);
  for (const p of Object.values(KEYS)) mcu.gpio[p].setInputValue(true);
  let dev = null, then = () => {};
  const alarm = mcu.clock.createAlarm(() => then());
  const later = (f) => { then = f; alarm.schedule(22500); };
  mcu.gpio[4].setInputValue(true); mcu.gpio[5].setInputValue(true);
  i2c.onStart = () => later(() => i2c.completeStart());
  i2c.onConnect = (addr, mode) => { dev = tm.addr === addr ? tm : null; const ack = !!dev && dev.connect(mode === 1); later(() => i2c.completeConnect(ack)); };
  i2c.onWriteByte = (b) => { const ack = !!dev && dev.write(b); later(() => i2c.completeWrite(ack)); };
  i2c.onReadByte = () => { const v = dev ? dev.read() : 0xff; later(() => i2c.completeRead(v)); };
  i2c.onStop = () => { dev?.stop(); dev = null; later(() => i2c.completeStop()); };
}
wire();
const tap = (ms = 150) => { const p = h.chip.mcu.gpio[KEYS.A]; p.setInputValue(false); h.chip.run(ms); p.setInputValue(true); h.chip.run(120); };
/** Send one request and press green every 2 s until it answers (each question takes one press). */
function ask(msg, ms, name) {
  const rid = ++id, re = new RegExp(`\\{[^\\n]*"id": ${rid}[,}][^\\n]*\\n`), from = all.length, end = h.chip.ms + ms;
  h.take();
  h.chip.write(JSON.stringify({ id: rid, ...msg }) + "\n");
  let got = null, first = null, red = false;
  const answered = () => { const m = h.out.match(re); if (m) got = JSON.parse(m[0]); return !!m; };
  if (name) {                                  // its first page: read (black) or the red one that takes the long hold
    h.until(() => answered() || asked(), 60000, 20);
    h.chip.run(1200);
    if (!answered()) { first = bg(); if (shots) png(join(shots, name.replace(/[^a-z]+/g, "-") + ".png")); }
  }
  for (let i = 0; !answered() && h.chip.ms < end; i++) { if (!h.until(answered, 2000, 20)) { if (asked() && bg() === "red") red = true; if (shots && name && i < 12) png(join(shots, name.replace(/[^a-z]+/g, "-") + "-" + i + ".png")); tap(i % 3 === 2 ? 6500 : 150); } }     // every third press is held: a red page takes 6 s
  return { got, first, red, out: all.slice(from) };
}
const said = (r) => `${r.got?.type || "no answer"}${r.got?.error ? " (" + r.got.error.slice(0, 70) + ")" : ""}${r.got?.curve_error ? " (" + r.got.curve_error.slice(0, 70) + ")" : ""}`;
const mem = (r) => BAD.test(r.out) || BAD.test(r.got?.error || "");

if (!h.until((b) => b.includes('"ready"'), 30000, 20)) { console.log("no ready line:", JSON.stringify(h.out.slice(-400))); process.exit(1); }
h.chip.run(1500);
let hi = h.req({ type: "hello", id: ++id }, 8000);
check(hi?.running === MOD && !hi?.pq, `a new wedgie runs ${hi?.app}, no key yet (${hi?.ram} B free)`);

let r;
if (SLH) {       // the key is started on the wedgie: green on "No key yet", green at "Make a new key?", green at "Add the chip key?"
  const from = all.length, end = h.chip.ms + 1200000;
  let m = null;
  const made = () => { m = all.slice(from).match(/\{[^\n]*"type": "pq_key"[^\n]*\n/); return !!m; };
  if (shots) png(join(shots, "no-key.png"));
  for (let i = 0; !made() && h.chip.ms < end; i++) { if (!h.until(made, 2000, 20)) { if (shots && i < 6) png(join(shots, "make-" + i + ".png")); tap(); } }
  r = { got: m ? JSON.parse(m[0]) : null, out: all.slice(from) };
  check(r.got?.id == null && !!r.got, `the key was started on the wedgie, with no request from the computer (${said(r)})`);
  const k = h.req({ type: "pq_key", id: ++id }, 8000);
  check(k?.pk === r.got?.pk && k?.scheme === "slh-dsa-sha2-128f" && k?.locked === true, `pq_key says the same key, locked, ${k?.scheme}`);
} else r = ask({ type: "pq_make" }, 1200000);     // 2 minutes of the wedgie's time: 1,024 one-time keys
const pk = r.got?.pk || "", cv = r.got?.curve;
check(r.got?.type === "pq_key" && PK.test(pk) && !!cv?.x && !mem(r), `"Make the key": both keys made, green at each question (${said(r)})`);
h.chip.run(8000);                              // home: it works its owner address out
hi = h.req({ type: "hello", id: ++id }, 20000);
const both = pk && cv ? A.bothAt(pk, cv) : "";
check(!!both && hi?.pq_owner === both, `its owner address is the page's (${hi?.pq_owner}, ${hi?.ram} B free)`);

// unplugged and plugged back in: a wedgie signs its first transaction of the day on a heap its start left,
// not the one "Make the key" left (Austin's wedgie, 12-06: no room for the chip's driver at the first signing)
{
  const was = h.chip.mcu;
  h.take();
  h.chip.write(JSON.stringify({ id: ++id, type: "reboot" }) + "\n");
  // unplugged, not restarted: boot.py's mark (watchdog scratch 0) is gone, so the WEDGIE drive starts again, as at
  // every plug-in. It takes 24 KB. With the mark left, this test had 24 KB more than any real wedgie and
  // missed that version 11 had no room left to read a transaction (Austin, 12-06: the red "can't read this").
  for (let i = 0; i < 20000 && h.chip.mcu === was; i++) { was.peripherals[0x40058].scratchData[0] = 0; h.chip.run(1); }
  wire();
  h.take();
  const up = h.until((b) => b.includes('"ready"'), 60000, 20);
  h.chip.run(1500);
  hi = h.req({ type: "hello", id: ++id }, 8000);
  // what wedgie.dev asks every wedgie it connects (src/serial/wedgies.ts): prove the secure chip works
  const c = h.req({ type: "chip", id: ++id, nonce: "5a".repeat(32) }, 30000);
  check(c?.type === "chip" && c.kind === "trustm", `wedgie.dev's chip check, as at every connect (${c?.kind || c?.error})`);
  hi = h.req({ type: "hello", id: ++id }, 8000);
  check(up && hi?.pq === pk && hi?.pq_owner === both, `plugged in again: its keys and its owner address are the saved ones (${hi?.ram} B free)`);
}

Clear.loadFrom(async (p) => { try { return JSON.parse(readFileSync(join(root0, "public", "clear", `${p}.json`), "utf8")); } catch { return null; } });
// as the page sends it: with capitals (EIP-55). In lower case this test read fine while a real one did not
const SAFE = "0x5Ecb54A8E01382e34eE51a0e041dffb013bfAe82", Z = "0x" + "0".repeat(40);
// the last word: the first page's look. Black is read in words; red is "can't read this" and takes a 6 s hold
const TXS = [
  ["add an owner", { to: SAFE, value: "0", data: E.addOwnerData("0x34aA3F359A9D614239015126635CE7732c18fDF3", 1) }, "black", true],
  // --slh only: the wedgie's own owner contract as the new owner is no warning; anyone else's is a red page (audit 12-10, A1)
  ...(SLH ? [["add THIS wedgie as an owner", { to: SAFE, value: "0", data: E.addOwnerData(both, 1) }, "black", false]] : []),
  ["a plain send", { to: "0x1111111111111111111111111111111111111111", value: "2000000000000000", data: "0x" }, "black"],
  ["a USDC send", { to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", value: "0", data: E.call("transfer(address,uint256)", [E.aword("0x1111111111111111111111111111111111111111"), E.word(25_000000n)]) }, "black"],
  ["a call nothing reads", { to: "0x1111111111111111111111111111111111111111", value: "0", data: "0xdeadbeef" + "00".repeat(64) }, "red"],
  ["add an owner, again", { to: SAFE, value: "0", data: E.addOwnerData("0x34aA3F359A9D614239015126635CE7732c18fDF3", 2) }, "black"],
  ["a USDC send, again", { to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", value: "0", data: E.call("transfer(address,uint256)", [E.aword("0x1111111111111111111111111111111111111111"), E.word(1_000000n)]) }, "black"],
];
const lsp = await import("../src/pq/lsp.ts"), slh = await import("../src/pq/slh.ts");
const SIG = SLH ? slh.sigSize("128f") : lsp.SIG;
const good1 = (msg, sig) => SLH ? slh.verify("128f", E.bytes("0x" + pk), slh.wrap(E.bytes(msg)), sig) : lsp.verify(E.bytes("0x" + pk), E.cat(E.bytes(msg), new Uint8Array(4)), sig);
let n = 0;
for (const [what, part, look, warns] of args.includes("--one") ? TXS.slice(0, 1) : args.includes("--three") ? TXS.slice(0, 3) : TXS) {
  const t = { chainId: 1, safe: SAFE, operation: 0, safeTxGas: "0", baseGas: "0", gasPrice: "0", gasToken: Z, refundReceiver: Z, nonce: n++, ...part, both: true };
  // as src/safe/pq.ts sign does it: the newest clear-review round first, then the bundle made with it
  const l = JSON.parse(readFileSync(join(root0, "public/clear/review/latest.json"), "utf8"));
  if (l.round > (+hi.pq_review || 0)) {
    const a = h.req({ id: ++id, type: "pq_review", ...JSON.parse(readFileSync(join(root0, `public/clear/review/${l.round}/round.json`), "utf8")) }, 60000);
    if (a?.type === "pq_review") hi.pq_review = a.round; else console.log("     review:", JSON.stringify(a));
  }
  const cb = await Clear.bundle(hi.pq_clear, 1, { to: t.to, data: t.data, operation: 0, safe: SAFE }, +hi.pq_review || 0).catch(() => null);
  for (let o = 0; cb && o < cb.length; o += hi.pq_chunk) {
    const a = h.req({ id: ++id, type: "pq_clear", at: o / 2, hex: cb.slice(o, o + hi.pq_chunk), ...(o ? {} : { n: cb.length / 2 }) }, 20000);
    if (a?.type !== "pq_clear") console.log("     clear piece:", JSON.stringify(a));
  }
  r = ask({ type: "pq_sign", tx: t }, 900000, what);
  check(r.first === look, `${what}: its first page is ${look === "black" ? "read in words (black)" : "the red one"} (${r.first})`);
  const sig = E.bytes("0x" + [...r.out.matchAll(/@sig "([0-9a-f]+)"/g)].map((x) => x[1]).join(""));
  const hash = E.safeTxHash(1, SAFE, t), want = both ? A.slhHash(1, both, hash) : "0x";
  const good = r.got?.type === "pq_sig" && sig.length === SIG && String(r.got?.slhHash).toLowerCase() === want.toLowerCase() && good1(want, sig);
  check(good && !!r.got?.curve?.r && !mem(r), `${what}, both keys${cb ? `, a ${cb.length / 2} B bundle` : ""}: signed, and the post-quantum half checks (${said(r)})`);
  if (SLH && warns !== undefined) check(r.red === warns, warns ? `${what}: a red page says the new owner is not this wedgie` : `${what}: no red page`);
  if (!good) console.log("     it said:", JSON.stringify(r.out.replace(/@sig "[0-9a-f]+"\r?\n/g, "").slice(-1200)));
  h.chip.run(3000);
  const e = h.req({ type: "hello", id: ++id }, 20000);
  console.log(`     ${e?.ram} B free after`);
  if (!SLH) check(e?.pq_count === n, `it counted that signature: ${e?.pq_count} of 340,000`);
}
check(!BAD.test(all), "no memory error anywhere in what the wedgie said");
console.log(failed ? `${failed} FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
