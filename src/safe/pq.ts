// The post-quantum side of /safe (wedgie.dev/pqsafe): the same page, but the wedgie runs PQ Safe Signer
// (clawdbotatg/wedgie-pqsafe) and its key is an SLH-DSA-SHA2-128f key. That key owns a Safe through an owner
// contract (clawdbotatg/wedgie-pq contracts/src/SlhSigner.sol) that checks the 17 KB signature on chain.
// A test: the contracts are not audited. The plan: /pq.
import * as W from "../serial/wedgies";
import * as E from "./eth";
import { firmwareManifest, installCore, takeOver, useApp } from "../serial/install";

/** This page is /pqsafe (set once: /safe and /pqsafe are separate page loads). */
export const PQ = typeof location !== "undefined" && /^\/pqsafe(\/|$)/.test(location.pathname);
/** SlhSafeFactory, the same address on both chains. Only these chains have it. */
export const FACTORY = "0xc7bdA0EF354ff3F547c0DFa15Cd56cfdD6746f62";
export const PQ_IDS = [1, 8453];
export const APP = "pqsafe";
const SIG = 17088;          // SLH-DSA-SHA2-128f
/** The most call data PQ Safe Signer reads (hex chars): a pq_sign is one USB line. */
const MAX_DATA = 4000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b16 = (h: string) => E.cat(E.bytes("0x" + h), new Uint8Array(16));
const keyArgs = (pk: string) => [b16(pk.slice(0, 32)), b16(pk.slice(32)), E.word(1)];
const addr = (ret: string) => E.checksum("0x" + ret.slice(-40));
type View = (chain: number, to: string, data: string) => Promise<string>;

/** The owner contract's address for this key (the same on every chain the factory is on). */
export const ownerOf = async (view: View, pk: string) => addr(await view(1, FACTORY, E.call("ownerOf(bytes16,bytes16,bool)", keyArgs(pk))));
/** Where the factory puts this key's Safe number n. */
export const safeOf = async (view: View, chain: number, pk: string, n: bigint) =>
  addr(await view(chain, FACTORY, E.call("safeOf(bytes16,bytes16,bool,uint256)", [...keyArgs(pk), E.word(n)])));
/** make(): the owner contract (if it isn't there yet) and a Safe it alone owns, in one transaction. */
export const makeData = (pk: string, n: bigint) => E.call("make(bytes16,bytes16,bool,uint256)", [...keyArgs(pk), E.word(n)]);

/** Its public key (64 hex: PK.seed, PK.root), or "" when it has made none yet. */
export async function readKey(w: W.Wedgie): Promise<string> {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_key" }, 6000));
  return /^[0-9a-f]{64}$/.test(m?.pk || "") ? m.pk : "";
}
/** The wedgie asks "Make a new key?" and makes it on green. */
export async function makeKey(w: W.Wedgie): Promise<string> {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_make" }, 200000));
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_key" || !/^[0-9a-f]{64}$/.test(m.pk || "")) throw new Error(m.error || "The wedgie gave no key.");
  return m.pk;
}

/** PQ Safe Signer onto this wedgie: old firmware first (its own green press), then the app. A checked install. */
export async function install(w: W.Wedgie, say: (s: string, pct?: number) => void, rig = false) {
  say("Getting PQ Safe Signer.", 2);
  const m = await firmwareManifest(), cart = m.carts.find((c) => c.mod === APP);
  if (!cart) throw new Error("PQ Safe Signer isn't on wedgie.dev's shelf.");
  if (!rig && w.version !== m.version) {
    const res = await W.withRepl(w, async (r) => {
      const res = await installCore(r, (p) => say(`Updating the firmware to ${m.version} first. Press green on the wedgie if it asks.`, 5 + 40 * p));
      if (!res.restarted && !res.untouched) await r.leave();
      return res;
    });
    if (!res.untouched) {
      for (let i = 0; i < 90 && w.version !== m.version; i++) { say("Firmware updated. The wedgie is restarting.", 48); if (i % 10 === 5) W.reidentify(w); await sleep(1000); }
      if (w.version !== m.version) throw new Error("The wedgie didn't come back. Unplug it, plug it back in, try again.");
    }
  }
  // the local test rig's shelf isn't signed: there, and only there, it goes on through full control
  if (rig) await W.withRepl(w, async (r) => { await takeOver(r, () => {}, "Install PQ Safe Signer"); try { await useApp(r, cart, () => {}, { launcher: false, manifest: m }); } finally { await r.leave({ reset: true }); } });
  else await W.withRepl(w, (r) => useApp(r, cart, (p) => say("Installing PQ Safe Signer. Press green on the wedgie if it asks.", 50 + 40 * p), { manifest: m }));
  for (let i = 0; i < 90 && w.running !== APP; i++) { say("Installed. The wedgie is starting it.", 92); if (i % 10 === 5) W.reidentify(w); await sleep(1000); }
  if (w.running !== APP) throw new Error("Installed. Unplug the wedgie and plug it back in.");
  say("PQ Safe Signer is on.");
}

/**
 * The wedgie shows the transaction (it works out the Safe transaction hash itself), signs on green. The
 * signature is checked in this browser before it's used. Returns it as a Safe contract signature (the
 * owner contract, where its bytes start, type 0, then the bytes), the way Safe's API keeps one.
 */
export async function sign(w: W.Wedgie, chain: number, safe: string, t: E.SafeTx, pk: string, owner: string, say: (s: string, pct?: number) => void) {
  const data = t.data || "0x";
  if (data.length - 2 > MAX_DATA) throw new Error("This transaction is too big for PQ Safe Signer yet.");
  const hash = E.safeTxHash(chain, safe, t);
  const tx = { chainId: chain, safe, to: t.to, value: String(t.value), data, operation: +t.operation, safeTxGas: String(t.safeTxGas), baseGas: String(t.baseGas),
    gasPrice: String(t.gasPrice), gasToken: t.gasToken, refundReceiver: t.refundReceiver, nonce: +t.nonce };
  let sigHex = "";
  const m = await W.withRepl(w, async (r) => {
    r.onLine = (tag, v) => { if (tag === "sig") { sigHex += v; say("Signing. About 10 seconds.", Math.min(99, (sigHex.length / 2 / SIG) * 100)); } };
    try { return await r.request({ type: "pq_sign", tx }, 300000); } finally { r.onLine = null; }
  });
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_sig") throw new Error(m.error || "The wedgie didn't sign.");
  if (String(m.safeTxHash).toLowerCase() !== hash.toLowerCase()) throw new Error("The wedgie signed a different hash: not sent.");
  const sig = E.bytes("0x" + sigHex), slh = await import("../pq/slh");
  if (sig.length !== SIG || !slh.verify("128f", E.bytes("0x" + pk), slh.wrap(E.bytes(hash)), sig)) throw new Error("The signature didn't check in this browser: not sent.");
  return E.hex(E.cat(E.aword(owner), E.word(65), new Uint8Array([0]), E.word(sig.length), sig));
}
