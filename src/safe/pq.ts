// The post-quantum side of /safe (wedgie.dev/pqsafe): the same page, but the wedgie runs PQ Safe Signer
// (clawdbotatg/wedgie-pqsafe) and its key is a leanSPHINCS key (the Ethereum Foundation's,
// github.com/ethereum/lean-sphincs): hashes only, a 5,646-byte signature, the scheme proven secure in Lean. On
// chain its signatures are checked by their own verifier, byte for byte; the key's contract is our LeanKey
// (clawdbotatg/wedgie-pq). The chip's P-256 key signs too and the Safe's owner is BothSigner.sol: it needs both,
// so a copied post-quantum key or a fault in its check moves nothing without the chip.
// From app version 14 (12-09). Version 13's key was leanSphincs-f (nconsigny/SPHINCS-): its Safes are at /pqsafe13.
// wedgie.dev/slhdsasafe is the same page for SLH-DSA, the NIST standard (SLH-DSA Safe Signer; version 12's key).
// What differs between the three routes is one Variant object each, below.
// A test: the contracts are not audited. The plan: /pq.
import * as W from "../serial/wedgies";
import * as E from "./eth";
import { firmwareManifest, installCore, takeOver, useApp } from "../serial/install";
import * as Clear from "./clear";
import { unbatch } from "clear-signing-safe-kit";
import * as A14 from "./pqaddr";
import * as A13 from "./pqaddr13";
import * as ASLH from "./pqaddrslh";
import type { Curve } from "./pqaddr";

/** One post-quantum Safe page. Three routes share this file and pages/safe.ts; everything that differs between
 *  them is here, in one object per route, and nowhere else. */
type Variant = {
  /** The route, the saved lists' names (each route has its own: another key, other Safes). */
  base: string; ns: string; mem: string;
  /** The app on the wedgie: its module, its name, the first version that signs with this key. */
  app: string; name: string; minApp: number;
  /** The key: what the app calls its scheme, the public key's hex, the signature's bytes. */
  scheme: string; pk: RegExp; sig: number;
  /** The chains this key's factories are on, in the order shown. */
  chains: number[];
  /** Where the key's contracts and Safes are. */
  addr: { FACTORY: string; BOTH_FACTORY: string; ownerAt(pk: string): string; safeAt(pk: string, n: bigint): string;
    bothAt(pk: string, c: Curve): string; bothSafeAt(pk: string, c: Curve, n: bigint): string;
    keyArgs(pk: string): Uint8Array[]; bothArgs(pk: string, c: Curve): Uint8Array[]; slhHash(chain: number, both: string, hash: string): string };
  /** The factory's calls: a Safe that needs both keys, the signer contracts alone, a one-key Safe ("" : never made). */
  makeBoth: string; ensure: string; makePlain: string;
  /** Other one-key owner contracts of the same key (an older factory's), and their first Safe. */
  olderOwner?: (pk: string) => string; olderSafe?: (pk: string) => string;
  /** The most call data a pq_sign line carries itself (bytes): more goes ahead in pieces. */
  lineData: number;
  /** Signatures the key is good for. 0: no limit, and the app counts nothing. */
  good: number;
  /** This page makes keys and Safes and installs the app. false: only to move money out of old Safes. */
  makes: boolean;
  /** Every Safe needs both keys: no one-key Safe is made, and a one-key Safe signs only its move to both. */
  bothOnly: boolean;
  /** The key can be made from the wedgie's own screen: the page looks again while there is none. */
  onWedgie: boolean;
  /** How long making a key takes, for the page's words. */
  takes: string;
  /** The browser's own check of the post-quantum signature over `signed` (a 32-byte hash, hex). */
  verify(pk: string, signed: string, sig: Uint8Array): Promise<boolean>;
};
const V14: Variant = {     // wedgie.dev/pqsafe: leanSPHINCS, the Ethereum Foundation's. The default
  base: "/pqsafe", ns: "wedgie.pqsafe", mem: "wedgie.pqsafes", app: "pqsafe", name: "PQ Safe Signer", minApp: 14,
  scheme: "leansphincs", pk: /^[0-9a-f]{72}$/, sig: 5646, chains: [1, 8453], addr: A14,
  makeBoth: "make(uint256,uint256,bytes18,bytes18,uint256)", ensure: "ensure(uint256,uint256,bytes18,bytes18)", makePlain: "makePlain(bytes18,bytes18,uint256)",
  lineData: 200,     // 200 (was 1400): a long line needs one piece of the wedgie's heap that size, and after a signing it had none (tools/pqreal.mjs, 12-09)
  good: 340000, makes: true, bothOnly: false, onWedgie: false, takes: "3 minutes",
  // the key signs 36 bytes: the hash, then four zero bytes (LeanKey)
  verify: async (pk, signed, sig) => (await import("../pq/lsp")).verify(E.bytes("0x" + pk), E.cat(E.bytes(signed), new Uint8Array(4)), sig),
};
const V13: Variant = {     // wedgie.dev/pqsafe13: version 13's keys and Safes (leanSphincs-f, nconsigny/SPHINCS-, LeanSafeFactory),
  // kept so their money can be moved out (Austin, 12-10). It installs nothing and makes no new key or Safe. The
  // wedgie must still run version 13 of the app.
  base: "/pqsafe13", ns: "wedgie.pqsafe13", mem: "wedgie.pqsafes13", app: "pqsafe", name: "PQ Safe Signer", minApp: 14,
  scheme: "leansphincs-f", pk: /^[0-9a-f]{64}$/, sig: 4660, chains: [1, 8453], addr: A13,
  makeBoth: "make(uint256,uint256,bytes16,bytes16,uint256)", ensure: "ensure(uint256,uint256,bytes16,bytes16)", makePlain: "makePlain(bytes16,bytes16,uint256)",
  lineData: 1400, good: 20000, makes: false, bothOnly: false, onWedgie: false, takes: "7 minutes",
  verify: async (pk, signed, sig) => (await import("../pq/lsf")).verify(E.bytes("0x" + pk), E.bytes(signed), sig),
};
const VSLH: Variant = {    // wedgie.dev/slhdsasafe: SLH-DSA-SHA2-128f, the NIST standard (FIPS 205). SLH-DSA Safe Signer
  // (clawdbotatg/wedgie-slhdsasafe). The key is PQ Safe Signer 12's (the same labels), so its Safes are found here.
  // Every Safe needs both keys (Austin, 12-10).
  base: "/slhdsasafe", ns: "wedgie.slhdsasafe", mem: "wedgie.slhdsasafes", app: "slhdsasafe", name: "SLH-DSA Safe Signer", minApp: 1,
  scheme: "slh-dsa-sha2-128f", pk: /^[0-9a-f]{64}$/, sig: 17088, addr: ASLH,
  // Tempo (Austin, 12-13): both factories put there by the deterministic deployer, the same addresses, verified on Sourcify
  chains: [1, 8453, 4217],
  makeBoth: "make(uint256,uint256,bytes16,bytes16,bool,uint256)", ensure: "ensure(uint256,uint256,bytes16,bytes16,bool)", makePlain: "",
  olderOwner: (pk) => ASLH.ownerAt(pk, true), olderSafe: (pk) => ASLH.safeAt(pk, 0n, true),
  lineData: 200, good: 0, makes: true, bothOnly: true, onWedgie: true, takes: "about a minute",
  // the signer puts FIPS 205's two zero bytes (a plain message, no context) before the hash itself
  verify: async (pk, signed, sig) => { const slh = await import("../pq/slh"); return slh.verify("128f", E.bytes("0x" + pk), slh.wrap(E.bytes(signed)), sig); },
};
const ROUTES = [V13, VSLH, V14];
const here = typeof location !== "undefined" ? location.pathname : "";
/** This page's route, or undefined on /safe (set once: each is its own page load). */
const found = ROUTES.find((v) => here === v.base || here.startsWith(v.base + "/"));
/** This page is one of the post-quantum routes. */
export const PQ = !!found;
/** Which one. On /safe (and in tools) the default's, so the names below always work. */
export const V: Variant = found || V14;
const A = V.addr;
export const { FACTORY, ownerAt, safeAt, BOTH_FACTORY, bothAt, bothSafeAt } = A;
const { keyArgs, bothArgs, slhHash } = A;
export type { Curve } from "./pqaddr";
export const PQ_IDS = V.chains;
export const APP = V.app;
const SIG = V.sig;
/** The app version that signs with it. An older one has another kind of key: update it. */
export const MIN_APP = V.minApp;
/** The most call data the app takes (bytes), and the most a pq_sign line carries itself: more goes ahead in pieces. */
const MAX_DATA = 8000, LINE_DATA = V.lineData;

const SCHEME = V.scheme, PK = V.pk;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** make(): the owner contract (if it isn't there yet) and a Safe it alone owns, in one transaction. */
export const makeData = (pk: string, n: bigint) => {
  if (!V.makePlain) throw new Error("Every Safe here needs both keys. Add the chip key first.");
  return E.call(V.makePlain, [...keyArgs(pk), E.word(n)]);
};

/** make(): the three signer contracts (those not there yet) and a Safe that needs both keys. */
export const makeBothData = (pk: string, c: Curve, n: bigint) => E.call(V.makeBoth, [...bothArgs(pk, c), E.word(n)]);
/** ensure(): the three signer contracts alone, for a Safe that is about to swap its owner for the one that needs both. */
export const ensureData = (pk: string, c: Curve) => E.call(V.ensure, bothArgs(pk, c));

/** Each wedgie's second key, the chip's own P-256 key (PQ Safe Signer 8): with it a Safe's owner needs both.
 *  null: the wedgie has none yet. undefined: an app from before version 8, which signs with one key. */
export const curves = new WeakMap<W.Wedgie, Curve | null | undefined>();
const sawCurve = (w: W.Wedgie, m: any) => {
  const c = m?.curve, ok = /^0x[0-9a-fA-F]{64}$/.test(c?.x || "") && /^0x[0-9a-fA-F]{64}$/.test(c?.y || "");
  curves.set(w, m && "curve" in m ? (ok ? { x: c.x.toLowerCase(), y: c.y.toLowerCase() } : null) : undefined);
};
/** The wedgie asks "Add the chip key?" and makes its P-256 key on green (or takes up Safe Signer's, with no question). */
export async function addCurve(w: W.Wedgie): Promise<Curve> {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_make" }, 200000));
  if (m.type === "refused" || m.curve_error === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_key") throw new Error(m.error || "The wedgie didn't answer.");
  sawCurve(w, m);
  const c = curves.get(w);
  if (!c) throw new Error(m.curve_error || `The wedgie made no second key. Update ${V.name}, then try again.`);
  return c;
}

/** Is each wedgie's key locked in its chip for good? What its app said last (true, false; undefined: an app
 *  from before version 6, which can't lock). */
export const locked = new WeakMap<W.Wedgie, boolean | undefined>();
const sawLock = (w: W.Wedgie, m: any) => locked.set(w, typeof m?.locked === "boolean" ? m.locked : undefined);
/** How many times each wedgie's key has signed (it is good for 340,000). */
export const counts = new WeakMap<W.Wedgie, number>();
export const GOOD = V.good;
/** Its app is from before version 14: its key is another kind, which this page no longer signs with. */
export const old = new WeakMap<W.Wedgie, boolean>();
/** From version 15 a wedgie with no key says so and makes it on its own green button: the page only says to
 *  follow it (Austin, 12-10: a key isn't started from a website). Version 14 has the page's button. */
export const onWedgie = new WeakMap<W.Wedgie, boolean>();
/** Its public key (72 hex: P, the root), or "" when it has made none yet. */
export async function readKey(w: W.Wedgie): Promise<string> {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_key" }, 6000));
  onWedgie.set(w, V.onWedgie || +String(m?.app || "").replace("pqsafe-", "") >= 15);
  old.set(w, m?.scheme !== SCHEME);
  if (old.get(w)) return "";
  if (typeof m?.count === "number") counts.set(w, m.count);
  sawLock(w, m); sawCurve(w, m);
  return PK.test(m?.pk || "") ? m.pk : "";
}
/** A key from before version 6: the wedgie asks "Lock the key?" (hold green 3 seconds) and locks its secret in
 *  the chip for good. Nothing can change or erase it after. */
export async function lockKey(w: W.Wedgie) {
  const m = await W.withRepl(w, (r) => r.request({ type: "pq_lock" }, 200000));
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_lock" || m.locked !== true) throw new Error(m.error || "The wedgie didn't lock the key.");
  locked.set(w, true);
}
/** The wedgie asks "Make a new key?" and makes it on green: 3 minutes (1,024 one-time keys are worked out). */
export async function makeKey(w: W.Wedgie, say: (s: string, pct?: number) => void = () => {}): Promise<string> {
  if (!V.makes) throw new Error("This page is for old Safes. Make a new key at wedgie.dev/pqsafe.");
  const m = await W.withRepl(w, async (r) => {
    r.onLine = (tag, v) => { if (tag === "making") say(`Making the key: ${V.takes}. Keep the wedgie plugged in.`, Math.min(99, (+v / 1024) * 100)); };
    try { return await r.request({ type: "pq_make" }, 1500000); } finally { r.onLine = null; }
  });
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_key" || !PK.test(m.pk || "")) throw new Error(m.error || "The wedgie gave no key.");
  sawLock(w, m); sawCurve(w, m); if (V.good) counts.set(w, 0); old.set(w, false);
  return m.pk;
}

/** This wedgie as the page knows it now: a restart brings it back as a new entry (same board ID). */
const live = (w: W.Wedgie) => W.wedgies().find((x) => !!x.uid && x.uid === w.uid) || w;

/** PQ Safe Signer onto this wedgie: old firmware first (its own green press), then the app. A checked install. */
export async function install(w: W.Wedgie, say: (s: string, pct?: number) => void, rig = false) {
  if (!V.makes) throw new Error("This page installs nothing: it is for a wedgie that still has version 13.");
  say(`Getting ${V.name}.`, 2);
  const m = await firmwareManifest(), cart = m.carts.find((c) => c.mod === APP);
  if (!cart) throw new Error(`${V.name} isn't on wedgie.dev's shelf.`);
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
  if (rig) await W.withRepl(w, async (r) => { await takeOver(r, () => {}, `Install ${V.name}`); try { await useApp(r, cart, () => {}, { launcher: false, manifest: m }); } finally { await r.leave({ reset: true }); } });
  else await W.withRepl(w, (r) => useApp(r, cart, (p) => say(`Installing ${V.name}. Press green on the wedgie if it asks.`, 50 + 40 * p), { manifest: m }));
  // (12-01, a fresh install: it was running, but this looked at the entry from before the restart for 90 s)
  for (let i = 0; i < 90 && live(w).running !== APP; i++) { say("Installed. The wedgie is starting it.", 92); if (i % 10 === 5) W.reidentify(live(w)); await sleep(1000); }
  if (live(w).running !== APP) throw new Error("Installed. Unplug the wedgie and plug it back in.");
  say(`${V.name} is on.`);
}

/**
 * The wedgie shows the transaction (it works out the Safe transaction hash itself), signs on green. What the
 * transaction does it reads as Safe Signer does: from the ERC-7730 descriptors sent ahead (the same bundle /safe
 * sends, from /clear/<the tag its app trusts>), each proven against roots built into the app. The
 * signature is checked in this browser before it's used. Returns it as a Safe contract signature (the
 * owner contract, where its bytes start, type 0, then the bytes), the way Safe's API keeps one.
 * curve, and an owner that is this wedgie's BothSigner: the wedgie signs with both keys. Its P-256 key signs the
 * Safe tx hash (a WebAuthn message, as Safe Signer's), its post-quantum key the hash tied to the chain and the
 * owner contract (36 bytes: that hash and four zero bytes). Both are checked here; the bytes are abi.encode(the P-256 signature, the post-quantum one).
 */
export async function sign(w: W.Wedgie, chain: number, safe: string, t: E.SafeTx, pk: string, owner: string, say: (s: string, pct?: number) => void, curve?: Curve | null) {
  const two = !!curve && owner.toLowerCase() === bothAt(pk, curve).toLowerCase();
  const data = t.data || "0x";
  if ((data.length - 2) / 2 > MAX_DATA) throw new Error(`This transaction is too big for a wedgie (${(data.length - 2) / 2} bytes; it takes up to ${MAX_DATA}).`);
  const hash = E.safeTxHash(chain, safe, t);
  const tx = { chainId: chain, safe, to: t.to, value: String(t.value), data, operation: +t.operation, safeTxGas: String(t.safeTxGas), baseGas: String(t.baseGas),
    gasPrice: String(t.gasPrice), gasToken: t.gasToken, refundReceiver: t.refundReceiver, nonce: +t.nonce };
  let sigHex = "";
  const m = await W.withRepl(w, async (r) => {
    r.onLine = (tag, v) => { if (tag === "sig") { sigHex += v; say("Signing.", Math.min(99, (sigHex.length / 2 / SIG) * 100)); } };
    const hi = await r.request({ type: "hello" }, 6000).catch(() => null);
    const step = Math.min(+hi?.pq_chunk || 0, 2000);     // hex chars per piece; 0: an app from before version 4
    const pieces = async (type: string, hex: string, first: object) => {
      for (let at = 0; at < hex.length; at += step) {
        const a = await r.request({ type, at: at / 2, ...(at ? {} : first), hex: hex.slice(at, at + step) }, 20000);
        if (a?.type !== type) throw new Error(`Your wedgie didn't take the transaction: ${a?.error || a?.type || "no answer"}`);
      }
    };
    let ahead = false;                // the data is on the wedgie already
    if (step && typeof hi.pq_clear === "string") {
      // a newer clear-review round than it saved: robot-checked descriptors then don't read "not audited"
      try {
        const l = await fetch("/clear/review/latest.json", { cache: "no-cache" }).then((x) => x.json());
        if (l?.round > (+hi.pq_review || 0)) {
          const a = await r.request({ type: "pq_review", ...(await fetch(`/clear/review/${l.round}/round.json`).then((x) => x.json())) }, 30000);
          if (a?.type === "pq_review" && typeof a.round === "number") hi.pq_review = a.round;
        }
      } catch { /* the round it has, or none */ }
      // A batch, call by call (PQ Safe Signer 20, hello's pq_pre): the data first, then each call's own bundle, which
      // the wedgie reads at once and lets go. One bundle for all of a batch can be more than a wedgie holds, and what
      // didn't fit was left out: a Uniswap sell (approve, Permit2, swap) is 7.3 KB against 6.6, and its swap came up
      // "Unknown" (Austin, 12-10).
      let calls: { operation: number; to: string; data: string }[] = [];
      if (hi.pq_pre && +t.operation === 1) try { calls = unbatch(data); } catch { calls = []; }
      if (calls.length > 1) {
        try {
          await pieces("pq_data", data.slice(2), {});
          for (let i = 0; i < calls.length; i++) {
            const c = calls[i];
            if (c.operation !== 0 || c.data.length < 10) continue;
            const cb = await Clear.bundle(hi.pq_clear, chain, { to: c.to, data: c.data, operation: 0, safe }, +hi.pq_review || 0).catch(() => null);
            if (!cb) continue;
            await pieces("pq_clear", cb, { n: cb.length / 2 });
            const a = await r.request({ type: "pq_pre", call: i, chainId: chain, safe }, 60000);
            if (a?.type !== "pq_pre") throw new Error(a?.error || "no answer");
          }
          ahead = true;
        } catch {                     // it lost its place: the data again, and it reads what it can by itself
          await pieces("pq_data", data.slice(2), {});
          ahead = true;
        }
      } else {
        const cb = await Clear.bundle(hi.pq_clear, chain, { to: t.to, data, operation: +t.operation, safe }, +hi.pq_review || 0).catch(() => null);
        // a bundle it won't take is no reason not to sign: it then shows its own red "can't read this" page
        if (cb) try { await pieces("pq_clear", cb, { n: cb.length / 2 }); } catch { /* without it */ }
      }
    }
    let send = tx;
    if (ahead) send = { ...tx, data: "@" };
    else if ((data.length - 2) / 2 > LINE_DATA) {
      if (!step) { if ((data.length - 2) / 2 > 2000) throw new Error(`This transaction is too big for your wedgie's ${V.name}. Update it, then try again.`); }
      else { await pieces("pq_data", data.slice(2), {}); send = { ...tx, data: "@" }; }
    }
    try { return await r.request({ type: "pq_sign", tx: two ? { ...send, both: true } : send }, 300000); } finally { r.onLine = null; }
  });
  if (m.type === "refused") throw new Error("The wedgie said no.");
  if (m.type !== "pq_sig") throw new Error(m.error || "The wedgie didn't sign.");
  if (String(m.safeTxHash).toLowerCase() !== hash.toLowerCase()) throw new Error("The wedgie signed a different hash: not sent.");
  if (typeof m.count === "number") counts.set(w, m.count);
  const sig = E.bytes("0x" + sigHex);
  const signed = two ? slhHash(chain, owner, hash) : hash;
  if (two && String(m.slhHash).toLowerCase() !== signed) throw new Error(`The wedgie's second signature is for something else: not sent. Update ${V.name}.`);
  if (sig.length !== SIG || !(await V.verify(pk, signed, sig))) throw new Error("The signature didn't check in this browser: not sent.");
  if (!two) return E.hex(E.cat(E.aword(owner), E.word(65), new Uint8Array([0]), E.word(sig.length), sig));
  // the chip key's half: the WebAuthn message of the Safe tx hash, as Safe's signer contract rebuilds it
  const cv = m.curve as E.WedgieSig, utf = (x: string) => new TextEncoder().encode(x);
  const { p256 } = await import("@noble/curves/p256"), { sha256 } = await import("@noble/hashes/sha256");
  let good = false;
  try {
    const ch = btoa(String.fromCharCode(...E.bytes(hash))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    const dg = sha256(E.cat(E.bytes(cv.authenticatorData), sha256(utf(`{"type":"webauthn.get","challenge":"${ch}",${cv.clientDataFields}}`))));
    good = p256.verify({ r: BigInt(cv.r), s: BigInt(cv.s) }, dg, E.cat(new Uint8Array([4]), E.bytes(curve!.x), E.bytes(curve!.y)), { lowS: false });
  } catch { good = false; }
  if (!good) throw new Error("The chip key's signature didn't check in this browser: not sent.");
  const bothSig = E.encode([E.dynBytes(E.webauthnSig(cv)), E.dynBytes(sig)]);
  return E.hex(E.cat(E.aword(owner), E.word(65), new Uint8Array([0]), E.word(bothSig.length), bothSig));
}
