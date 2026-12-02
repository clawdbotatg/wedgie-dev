// The post-quantum side of /safe (wedgie.dev/pqsafe): the same page, but the wedgie runs PQ Safe Signer
// (clawdbotatg/wedgie-pqsafe) and its key is an SLH-DSA-SHA2-128f key. That key owns a Safe through an owner
// contract (clawdbotatg/wedgie-pq contracts/src/SlhSigner.sol) that checks the 17 KB signature on chain.
// A test: the contracts are not audited. The plan: /pq.
import * as W from "../serial/wedgies";
import * as E from "./eth";
import { firmwareManifest, installCore, takeOver, useApp } from "../serial/install";
import * as Clear from "./clear";
import { keyArgs } from "./pqaddr";

/** This page is /pqsafe (set once: /safe and /pqsafe are separate page loads). */
export const PQ = typeof location !== "undefined" && /^\/pqsafe(\/|$)/.test(location.pathname);
export { FACTORY, OLD_FACTORY, ownerAt, safeAt } from "./pqaddr";
export const PQ_IDS = [1, 8453];
export const APP = "pqsafe";
const SIG = 17088;          // SLH-DSA-SHA2-128f
/** The most call data PQ Safe Signer takes (bytes), and the most a pq_sign line carries itself: more goes ahead in pieces. */
const MAX_DATA = 8000, LINE_DATA = 1400;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** make(): the owner contract (if it isn't there yet) and a Safe it alone owns, in one transaction. */
export const makeData = (pk: string, n: bigint) => E.call("make(bytes16,bytes16,bool,uint256)", [...keyArgs(pk), E.word(n)]);

/** Is each wedgie's key locked in its chip for good? What its app said last (true, false; undefined: an app
 *  from before version 6, which can't lock). */
export const locked = new WeakMap<W.Wedgie, boolean | undefined>();
const sawLock = (w: W.Wedgie, m: any) => locked.set(w, typeof m?.locked === "boolean" ? m.locked : undefined);
/** Its public key (64 hex: PK.seed, PK.root), or "" when it has made none yet. */
export async function readKey(w: W.Wedgie): Promise<string> {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_key" }, 6000));
  sawLock(w, m);
  return /^[0-9a-f]{64}$/.test(m?.pk || "") ? m.pk : "";
}
/** A key from before version 6: the wedgie asks "Lock the key?" (hold green 3 seconds) and locks its secret in
 *  the chip for good. Nothing can change or erase it after. */
export async function lockKey(w: W.Wedgie) {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_lock" }, 200000));
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_lock" || m.locked !== true) throw new Error(m.error || "The wedgie didn't lock the key.");
  locked.set(w, true);
}
/** The wedgie asks "Make a new key?" and makes it on green. */
export async function makeKey(w: W.Wedgie): Promise<string> {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_make" }, 200000));
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_key" || !/^[0-9a-f]{64}$/.test(m.pk || "")) throw new Error(m.error || "The wedgie gave no key.");
  sawLock(w, m);
  return m.pk;
}

/** This wedgie as the page knows it now: a restart brings it back as a new entry (same board ID). */
const live = (w: W.Wedgie) => W.wedgies().find((x) => !!x.uid && x.uid === w.uid) || w;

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
      for (let i = 0; i < 90 && live(w).version !== m.version; i++) { say("Firmware updated. The wedgie is restarting.", 48); if (i % 10 === 5) W.reidentify(live(w)); await sleep(1000); }
      if (live(w).version !== m.version) throw new Error("The wedgie didn't come back. Unplug it, plug it back in, try again.");
      w = live(w);
    }
  }
  // the local test rig's shelf isn't signed: there, and only there, it goes on through full control
  if (rig) await W.withRepl(w, async (r) => { await takeOver(r, () => {}, "Install PQ Safe Signer"); try { await useApp(r, cart, () => {}, { launcher: false, manifest: m }); } finally { await r.leave({ reset: true }); } });
  else await W.withRepl(w, (r) => useApp(r, cart, (p) => say("Installing PQ Safe Signer. Press green on the wedgie if it asks.", 50 + 40 * p), { manifest: m }));
  // (12-01, a fresh install: it was running, but this looked at the entry from before the restart for 90 s)
  for (let i = 0; i < 90 && live(w).running !== APP; i++) { say("Installed. The wedgie is starting it.", 92); if (i % 10 === 5) W.reidentify(live(w)); await sleep(1000); }
  if (live(w).running !== APP) throw new Error("Installed. Unplug the wedgie and plug it back in.");
  say("PQ Safe Signer is on.");
}

/**
 * The wedgie shows the transaction (it works out the Safe transaction hash itself), signs on green. What the
 * transaction does it reads as Safe Signer does: from the ERC-7730 descriptors sent ahead (the same bundle /safe
 * sends, from /clear/<the tag its app trusts>), each proven against roots built into the app. The
 * signature is checked in this browser before it's used. Returns it as a Safe contract signature (the
 * owner contract, where its bytes start, type 0, then the bytes), the way Safe's API keeps one.
 */
export async function sign(w: W.Wedgie, chain: number, safe: string, t: E.SafeTx, pk: string, owner: string, say: (s: string, pct?: number) => void) {
  const data = t.data || "0x";
  if ((data.length - 2) / 2 > MAX_DATA) throw new Error(`This transaction is too big for a wedgie (${(data.length - 2) / 2} bytes; it takes up to ${MAX_DATA}).`);
  const hash = E.safeTxHash(chain, safe, t);
  const tx = { chainId: chain, safe, to: t.to, value: String(t.value), data, operation: +t.operation, safeTxGas: String(t.safeTxGas), baseGas: String(t.baseGas),
    gasPrice: String(t.gasPrice), gasToken: t.gasToken, refundReceiver: t.refundReceiver, nonce: +t.nonce };
  let sigHex = "";
  const m = await W.withRepl(w, async (r) => {
    r.onLine = (tag, v) => { if (tag === "sig") { sigHex += v; say("Signing. About 20 seconds.", Math.min(99, (sigHex.length / 2 / SIG) * 100)); } };
    const hi = await r.request({ type: "hello" }, 6000).catch(() => null);
    const step = Math.min(+hi?.pq_chunk || 0, 2000);     // hex chars per piece; 0: an app from before version 4
    const pieces = async (type: string, hex: string, first: object) => {
      for (let at = 0; at < hex.length; at += step) {
        const a = await r.request({ type, at: at / 2, ...(at ? {} : first), hex: hex.slice(at, at + step) }, 20000);
        if (a?.type !== type) throw new Error(`Your wedgie didn't take the transaction: ${a?.error || a?.type || "no answer"}`);
      }
    };
    if (step && typeof hi.pq_clear === "string") {
      // a newer clear-review round than it saved: robot-checked descriptors then don't read "not audited"
      try {
        const l = await fetch("/clear/review/latest.json", { cache: "no-cache" }).then((x) => x.json());
        if (l?.round > (+hi.pq_review || 0)) {
          const a = await r.request({ type: "pq_review", ...(await fetch(`/clear/review/${l.round}/round.json`).then((x) => x.json())) }, 30000);
          if (a?.type === "pq_review" && typeof a.round === "number") hi.pq_review = a.round;
        }
      } catch { /* the round it has, or none */ }
      const cb = await Clear.bundle(hi.pq_clear, chain, { to: t.to, data, operation: +t.operation, safe }, +hi.pq_review || 0).catch(() => null);
      // a bundle it won't take is no reason not to sign: it then shows its own red "can't read this" page
      if (cb) try { await pieces("pq_clear", cb, { n: cb.length / 2 }); } catch { /* without it */ }
    }
    let send = tx;
    if ((data.length - 2) / 2 > LINE_DATA) {
      if (!step) { if ((data.length - 2) / 2 > 2000) throw new Error("This transaction is too big for your wedgie's PQ Safe Signer. Update it, then try again."); }
      else { await pieces("pq_data", data.slice(2), {}); send = { ...tx, data: "@" }; }
    }
    try { return await r.request({ type: "pq_sign", tx: send }, 300000); } finally { r.onLine = null; }
  });
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_sig") throw new Error(m.error || "The wedgie didn't sign.");
  if (String(m.safeTxHash).toLowerCase() !== hash.toLowerCase()) throw new Error("The wedgie signed a different hash: not sent.");
  const sig = E.bytes("0x" + sigHex), slh = await import("../pq/slh");
  if (sig.length !== SIG || !slh.verify("128f", E.bytes("0x" + pk), slh.wrap(E.bytes(hash)), sig)) throw new Error("The signature didn't check in this browser: not sent.");
  return E.hex(E.cat(E.aword(owner), E.word(65), new Uint8Array([0]), E.word(sig.length), sig));
}
