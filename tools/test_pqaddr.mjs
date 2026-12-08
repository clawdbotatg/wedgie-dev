// /pqsafe works out a key's owner contract and Safe addresses itself (src/safe/pqaddr.ts): money goes to them.
// This checks that math against what the factory itself answered on Base for one key. A wrong constant, argument order or setup call fails here, not in someone's deposit.
//   node tools/test_pqaddr.mjs
import * as A from "../src/safe/pqaddr.ts";

const pk = "00112233445566778899aabbccddeeff102132435465768798a9bacbdcedfe0f";
const curve = { x: "0x7268876e19db7d7a651d55d5f3cd08b0f14f0f2d99ac383d56e705cc58b2de09", y: "0x272f3460d10844d9d8a77c0f6f5754c8e1c7fa3a58c6671f9199d8710af43878" };
const want = [
  // what LeanSafeFactory itself answered on Base (keyOf, plainSafeOf, ownerOf, safeOf, read 12-07)
  ["the key's own contract", A.ownerAt(pk), "0x9DeCcB1d060cc7069D19f2cad1910f46737d8ef1"],
  ["one key: Safe 0", A.safeAt(pk, 0n), "0xb9f7aff0BdC510D3DB4843523d137fA597B7f0A7"],
  ["one key: Safe 7", A.safeAt(pk, 7n), "0xA5543d88dec91f9e6f53713504FB62206d6327E7"],
  ["both keys: the owner contract", A.bothAt(pk, curve), "0x5E3E39C3519Dadb05EA1e766268cA1E2e53DA536"],
  ["both keys: Safe 0", A.bothSafeAt(pk, curve, 0n), "0x1d939d9Bd353a01d57568f00213eFf1eE6AA67DF"],
  ["both keys: Safe 7", A.bothSafeAt(pk, curve, 7n), "0x1b2dc7Cba0FFB86eEE8C18b551972F413C402580"],
  ["both keys: what the post-quantum key signs", A.slhHash(8453, "0x4A7477A781d14cFA428254b1b58dD9903f490D22", "0x" + "1234".padStart(64, "0")), "0xcbddc9407e48de75edff1b8003c263647a43a30b460df7b89fbfc87206114e28"],   // a hash (slhHash's answer), not a key. gitleaks:allow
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
