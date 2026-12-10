// src/pq/lsp.ts (the browser's leanSPHINCS check on /pqsafe) against the wedgie's signer built for this
// computer (clawdbotatg/wedgie-pq mp/lsp/lsp.c, which gives ethereum/lean-sphincs's own test vectors byte for
// byte).
//   cc -O2 -DLSP_HOST -o /tmp/lsphost ../wedgie-pq/mp/lsp/lsp.c && node tools/test_lsp.mjs /tmp/lsphost
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
const { verify, SIG } = await import("../src/pq/lsp.ts");      // node runs .ts as is (types stripped)
let bad = 0;
const check = (ok, what) => { console.log(ok ? "OK  " : "FAIL", what); bad += !ok; };
for (let n = 0; n < 3; n++) {
  const seed = randomBytes(32), msg = Buffer.concat([randomBytes(32), Buffer.alloc(4)]);
  const [P, root, sig] = execFileSync(process.argv[2], ["dev", seed.toString("hex"), msg.toString("hex")], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n").map((h) => Buffer.from(h, "hex"));
  const pk = Buffer.concat([P, root]);
  check(sig.length === SIG && verify(pk, msg, sig), `key ${n + 1}: its signature checks (${sig.length} bytes)`);
  let no = true;
  for (const at of [0, 18, 3185, 3186, 3189, 3190, 3927, 3928, 4670, 4673, 5645, sig.length >> 1]) { const s = Buffer.from(sig); s[at] ^= 1; no &&= !verify(pk, msg, s); }
  const m2 = Buffer.from(msg); m2[31] ^= 1;
  const m3 = Buffer.from(msg); m3[35] ^= 1;
  const pk2 = Buffer.from(pk); pk2[20] ^= 1;
  const pk3 = Buffer.from(pk); pk3[3] ^= 1;
  check(no && !verify(pk, m2, sig) && !verify(pk, m3, sig) && !verify(pk2, msg, sig) && !verify(pk3, msg, sig), `key ${n + 1}: a changed signature, message or key fails`);
}
process.exit(bad ? 1 : 0);
