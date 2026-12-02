// The post-quantum side of /safe (wedgie.dev/pqsafe): the same page, but the wedgie runs PQ Safe Signer
// (clawdbotatg/wedgie-pqsafe) and its key is an SLH-DSA-SHA2-128f key. That key owns a Safe through an owner
// contract (clawdbotatg/wedgie-pq contracts/src/SlhSigner.sol) that checks the 17 KB signature on chain.
// A test: the contracts are not audited. The plan: /pq.
import * as W from "../serial/wedgies";
import * as E from "./eth";
import { firmwareManifest, installCore, takeOver, useApp } from "../serial/install";
import * as Clear from "./clear";

/** This page is /pqsafe (set once: /safe and /pqsafe are separate page loads). */
export const PQ = typeof location !== "undefined" && /^\/pqsafe(\/|$)/.test(location.pathname);
/** SlhSafeFactory, the same address on both chains. Only these chains have it. (wedgie-pq 4b430c5, 12-01: the
 *  second review's fixes.) A key's owner contract and Safes depend on the factory: each factory has its own. */
export const FACTORY = "0xe664b6eAD25E3BfC8b054D27b99dcF475dA74947";
/** The first factory (11-30). Safes it made keep working: the page still finds and signs for them. */
export const OLD_FACTORY = "0xc7bdA0EF354ff3F547c0DFa15Cd56cfdD6746f62";
export const PQ_IDS = [1, 8453];
export const APP = "pqsafe";
const SIG = 17088;          // SLH-DSA-SHA2-128f
/** The most call data PQ Safe Signer takes (bytes), and the most a pq_sign line carries itself: more goes ahead in pieces. */
const MAX_DATA = 8000, LINE_DATA = 1400;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b16 = (h: string) => E.cat(E.bytes("0x" + h), new Uint8Array(16));
const keyArgs = (pk: string) => [b16(pk.slice(0, 32)), b16(pk.slice(32)), E.word(1)];
const addr = (ret: string) => { if (!/^0x0{24}[0-9a-f]{40}$/i.test(ret)) throw new Error("Bad answer from the chain."); return E.checksum("0x" + ret.slice(-40)); };
type View = (chain: number, to: string, data: string) => Promise<string>;

// The addresses are worked out here, never taken from a chain's answer: money goes to them (review 11-30, F9).
/** SlhSigner's creation code as FACTORY deploys it (keccak b13bab45...52c2, pinned in wedgie-pq's Pin.t.sol). */
const SIGNER_CODE = "0x60e0346100b157601f610bb238819003918201601f19168301916001600160401b038311848410176100b5578084926060946040528339810103126100b157610047816100c9565b906040610056602083016100c9565b9101519182151583036100b15760805260a05260c052604051610ad390816100df823960805181818160b30152610527015260a051818181610382015281816105a601526107ad015260c051818181610110015261046a0152f35b5f80fd5b634e487b7160e01b5f52604160045260245ffd5b51906001600160801b0319821682036100b15756fe6080806040526004361015610012575f80fd5b5f3560e01c908162dfc40a1461032e575080631626ba7e146102ed57806320c13b0b14610158578063258ae58214610135578063bed27807146100db5763e2bdbfac1461005d575f80fd5b346100d7575f7ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc3601126100d75760206040517fffffffffffffffffffffffffffffffff000000000000000000000000000000007f0000000000000000000000000000000000000000000000000000000000000000168152f35b5f80fd5b346100d7575f7ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc3601126100d75760206040517f000000000000000000000000000000000000000000000000000000000000000015158152f35b346100d757602061014e610148366103d4565b91610466565b6040519015158152f35b346100d75760407ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc3601126100d75760043567ffffffffffffffff81116100d7576101a79036906004016103a6565b60243567ffffffffffffffff81116100d7576101c79036906004016103a6565b9167ffffffffffffffff81116102c0576040517fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe0603f81601f8501160116810181811067ffffffffffffffff8211176102c057604052818152602081019136818701116100d7576020815f9261024598863783010152519020610466565b156102985760207f20c13b0b000000000000000000000000000000000000000000000000000000005b7fffffffff0000000000000000000000000000000000000000000000000000000060405191168152f35b60207fffffffff0000000000000000000000000000000000000000000000000000000061026e565b7f4e487b71000000000000000000000000000000000000000000000000000000005f52604160045260245ffd5b346100d7576102fe610148366103d4565b15610298576040517f1626ba7e000000000000000000000000000000000000000000000000000000008152602090f35b346100d7575f7ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc3601126100d7576020907fffffffffffffffffffffffffffffffff000000000000000000000000000000007f0000000000000000000000000000000000000000000000000000000000000000168152f35b9181601f840112156100d75782359167ffffffffffffffff83116100d757602083818601950101116100d757565b9060407ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc8301126100d757600435916024359067ffffffffffffffff82116100d757610422916004016103a6565b9091565b8181029291811591840414171561043957565b7f4e487b71000000000000000000000000000000000000000000000000000000005f52601160045260245ffd5b90917f000000000000000000000000000000000000000000000000000000000000000015610ac2576003906016916006946021925b600160ff8816018060ff891611610439576104b99060ff8616610426565b8060010190816001116104395760ff85166023019081602311610439576104e560019260ff8a16610426565b0101809111610439577f0fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff811681036104395760041b03610ab8579491939290947f00000000000000000000000000000000000000000000000000000000000000007fffffffffffffffffffffffffffffffff0000000000000000000000000000000016936040519461036086019182916104608801604052808852602088015f90528060a089015260c088015f9052843583526103708801526103808701907f00000000000000000000000000000000000000000000000000000000000000007fffffffffffffffffffffffffffffffff0000000000000000000000000000000016825261039088015f90526103928801525a6020926002605292fa5f6103a087015260203d1416816103e087015a6020926002604492fa163d60201416600116906103a386016001905361040086015a6020926002604492fa163d6020141660ff841660ff87160260070160031c9560ff84167fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff0160ff89160260078101908888016103e00151906001901b7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff01907ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff88316610100031c169760ff8a166001901b7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff019160031c0187016103e0015160ff8a166007017ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff816610100031c1692601001948360401b8860681b176c040000000000000000000000001760501b60e08801525f5b60ff8316811061099e5750505f610ff060209260041b1660560160a0880160025afa1660203d1416955f51955f925b60ff851684106107d857505050505050507f000000000000000000000000000000000000000000000000000000000000000060801c9060801c141690565b91939597909294966c010000000000000000000000008360401b8560681b8860a81b17171760501b60e08a01525f5f5b602381106108f95750505060205f61028660a08b0160025afa1660203d1416966102305f519701915f5b60ff8616811061087d5750909591949193600192830193909260ff841682811c93501b7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff011661079a565b92976c020000000000000000000000006001859b939b018b811c9060201b178660681b8960a81b17171760501b604084015260018a851c165f146108e8578835605684015260668301525b60205f60768460025afa1660203d141697600160105f5199019301610832565b6056830152873560668301526108c8565b60208110600114610982578a602282900360021b83901c600f165b8260201b8760401b178860681b8b60a81b171760501b60408301528260041b90818d013560568401525b600f811061095a57506056820151910160f60152600101610808565b956020838860556001959601536066605682019160025afa1660203d14169501908c9161093e565b89600f848360021b60fc031c169283600f0301928c9150610914565b60ff829a969899979a16810260076103e08260031c8c01015191161b60ff8316610100031c998a8260ff85161b01946c03000000000000000000000000868860401b8b60681b17171760501b60408c0152813560568c015260205f60668d60025afa1660203d14169460105f5192019b5f915b60ff86168310610a3757505050600482901b8a0160f6015294989597969460010161076b565b5f6076849f958f9060018f9796809d978f6c0300000000000000000000000090602099851c9b8c8685018c1b179160401b9060681b17171760501b60408601521c168414610aa7578735605683015260668201525b60025afa1660203d141695600160105f5194019d0191610a11565b605682015286356066820152610a8c565b5050505050505f90565b600990600791600c94600e9261049b56";
/** Safe 1.4.1's proxy creation code (its factory's proxyCreationCode()). */
const SAFE_PROXY_CODE = "0x608060405234801561001057600080fd5b506040516101e63803806101e68339818101604052602081101561003357600080fd5b8101908080519060200190929190505050600073ffffffffffffffffffffffffffffffffffffffff168173ffffffffffffffffffffffffffffffffffffffff1614156100ca576040517f08c379a00000000000000000000000000000000000000000000000000000000081526004018080602001828103825260228152602001806101c46022913960400191505060405180910390fd5b806000806101000a81548173ffffffffffffffffffffffffffffffffffffffff021916908373ffffffffffffffffffffffffffffffffffffffff1602179055505060ab806101196000396000f3fe608060405273ffffffffffffffffffffffffffffffffffffffff600054167fa619486e0000000000000000000000000000000000000000000000000000000060003514156050578060005260206000f35b3660008037600080366000845af43d6000803e60008114156070573d6000fd5b3d6000f3fea264697066735822122003d1488ee65e08fa41e58e888a9865554c535f2c77126a82cb4c0f917f31441364736f6c63430007060033496e76616c69642073696e676c65746f6e20616464726573732070726f7669646564";
const create2 = (from: string, salt: Uint8Array, code: Uint8Array) => E.checksum(E.hex(E.keccak256(E.cat(E.bytes("0xff"), E.bytes(from), salt, E.keccak256(code))).slice(12)));
/** The owner contract's address for this key (the same on every chain the factory is on). */
export const ownerAt = (pk: string) => create2(FACTORY, new Uint8Array(32), E.cat(E.bytes(SIGNER_CODE), ...keyArgs(pk)));
/** The factory's Safe setup: one owner, threshold 1, Safe's fallback handler, nothing else. */
const initializer = (owner: string) => E.call("setup(address[],uint256,address,bytes,address,address,uint256,address)",
  [E.dynAddrs([owner]), E.word(1), E.word(0), E.dynBytes("0x"), E.aword(E.FALLBACK_HANDLER), E.word(0), E.word(0), E.word(0)]);
/** Where the factory puts this key's Safe number n (the same on every chain). */
export const safeAt = (pk: string, n: bigint) => E.proxyAddress(E.SAFE_FACTORY, SAFE_PROXY_CODE, E.SAFE_L2, initializer(ownerAt(pk)), n);

/** The same two from the first factory, as that factory says them: only to find a Safe it already made. */
export const oldOwnerOf = async (view: View, pk: string) => addr(await view(1, OLD_FACTORY, E.call("ownerOf(bytes16,bytes16,bool)", keyArgs(pk))));
export const oldSafeOf = async (view: View, chain: number, pk: string, n: bigint) =>
  addr(await view(chain, OLD_FACTORY, E.call("safeOf(bytes16,bytes16,bool,uint256)", [...keyArgs(pk), E.word(n)])));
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
    r.onLine = (tag, v) => { if (tag === "sig") { sigHex += v; say("Signing. About 10 seconds.", Math.min(99, (sigHex.length / 2 / SIG) * 100)); } };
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
