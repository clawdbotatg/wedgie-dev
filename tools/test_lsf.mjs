// src/pq/lsf.ts (the browser's leanSphincs-f check on /pqsafe) against the wedgie's signer built for this
// computer (clawdbotatg/wedgie-pq mp/lsf/lsf.c, which gives SPHINCS-'s own test vectors byte for byte: its
// tools/check_lsf.py).
//   cc -O2 -DLSF_HOST -o /tmp/lsfhost ../wedgie-pq/mp/lsf/lsf.c && node tools/test_lsf.mjs /tmp/lsfhost
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
const { verify, SIG } = await import("../src/pq/lsf.ts");      // node runs .ts as is (types stripped)
let bad = 0;
const check = (ok, what) => { console.log(ok ? "OK  " : "FAIL", what); bad += !ok; };
for (let n = 0; n < 3; n++) {
  const seed = randomBytes(32), msg = randomBytes(32);
  const [P, root, sig] = execFileSync(process.argv[2], ["kat", seed.toString("hex"), "13", msg.toString("hex")]).toString().trim().split("\n").map((h) => Buffer.from(h, "hex"));
  const pk = Buffer.concat([P, root]);
  check(sig.length === SIG && verify(pk, msg, sig), `key ${n + 1}: its signature checks (${sig.length} bytes)`);
  let no = true;
  for (const at of [0, 20, 3216, 3219, 3220, 4244, sig.length >> 1, sig.length - 1]) { const s = Buffer.from(sig); s[at] ^= 1; no &&= !verify(pk, msg, s); }
  const m2 = Buffer.from(msg); m2[31] ^= 1;
  const pk2 = Buffer.from(pk); pk2[20] ^= 1;
  const pk3 = Buffer.from(pk); pk3[3] ^= 1;
  check(no && !verify(pk, m2, sig) && !verify(pk2, msg, sig) && !verify(pk3, msg, sig), `key ${n + 1}: a changed signature, message or key fails`);
}
process.exit(bad ? 1 : 0);
