// Signs a firmware release: every file wedgie.dev publishes from firmware/ (the same ones tools/fw.mjs
// puts in the manifest), as "sha256  name" lines, signed with a release key (P-256). A wedgie checks
// the signature with RELEASE_KEYS in firmware/wedgie.py (wedgie.release_ok) before it trusts a file list,
// so a computer can't pass off other files as "Buttons" or "firmware 0.2.9" (docs/SECURITY-ROADMAP.md).
//   node tools/sign.mjs        signs (Touch ID at once), then writes release/firmware.txt +
//                              release/firmware.sig + release/apps.txt (the app list, named by its hash); run before every push
//                              that changes firmware/ (fw.mjs marks the manifest unsigned otherwise)
//   node tools/sign.mjs --gate-only   the gate (tools/gate.mjs, ~13 min), after the push, in the background
// The keys (firmware/wedgie.py RELEASE_KEYS) can't be copied: 0 is this Mac's Secure Enclave (Touch ID;
// ~/.wedgie/sekey + release-se.key, tools/sekey.swift), 1 the YubiKey (PIN + touch, tools/yksign.py).
// Either signs:  node tools/sign.mjs  (the Mac)   node tools/sign.mjs --yubikey
//   node tools/sign.mjs --stage    on the `stage` branch only (docs/STAGE.md): signs with the serial wedgie.dev has
//                              now, not one more. A wedgie takes an equal serial, so one that tried staging goes
//                              back to wedgie.dev, and a staging list stops working once wedgie.dev signs again.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createPublicKey, verify } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { releaseText, appsText, root, signedSerial } from "./release.mjs";

const yk = process.argv.includes("--yubikey");
const stage = process.argv.includes("--stage");
const se = join(homedir(), ".wedgie"), seKey = join(se, "release-se.key");
if (!yk && !existsSync(seKey)) { console.error(`sign: no ${seKey} on this Mac. Sign on the Mac that made it, or with --yubikey`); process.exit(1); }
const keys = [...readFileSync(join(root, "firmware/wedgie.py"), "utf8").matchAll(/\("([0-9a-f]{64})", "([0-9a-f]{64})"\)/g)].map((m) => [m[1], m[2]]);
if (keys.length !== 2) { console.error("sign: firmware/wedgie.py should list 2 RELEASE_KEYS"); process.exit(1); }
const pubOf = ([x, y]) => createPublicKey({ key: { kty: "EC", crv: "P-256", x: Buffer.from(x, "hex").toString("base64url"), y: Buffer.from(y, "hex").toString("base64url") }, format: "jwk" });

// The gate (tools/gate.mjs) runs AFTER the push, not before (Austin, 10-27: "don't block me 15 minutes every
// change; ship, test in the background, and if it finds something, push a patch"). Signing is Touch ID at once.
//   node tools/sign.mjs --gate-only   just the gate: run it in the background once the signed release is pushed;
//                                      a FAIL means a fix and a new release, right away
if (process.argv.includes("--gate-only")) {
  const g = spawnSync("node", [join(root, "tools/gate.mjs")], { cwd: root, stdio: "inherit" });
  console.log(g.status === 0 ? "gate passed" : "GATE FAILED: this release is live; fix it and ship a patch now");
  process.exit(g.status === 0 ? 0 : 1);
}
// Several sessions sign. One that signs on an old main wastes Austin's Touch ID (10-27, three times: another
// session's signed shelf landed first, and one signature covers the whole shelf). Touch ID only on a tree that
// has everything on origin/main: rebase first. Then commit release/ and push at once.
const fetched = spawnSync("git", ["fetch", "-q", "origin", "main"], { cwd: root });
if (fetched.status !== 0) console.log("sign: couldn't fetch origin (offline?): not checked against main");
else if (spawnSync("git", ["merge-base", "--is-ancestor", "origin/main", "HEAD"], { cwd: root }).status !== 0) {
  console.error("not signed: origin/main has commits this tree doesn't (another session pushed or signed). `git rebase origin/main`, then sign");
  process.exit(1);
}
// Before the Touch ID (seconds): every .mpy is built from the .py beside it and matches it (tools/mpy.py --check;
// releaseText refuses one with no source, and a file with a MicroPython module's name). The rest of the gate is after.
const mpy = spawnSync("uv", ["run", "-q", "--with", "mpy-cross==1.29.0.post2", "python3", join(root, "tools/mpy.py"), "--check"], { cwd: root, encoding: "utf8" });
if (mpy.status !== 0) { console.error(`not signed: ${(mpy.stderr || mpy.stdout || "tools/mpy.py --check failed").trim()}`); process.exit(1); }
// Staging never signs above wedgie.dev (docs/STAGE.md): a serial of its own would lock a wedgie that tried it out
// of wedgie.dev until the next release there.
const branch = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim();
if ((branch === "stage") !== stage) {
  console.error(stage ? `not signed: --stage is for the stage branch, this is ${branch}` : "not signed: this is the stage branch. node tools/sign.mjs --stage");
  process.exit(1);
}
let live = 0;
if (stage) {
  const t = spawnSync("git", ["show", "origin/main:release/firmware.txt"], { cwd: root, encoding: "utf8" });
  live = Number(((t.stdout || "").match(/^@serial  (\d+)$/m) || [])[1] || 0);
  if (fetched.status !== 0 || t.status !== 0 || !live) { console.error("not signed: couldn't read wedgie.dev's serial from origin/main"); process.exit(1); }
}
const text = releaseText(stage ? live : signedSerial() + 1);     // one more every signing: wedgies refuse a lower one (job.py)
const k = yk ? 1 : 0;
const run = yk ? spawnSync("uv", ["run", "-q", "--with", "yubikey-manager", "python3", join(root, "tools/yksign.py")], { input: text, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] })
  : (console.log("Touch ID to sign"), spawnSync(join(se, "sekey"), ["sign", seKey], { input: text, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"] }));
const [r, s] = (run.stdout || "").trim().split(" ");
if (run.status !== 0 || !r || !s || !verify("sha256", Buffer.from(text), { key: pubOf(keys[k]), dsaEncoding: "ieee-p1363" }, Buffer.from(r + s, "hex"))) {
  console.error("not signed: the key didn't sign, or its signature doesn't match firmware/wedgie.py"); process.exit(1);
}
writeFileSync(join(root, "release/firmware.txt"), text);
writeFileSync(join(root, "release/apps.txt"), appsText());
writeFileSync(join(root, "release/firmware.sig"), `${r} ${s}${k ? " " + k : ""}\n`);
console.log(`signed ${text.split("\n").length - 4} core files and the app list, ${text.split("\n")[1]}`);
// the virtual wedgie's starting flash, from what was just signed (tools/emuimage.mjs)
spawnSync("node", [join(root, "tools/emuimage.mjs")], { cwd: root, stdio: "inherit" });
// and the sandbox's (wedgie.dev/sandbox: Safe Signer, tools/sandboximage.mjs)
spawnSync("node", [join(root, "tools/sandboximage.mjs")], { cwd: root, stdio: "inherit" });
