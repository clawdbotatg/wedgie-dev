// /pqsafe works out a key's owner contract and Safe addresses itself (src/safe/pqaddr.ts): money goes to them.
// This checks that math against what the two factories themselves answered on Ethereum (ownerOf, safeOf, read
// 12-02) for one key. A wrong constant, argument order or setup call fails here, not in someone's deposit.
//   node tools/test_pqaddr.mjs
import * as A from "../src/safe/pqaddr.ts";

const pk = "00112233445566778899aabbccddeeff102132435465768798a9bacbdcedfe0f";
const want = [
  ["the factory's owner contract", A.ownerAt(pk), "0x3e006D033c837681cb54D442338CEae1F1Dd69Bc"],
  ["the factory's Safe 0", A.safeAt(pk, 0n), "0x3a4cF760c7eccc19A5dd8CaEb5f1AD7878Bd36F7"],
  ["the factory's Safe 7", A.safeAt(pk, 7n), "0x3cf466f67Cd216a4463A361BBa8ecCcdD08a7C4b"],
  ["the first factory's owner contract", A.ownerAt(pk, true), "0xDFa1Fa3Fd96bBb92fdF7A664931b52Db91EBeFBf"],
  ["the first factory's Safe 0", A.safeAt(pk, 0n, true), "0xa98D24f93c3374D376a38C89Fa1784ecc76d4d0E"],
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
