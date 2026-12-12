// Every shared contract /pqsafe needs is out on every network it lists, with the code we expect, and its source
// is verified on Etherscan there (Austin 12-12: "we should deploy and verify everything first - NOT put the costs
// on the first user", "you need to remember to verify on etherscan too"). Run it on the stage branch before a new
// build is offered on stage.wedgie.dev, and again before it moves to wedgie.dev (docs/STAGE.md). From Instant
// Wallet's web/tools/pq-out-check.mts.
//   node tools/pq-out-check.mjs
// Chain reads go through wedgie.dev/api/rpc (the site's own key, never a public RPC), or ALCHEMY_API_KEY if set.
// Etherscan: ETHERSCAN_API_KEY, or Scaffold-ETH 2's own public default key (in its repo; not copied here).
import * as A from "../src/safe/pqaddr.ts";
import * as E from "../src/safe/eth.ts";
import { readFileSync } from "node:fs";
// the networks /pqsafe lists (src/safe/pq.ts imports the whole page: read, not imported)
const PQ_IDS = JSON.parse(readFileSync(new URL("../src/safe/pq.ts", import.meta.url), "utf8").match(/^export const PQ_IDS = (\[[\d, ]+\]);$/m)[1]);

const NETS = { 1: ["Ethereum", "eth-mainnet"], 8453: ["Base", "base-mainnet"], 100: ["Gnosis", "gnosis-mainnet"], 10: ["Optimism", "opt-mainnet"], 42161: ["Arbitrum", "arb-mainnet"] };
// keccak256 of each contract's code as it sits on chain. A new build: put it out, read its hash, add it here.
const ON_CHAIN = {
  "0x141120F50842B1334d7237d300cc5Dd003eA28cD": "0xf75dd649ae1cfd13d5f8dbf0cd27e623" + "9e094b2448b75c5824044d6f80718bb6",   // the verifier, build 1 (read 12-12). A code hash, in two halves
  "0x6B7E6C45BB2236fA469658c2bFF980841BE4a5Ec": "0xf8d8fcc5fea28df5690b007cbd8cd3db" + "655fdbe1955615d48e03f0c56abb29a8",   // the verifier, build 2 (Instant Wallet's pq-out-check)
  "0x5851516b5f65f1fDE632568F0dc6e35F81A8cc44": "0x27563e7789753702bad263bf6baa00b8" + "bba67e546fc9b3f424cddbe3966e5f60",   // SphincsSafeFactory over build 1 (read 12-12)
};
const WHAT = [["the leanSPHINCS verifier", A.VERIFIER], ["SphincsSafeFactory", A.FACTORY]];

const SE2 = "https://raw.githubusercontent.com/scaffold-eth/create-eth/main/templates/solidity-frameworks/foundry/packages/foundry/.env.example";
const ETHERSCAN = process.env.ETHERSCAN_API_KEY || (await fetch(SE2).then((r) => r.text())).match(/^ETHERSCAN_API_KEY=(\w+)$/m)?.[1];
if (!ETHERSCAN) throw new Error("no Etherscan key: set ETHERSCAN_API_KEY");
const key = process.env.ALCHEMY_API_KEY;
const rpc = async (id, method, params) => {
  const url = key ? `https://${NETS[id][1]}.g.alchemy.com/v2/${key}` : `https://wedgie.dev/api/rpc?chain=${id}`;
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).then((x) => x.json());
  if (r.error || r.result === undefined) throw new Error(`${NETS[id][0]}: ${method}: ${JSON.stringify(r.error || r).slice(0, 120)}`);
  return r.result;
};
const show = process.argv.includes("--hashes");   // print the hashes that are there (to pin a new build)
let bad = 0;
for (const id of PQ_IDS) {
  if (!NETS[id]) throw new Error(`network ${id} isn't in NETS here: add it`);
  const name = NETS[id][0];
  if (Number(await rpc(id, "eth_chainId", [])) !== id) throw new Error(`${name}: wrong network`);
  for (const [what, addr] of WHAT) {
    const code = await rpc(id, "eth_getCode", [addr, "latest"]);
    const there = !!code && code !== "0x", hash = there ? E.hex(E.keccak256(E.bytes(code))) : "";
    const want = ON_CHAIN[addr];
    if (show) console.log(name, addr, hash || "not there");
    const ok = there && !!want && hash === want;
    if (!ok) bad++;
    console.log(ok ? "ok  " : "FAIL", name, what, addr, !there ? "not there: put it out before the site offers it" : !want ? "no code hash pinned here (ON_CHAIN)" : ok ? "the code we expect" : "other code");
    const r = await fetch(`https://api.etherscan.io/v2/api?chainid=${id}&module=contract&action=getsourcecode&address=${addr}&apikey=${ETHERSCAN}`).then((x) => x.json()).catch(() => undefined);
    const src = Array.isArray(r?.result) && !!r.result[0]?.SourceCode;
    if (!src) bad++;
    console.log(src ? "ok  " : "FAIL", name, what, "Etherscan:", src ? `verified, ${r.result[0].ContractName} ${r.result[0].CompilerVersion}` : "not verified");
    await new Promise((x) => setTimeout(x, 400));   // the free key takes a few calls a second
  }
}
if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log(`out and verified on Etherscan on all ${PQ_IDS.length} networks /pqsafe lists`);
