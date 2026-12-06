// PQ Safe Signer (clawdbotatg/wedgie-pqsafe) on a virtual RP2040 WITH a secure chip (src/chip/trustm.ts, the
// software Trust M): the whole of what a person does, on a real heap. A new wedgie makes its key (both
// questions answered with green), then signs "add an owner" for a Safe that needs both keys, the bundle sent
// as wedgie.dev/pqsafe sends it. tools/pqchip.mjs has no secure chip and stubs the second key, so it never
// ran this path: version 8 to 10 ran out of memory here on a real wedgie (Austin, 12-05 and 12-06).
//   node tools/pqreal.mjs [--app <wedgie-pqsafe checkout>] [--log <file>]      (default: the shelf's copy)
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { firmware, image } from "./rp2040/image.mjs";
import { host } from "./rp2040/chip.mjs";
import { trustM, newTrustM } from "../src/chip/trustm.ts";
import * as E from "../src/safe/eth.ts";
import * as Clear from "../src/safe/clear.ts";
import * as A from "../src/safe/pqaddr.ts";

const root0 = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const appDir = args.includes("--app") ? args[args.indexOf("--app") + 1] : null;
const F = firmware();
if (appDir) {
  const a = JSON.parse(readFileSync(join(appDir, "wedgie.json"), "utf8")).apps[0];
  const i = F.carts.findIndex((c) => c.mod === "pqsafe");
  if (i >= 0) F.carts.splice(i, 1);
  a.chipuse = true;
  F.app(a, Object.fromEntries(a.files.filter((n) => existsSync(join(appDir, n))).map((n) => [n, readFileSync(join(appDir, n))])));
}
const KEYS = { A: 15, B: 17, X: 19, Y: 21, up: 2, down: 18, left: 16, right: 20, press: 3 };
const BAD = /MemoryError|memory allocation failed|wedgie broke/;
let all = "", failed = 0, id = 100;
if (args.includes("--log")) process.on("exit", () => writeFileSync(args[args.indexOf("--log") + 1], all.replace(/@sig "[0-9a-f]+"\r?\n/g, "")));
const check = (ok, what) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };
let h;
const tm = trustM(newTrustM(), () => h.chip.ms, () => {});
h = host({ fs: image(F, "pqsafe"), onData: (b) => { all += Buffer.from(b).toString("latin1"); } });
function wire() {     // the buttons up, and the Trust M on I2C0 (GP4/GP5), as src/chip/sim.ts wires it: each byte takes its time at 400 kHz
  const mcu = h.chip.mcu, i2c = mcu.i2c[0];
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
function ask(msg, ms) {
  const rid = ++id, re = new RegExp(`\\{[^\\n]*"id": ${rid}[,}][^\\n]*\\n`), from = all.length, end = h.chip.ms + ms;
  h.take();
  h.chip.write(JSON.stringify({ id: rid, ...msg }) + "\n");
  let got = null;
  const answered = () => { const m = h.out.match(re); if (m) got = JSON.parse(m[0]); return !!m; };
  for (let i = 0; !answered() && h.chip.ms < end; i++) { if (!h.until(answered, 2000, 20)) tap(i % 3 === 2 ? 6500 : 150); }     // every third press is held: a red page takes 6 s
  return { got, out: all.slice(from) };
}
const said = (r) => `${r.got?.type || "no answer"}${r.got?.error ? " (" + r.got.error.slice(0, 70) + ")" : ""}${r.got?.curve_error ? " (" + r.got.curve_error.slice(0, 70) + ")" : ""}`;
const mem = (r) => BAD.test(r.out) || BAD.test(r.got?.error || "");

if (!h.until((b) => b.includes('"ready"'), 30000, 20)) { console.log("no ready line:", JSON.stringify(h.out.slice(-400))); process.exit(1); }
h.chip.run(1500);
let hi = h.req({ type: "hello", id: ++id }, 8000);
check(hi?.running === "pqsafe" && !hi?.pq, `a new wedgie runs ${hi?.app}, no key yet (${hi?.ram} B free)`);

let r = ask({ type: "pq_make" }, 240000);
const pk = r.got?.pk || "", cv = r.got?.curve;
check(r.got?.type === "pq_key" && /^[0-9a-f]{64}$/.test(pk) && !!cv?.x && !mem(r), `"Make the key": both keys made, green at each question (${said(r)})`);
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
  for (let i = 0; i < 20000 && h.chip.mcu === was; i++) h.chip.run(1);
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
const SAFE = "0x5ecb54a8e01382e34ee51a0e041dffb013bfae82", Z = "0x" + "0".repeat(40);
const TXS = [
  ["add an owner", { to: SAFE, value: "0", data: E.addOwnerData("0x34aA3F359A9D614239015126635CE7732c18fDF3", 1) }],
  ["a plain send", { to: "0x1111111111111111111111111111111111111111", value: "2000000000000000", data: "0x" }],
  ["a USDC send", { to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", value: "0", data: E.call("transfer(address,uint256)", [E.aword("0x1111111111111111111111111111111111111111"), E.word(25_000000n)]) }],
  ["a call nothing reads", { to: "0x1111111111111111111111111111111111111111", value: "0", data: "0xdeadbeef" + "00".repeat(64) }],
  ["add an owner, again", { to: SAFE, value: "0", data: E.addOwnerData("0x34aA3F359A9D614239015126635CE7732c18fDF3", 2) }],
  ["a USDC send, again", { to: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48", value: "0", data: E.call("transfer(address,uint256)", [E.aword("0x1111111111111111111111111111111111111111"), E.word(1_000000n)]) }],
];
const slh = await import("../src/pq/slh.ts");
let n = 0;
for (const [what, part] of TXS) {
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
  r = ask({ type: "pq_sign", tx: t }, 900000);
  const sig = E.bytes("0x" + [...r.out.matchAll(/@sig "([0-9a-f]+)"/g)].map((x) => x[1]).join(""));
  const hash = E.safeTxHash(1, SAFE, t), want = both ? A.slhHash(1, both, hash) : "0x";
  const good = r.got?.type === "pq_sig" && sig.length === 17088 && slh.verify("128f", E.bytes("0x" + pk), slh.wrap(E.bytes(want)), sig);
  check(good && !!r.got?.curve?.r && !mem(r), `${what}, both keys${cb ? `, a ${cb.length / 2} B bundle` : ""}: signed, and the SLH-DSA half checks (${said(r)})`);
  if (!good) console.log("     it said:", JSON.stringify(r.out.replace(/@sig "[0-9a-f]+"\r?\n/g, "").slice(-1200)));
  h.chip.run(3000);
  const e = h.req({ type: "hello", id: ++id }, 20000);
  console.log(`     ${e?.ram} B free after`);
}
check(!BAD.test(all), "no memory error anywhere in what the wedgie said");
console.log(failed ? `${failed} FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
