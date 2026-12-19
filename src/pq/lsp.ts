// Checks a leanSPHINCS signature (the Ethereum Foundation's, github.com/ethereum/lean-sphincs) in the browser,
// the way their contract does: /pqsafe checks what the wedgie signed before it is used.
// Hashes only: keccak256(P || address || payload), cut to 18 bytes. 16 FORS trees of height 10, then three
// layers of trees (heights 5, 5, 18), each signed by a WOTS+C one-time key of 36 chains (4 bits each, digits
// summing to 340). 5,646 bytes. The same steps as the wedgie's own check (clawdbotatg/wedgie-pq mp/lsp/lsp.c
// lsp_verify), which gives their test vectors byte for byte. tools/test_lsp.mjs runs this against that signer.
import { keccak256, cat } from "../safe/eth.ts";

export const SIG = 5646, MSG = 36;
const N = 18, K = 16, A = 10, V = 36, W = 16, TSUM = 340, HEIGHTS = [5, 5, 18], WSIG = 4 + V * N;
const T_CHAIN = 0, T_WOTS_PK = 1, T_TREE = 2, T_FORS_TREE = 3, T_FORS_ROOTS = 4, T_ENCODING = 7;
/** FIPS 205's framing of a message under a context: 0x00, the context's length, the context (the parameter set). */
const FRAME = cat(new Uint8Array([0, 40]), new TextEncoder().encode("leanSPHINCS:n18:h5.5.18:k16a10w16v36T340"));

/** keccak256(P || the 22-byte address || x), 18 bytes. The address: layer (1 byte), tree (8), type (1), key pair
 *  (4), two words (4 each), big endian. */
function th(P: Uint8Array, layer: number, tree: number, type: number, kp: number, w2: number, w3: number, x: Uint8Array): Uint8Array {
  const h = new Uint8Array(N + 22), v = new DataView(h.buffer);
  h.set(P);
  h[18] = layer;
  v.setUint32(23, tree); h[27] = type;
  v.setUint32(28, kp); v.setUint32(32, w2); v.setUint32(36, w3);
  return keccak256(cat(h, x)).slice(0, N);
}

/** pk: P and the root (36 bytes). m: the 36 bytes that were signed. */
export function verify(pk: Uint8Array, m: Uint8Array, sig: Uint8Array): boolean {
  if (pk.length !== 2 * N || m.length !== MSG || sig.length !== SIG) return false;
  const P = pk.slice(0, N), root = pk.slice(N);
  const d = keccak256(cat(sig.slice(0, N), P, root, FRAME, m));
  // 28 bits: the leaf, bottom layer lowest
  const index = ((((d[20] << 16) | (d[21] << 8) | d[22]) & 0x7fffff) * 32) + (d[23] & 31);
  let bits = 0n;
  for (let i = 0; i < 20; i++) bits = (bits << 8n) | BigInt(d[i]);
  const tree0 = Math.floor(index / 32), leaf0 = index & 31;
  const roots = new Uint8Array(K * N);
  for (let c = 0; c < K; c++) {
    const u = Number((bits >> BigInt(160 - A * (c + 1))) & 1023n), p = N + (A + 1) * N * c;
    let node = th(P, 0, tree0, T_FORS_TREE, leaf0, 0, c * 1024 + u, sig.slice(p, p + N));
    for (let z = 1; z <= A; z++) {
      const sib = sig.slice(p + N * z, p + N * (z + 1));
      node = th(P, 0, tree0, T_FORS_TREE, leaf0, z, c * (1 << (A - z)) + (u >> z), (u >> (z - 1)) & 1 ? cat(sib, node) : cat(node, sib));
    }
    roots.set(node, N * c);
  }
  let M = th(P, 0, tree0, T_FORS_ROOTS, leaf0, 0, 0, roots), at = N + K * (A + 1) * N;
  for (let layer = 0; layer < 3; layer++) {
    const h = HEIGHTS[layer], e = Math.floor(index / 2 ** (5 * layer)), leaf = e % 2 ** h, tree = Math.floor(e / 2 ** h);
    const dd = th(P, layer, tree, T_ENCODING, leaf, 0, 0, cat(M, sig.slice(at, at + 4)));
    let sum = 0;
    const x: number[] = [];
    for (let i = 0; i < N; i++) { x.push(dd[i] >> 4, dd[i] & 15); sum += (dd[i] >> 4) + (dd[i] & 15); }
    if (sum !== TSUM) return false;
    const ends = new Uint8Array(V * N);
    for (let i = 0; i < V; i++) {
      let v: Uint8Array = sig.slice(at + 4 + N * i, at + 4 + N * (i + 1));
      for (let j = x[i]; j < W - 1; j++) v = th(P, layer, tree, T_CHAIN, leaf, i, j, v);
      ends.set(v, N * i);
    }
    M = th(P, layer, tree, T_WOTS_PK, leaf, 0, 0, ends);
    at += WSIG;
    for (let z = 1; z <= h; z++) {
      const sib = sig.slice(at + N * (z - 1), at + N * z);
      M = th(P, layer, tree, T_TREE, 0, z, Math.floor(leaf / 2 ** z), Math.floor(leaf / 2 ** (z - 1)) & 1 ? cat(sib, M) : cat(M, sib));
    }
    at += h * N;
  }
  let diff = 0;
  for (let i = 0; i < N; i++) diff |= M[i] ^ root[i];
  return diff === 0;
}
