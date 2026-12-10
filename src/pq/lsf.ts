// Checks a leanSphincs-f signature (SPHINCS-, github.com/nconsigny/SPHINCS-, by Nicolas Consigny) in the
// browser, the way their contract does: /pqsafe checks what the wedgie signed before it is used.
// Hashes only: keccak256(P || address || payload), cut to 16 bytes. One tree of height 26, 20 FORS trees of
// height 9, a WOTS+C one-time key of 64 chains (2 bits each, digits summing to 122). 4,660 bytes.
// The same steps as the wedgie's own check (clawdbotatg/wedgie-pq mp/lsf/lsf.c lsf_verify), which gives their
// test vectors byte for byte. tools/test_lsf.mjs runs this against that signer.
import { keccak256, cat } from "../safe/eth.ts";

export const SIG = 4660;
const N = 16, H = 26, K = 20, A = 9, V = 64, TSUM = 122, OFF_C = 3216, OFF_W = 3220, OFF_P = 4244;
const T_CHAIN = 1, T_LEAF = 2, T_NODE = 3, T_ENC = 4, T_FLEAF = 9, T_FNODE = 10, T_MSG = 12;

/** keccak256(P || LE32(lo) || LE24(hi) || (t | step << 5) || 0^8 || pay). */
function th(P: Uint8Array, t: number, step: number, hi: number, lo: number, pay: Uint8Array): Uint8Array {
  const h = new Uint8Array(32);
  h.set(P);
  h[16] = lo & 255; h[17] = (lo >>> 8) & 255; h[18] = (lo >>> 16) & 255; h[19] = (lo >>> 24) & 255;
  h[20] = hi & 255; h[21] = (hi >>> 8) & 255; h[22] = (hi >>> 16) & 255;
  h[23] = t | (step << 5);
  return keccak256(cat(h, pay));
}
const th16 = (P: Uint8Array, t: number, step: number, hi: number, lo: number, pay: Uint8Array) => th(P, t, step, hi, lo, pay).slice(0, N);
const pos = (kappa: number, level: number, j: number) => kappa + 32 * level + 512 * j;

/** pk: P and the root (32 bytes). m: the 32-byte hash that was signed. */
export function verify(pk: Uint8Array, m: Uint8Array, sig: Uint8Array): boolean {
  if (pk.length !== 2 * N || m.length !== 32 || sig.length !== SIG) return false;
  const P = pk.slice(0, N), root = pk.slice(N);
  const d = th(P, T_MSG, 0, 0, 0, cat(m, sig.slice(0, N)));
  const w: bigint[] = [];
  for (let i = 0; i < 4; i++) { let x = 0n; for (let j = 7; j >= 0; j--) x = (x << 8n) | BigInt(d[8 * i + j]); w.push(x); }
  const idx = Number(w[3] & BigInt((1 << H) - 1));
  const tops = new Uint8Array(2 * K * N);
  for (let kap = 0; kap < K; kap++) {
    const u = Number((w[Math.floor(kap / 7)] >> BigInt(A * (kap % 7))) & 0x1ffn), p = 16 + 160 * kap;
    let node = th16(P, T_FLEAF, 0, pos(kap, 0, u), idx, sig.slice(p, p + N));
    for (let l = 0; l < A - 1; l++) {
      const sib = sig.slice(p + N * (1 + l), p + N * (2 + l));
      node = th16(P, T_FNODE, 0, pos(kap, l + 1, u >> (l + 1)), idx, (u >> l) & 1 ? cat(sib, node) : cat(node, sib));
    }
    const top = sig.slice(p + N * A, p + N * (A + 1));
    tops.set((u >> (A - 1)) & 1 ? cat(top, node) : cat(node, top), 32 * kap);
  }
  const dd = th16(P, T_ENC, 0, 0, idx, cat(tops, sig.slice(OFF_C, OFF_C + 4)));
  const x: number[] = [];
  let sum = 0;
  for (let i = 0; i < V; i++) { const v = (dd[i >> 2] >> (2 * (i & 3))) & 3; x.push(v); sum += v; }
  if (sum !== TSUM) return false;
  const ends = new Uint8Array(V * N);
  for (let i = 0; i < V; i++) {
    let e = sig.slice(OFF_W + N * i, OFF_W + N * (i + 1));
    for (let to = x[i] + 1; to <= 3; to++) e = th16(P, T_CHAIN, to - 1, i, idx, e);
    ends.set(e, N * i);
  }
  let node = th16(P, T_LEAF, 0, 0, idx, ends);
  for (let l = 0; l < H; l++) {
    const sib = sig.slice(OFF_P + N * l, OFF_P + N * (l + 1));
    node = th16(P, T_NODE, 0, l + 1, idx >>> (l + 1), (idx >>> l) & 1 ? cat(sib, node) : cat(node, sib));
  }
  let diff = 0;
  for (let i = 0; i < N; i++) diff |= node[i] ^ root[i];
  return diff === 0;
}
