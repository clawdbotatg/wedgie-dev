// /pqsafe works out a key's owner contract and Safe addresses itself (src/safe/pqaddr.ts): money goes to them.
// This checks that math against what the factory itself answered on Base for one key. A wrong constant, argument order or setup call fails here, not in someone's deposit.
//   node tools/test_pqaddr.mjs
import * as A from "../src/safe/pqaddr.ts";

const pk = "00112233445566778899aabbccddeeff1021" + "32435465768798a9bacbdcedfe0f0a1b2c3d";
const curve = { x: "0x7268876e19db7d7a651d55d5f3cd08b0f14f0f2d99ac383d56e705cc58b2de09", y: "0x272f3460d10844d9d8a77c0f6f5754c8e1c7fa3a58c6671f9199d8710af43878" };
const want = [
  // what SphincsSafeFactory itself answered on Base and on Ethereum (keyOf, plainSafeOf, ownerOf, safeOf, read 12-10)
  ["the key's own contract", A.ownerAt(pk), "0x17d7906257a86840dEDbA7567Dea226Eac8010A7"],
  ["one key: Safe 0", A.safeAt(pk, 0n), "0x47355c8cf88fE6b810212D709f4EC550cb7AF51E"],
  ["one key: Safe 7", A.safeAt(pk, 7n), "0xbEbd053Ae9e6c4449C1180336d6F93fF647358f9"],
  ["both keys: the owner contract", A.bothAt(pk, curve), "0xb4Eb4Aa1545614948244c0c10C8B0b9c1dBb1BFC"],
  ["both keys: Safe 0", A.bothSafeAt(pk, curve, 0n), "0x6fE54dFA537D71Ad8304bC671dC119AA98F38207"],
  ["both keys: Safe 7", A.bothSafeAt(pk, curve, 7n), "0xeB65477B8b96f71A97Af69E24396a0b496f7d0f9"],
  ["both keys: what the post-quantum key signs", A.slhHash(8453, "0x4A7477A781d14cFA428254b1b58dD9903f490D22", "0x" + "1234".padStart(64, "0")), "0xcbddc9407e48de75edff1b8003c263647a43a30b460df7b89fbfc87206114e28"],   // a hash (slhHash's answer), not a key. gitleaks:allow
];
// /pqsafe13 (src/safe/pqaddr13.ts, version 13's keys): the one real Safe LeanSafeFactory made on Ethereum (its Made
// log, 12-08). Public keys, not secrets.
import * as A13 from "../src/safe/pqaddr13.ts";
const pk13 = "60b04f475b72ce38ef2c8aa4b0a23d7f" + "a8d3d03ad29bd3588c37566b68c8c45d";
const curve13 = { x: "0x1cf2e7f492371b661918214de05c8974f374f5feceeea06cc9986c45574191c0", y: "0xb39948d2087a834d719a18906eb12de3df4fdf36c745bbbd01d3ee5876cad287" };   // gitleaks:allow
want.push(["version 13, both keys: the owner contract", A13.bothAt(pk13, curve13), "0xdFC1524431fc31065b1E362fADDe08dA19C7c2E4"],
  ["version 13, both keys: Safe 0", A13.bothSafeAt(pk13, curve13, 0n), "0x9eaa6A93981F3303dd4b4020B7e6d3F7196c808E"]);
// /slhdsasafe (src/safe/pqaddrslh.ts, SLH-DSA: PQ Safe Signer 12's keys): what the two one-key factories answered
// on Ethereum (ownerOf, safeOf, read 12-02) and what BothSafeFactory answers on Ethereum and Base (ownerOf, slhOf,
// safeOf, read again 12-10) for one key. A test key, public halves only.
import * as AS from "../src/safe/pqaddrslh.ts";
const pk12 = "00112233445566778899aabbccddeeff102132435465768798a9bacbdcedfe0f";   // a made-up public key (PK.seed, PK.root), not a secret. gitleaks:allow
want.push(["SLH-DSA, one key (old Safes): the owner contract", AS.ownerAt(pk12), "0x3e006D033c837681cb54D442338CEae1F1Dd69Bc"],
  ["SLH-DSA, one key: Safe 0", AS.safeAt(pk12, 0n), "0x3a4cF760c7eccc19A5dd8CaEb5f1AD7878Bd36F7"],
  ["SLH-DSA, one key: Safe 7", AS.safeAt(pk12, 7n), "0x3cf466f67Cd216a4463A361BBa8ecCcdD08a7C4b"],
  ["SLH-DSA, the first factory's owner contract", AS.ownerAt(pk12, true), "0xDFa1Fa3Fd96bBb92fdF7A664931b52Db91EBeFBf"],
  ["SLH-DSA, the first factory's Safe 0", AS.safeAt(pk12, 0n, true), "0xa98D24f93c3374D376a38C89Fa1784ecc76d4d0E"],
  ["SLH-DSA, both keys: the SLH-DSA signer", AS.slhAt(pk12), "0x4D1b262C3f91aAcE4e2e6C4430799c2B4f6D9c1c"],
  ["SLH-DSA, both keys: the owner contract", AS.bothAt(pk12, curve), "0x4A7477A781d14cFA428254b1b58dD9903f490D22"],
  ["SLH-DSA, both keys: Safe 0", AS.bothSafeAt(pk12, curve, 0n), "0xB365ef09c5C698D93597d29f805BEabA12036d82"],
  ["SLH-DSA, both keys: Safe 7", AS.bothSafeAt(pk12, curve, 7n), "0x4D97F2c725f84AF59F3A0eA3FB795cDb6F47a877"],
  ["SLH-DSA, both keys: what the SLH-DSA key signs", AS.slhHash(8453, "0x4A7477A781d14cFA428254b1b58dD9903f490D22", "0x" + "1234".padStart(64, "0")), "0xcbddc9407e48de75edff1b8003c263647a43a30b460df7b89fbfc87206114e28"]);   // a hash (slhHash's answer), not a key. gitleaks:allow
let bad = 0;
for (const [what, got, exp] of want) {
  const ok = got === exp;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${what}: ${got}${ok ? "" : " (the factory said " + exp + ")"}`);
}
let threw = false;
try { A.ownerAt("zz"); } catch { threw = true; }
try { A.ownerAt(pk.slice(0, 64)); threw = false; } catch { /* version 13's 64 hex: not a key here */ }
if (!threw) bad++;
console.log(`${threw ? "ok  " : "FAIL"} a key that isn't 72 hex is an error, never an address`);
let threwS = false;
try { AS.bothAt(pk, curve); } catch { threwS = true; }      // leanSPHINCS's 72 hex: not a key there
if (!threwS) bad++;
console.log(`${threwS ? "ok  " : "FAIL"} SLH-DSA: a key that isn't 64 hex is an error, never an address`);
// --live: the same answers asked of BothSafeFactory itself, on Ethereum, Base and Tempo (ALCHEMY_API_KEY; never a public RPC),
// and that make() runs on each (a gas estimate: the three signer contracts and Safe 7 for the test key)
if (process.argv.includes("--live")) {
  const key = process.env.ALCHEMY_API_KEY;
  if (!key) { console.log("FAIL --live needs ALCHEMY_API_KEY"); process.exit(1); }
  const E = await import("../src/safe/eth.ts");
  const args = AS.bothArgs(pk12, curve);
  const ask = async (net, sig, a) => {
    const r = await fetch(`https://${net}.g.alchemy.com/v2/${key}`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: AS.BOTH_FACTORY, data: E.call(sig, a) }, "latest"] }) }).then((x) => x.json());
    if (!r.result || r.result.length !== 66) throw new Error(JSON.stringify(r.error || r));
    return E.checksum("0x" + r.result.slice(26));
  };
  for (const net of ["eth-mainnet", "base-mainnet", "tempo-mainnet"]) {
    for (const [what, sig, a, exp] of [
      ["the SLH-DSA signer", "slhOf(bytes16,bytes16,bool)", AS.keyArgs(pk12), AS.slhAt(pk12)],
      ["the owner contract", "ownerOf(uint256,uint256,bytes16,bytes16,bool)", args, AS.bothAt(pk12, curve)],
      ["Safe 0", "safeOf(uint256,uint256,bytes16,bytes16,bool,uint256)", [...args, E.word(0n)], AS.bothSafeAt(pk12, curve, 0n)],
      ["Safe 7", "safeOf(uint256,uint256,bytes16,bytes16,bool,uint256)", [...args, E.word(7n)], AS.bothSafeAt(pk12, curve, 7n)]]) {
      let got = ""; try { got = await ask(net, sig, a); } catch (e) { got = "error: " + e.message; }
      const ok = got === exp; if (!ok) bad++;
      console.log(`${ok ? "ok  " : "FAIL"} ${net}, BothSafeFactory says ${what}: ${got}${ok ? "" : " (this page works out " + exp + ")"}`);
    }
    const g = await fetch(`https://${net}.g.alchemy.com/v2/${key}`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_estimateGas", params: [{ from: "0x6F608b04253eDA56Ce0C123bFE3814D21f5df1bd", to: AS.BOTH_FACTORY,
        data: E.call("make(uint256,uint256,bytes16,bytes16,bool,uint256)", [...args, E.word(7n)]) }] }) }).then((x) => x.json()).catch((e) => ({ error: e }));
    if (!g.result) bad++;
    console.log(`${g.result ? "ok  " : "FAIL"} ${net}, make() runs: ${g.result ? Number(g.result).toLocaleString("en-US") + " gas" : JSON.stringify(g.error)}`);
  }
}
console.log(bad ? `${bad} FAILED` : "all ok");
process.exit(bad ? 1 : 0);
