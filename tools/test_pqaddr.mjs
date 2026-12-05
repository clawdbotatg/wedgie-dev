// /pqsafe works out a key's owner contract and Safe addresses itself (src/safe/pqaddr.ts): money goes to them.
// This checks that math against what the two factories themselves answered on Ethereum (ownerOf, safeOf, read
// 12-02) for one key. A wrong constant, argument order or setup call fails here, not in someone's deposit.
//   node tools/test_pqaddr.mjs
import * as A from "../src/safe/pqaddr.ts";

const pk = "00112233445566778899aabbccddeeff102132435465768798a9bacbdcedfe0f";
const curve = { x: "0x7268876e19db7d7a651d55d5f3cd08b0f14f0f2d99ac383d56e705cc58b2de09", y: "0x272f3460d10844d9d8a77c0f6f5754c8e1c7fa3a58c6671f9199d8710af43878" };
const want = [
  ["the factory's owner contract", A.ownerAt(pk), "0x3e006D033c837681cb54D442338CEae1F1Dd69Bc"],
  ["the factory's Safe 0", A.safeAt(pk, 0n), "0x3a4cF760c7eccc19A5dd8CaEb5f1AD7878Bd36F7"],
  ["the factory's Safe 7", A.safeAt(pk, 7n), "0x3cf466f67Cd216a4463A361BBa8ecCcdD08a7C4b"],
  ["the first factory's owner contract", A.ownerAt(pk, true), "0xDFa1Fa3Fd96bBb92fdF7A664931b52Db91EBeFBf"],
  ["the first factory's Safe 0", A.safeAt(pk, 0n, true), "0xa98D24f93c3374D376a38C89Fa1784ecc76d4d0E"],
  // both keys: what wedgie-pq's BothSafeFactory answered on a Base fork (12-05) for this key and a P-256 key
  ["both keys: the SLH-DSA signer", A.slhAt(pk), "0x4D1b262C3f91aAcE4e2e6C4430799c2B4f6D9c1c"],
  ["both keys: the owner contract", A.bothAt(pk, curve), "0x4A7477A781d14cFA428254b1b58dD9903f490D22"],
  ["both keys: Safe 0", A.bothSafeAt(pk, curve, 0n), "0xB365ef09c5C698D93597d29f805BEabA12036d82"],
  ["both keys: Safe 7", A.bothSafeAt(pk, curve, 7n), "0x4D97F2c725f84AF59F3A0eA3FB795cDb6F47a877"],
  ["both keys: what the SLH-DSA key signs", A.slhHash(8453, "0x4A7477A781d14cFA428254b1b58dD9903f490D22", "0x" + "1234".padStart(64, "0")), "0xcbddc9407e48de75edff1b8003c263647a43a30b460df7b89fbfc87206114e28"],
];
let bad = 0;
for (const [what, got, exp] of want) {
  const ok = got === exp;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}: ${got}${ok ? "" : " (the factory said " + exp + ")"}`);
}
let threw = false;
try { A.ownerAt("zz"); } catch { threw = true; }
if (!threw) bad++;
console.log(`${threw ? "ok  " : "FAIL"} a key that isn't 64 hex is an error, never an address`);
console.log(bad ? `${bad} FAILED` : "all ok");
process.exit(bad ? 1 : 0);
