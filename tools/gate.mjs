// The release gate: every check a firmware release must pass, side by side (~13 min). tools/sign.mjs signs,
// then says to run it (--gate-only) after the push: a FAIL means the release is live, patch it now (Austin, 10-27:
// ship first, test after; 2026-10-03: "no more memory errors"). What it covers (docs/PLAN-BOOT-MEMORY.md, the north star):
//   - nothing compiles on the wedgie at boot: every core file ships as .mpy (0.3.13 broke on a real
//     board compiling slot.py at a fresh plug-in) and every .mpy matches its .py (tools/mpy.py --check)
//   - a fresh plug-in with each app (the shelf's too) and with none (tools/bootprobe.mjs): no traceback, >= 16 KB free
//   - installs and firmware updates where memory is tightest, with the core really replaced
//     (tools/chipprobe.mjs: onto Buttons, off Buttons, each with an update from an older core)
//   - checked installs against a hostile host (tools/test_job.py), the memory and style rules
//   - the guides match the firmware, and the WEDGIE drive's SKILL.md matches them (tools/test_docs.py)
//   - net.get's own TLS against a computer that attacks it: bad chains, flipped/cut/dropped bytes (tls/test_tls.py;
//     the live sites on a virtual RP2040 are tools/netchip.mjs, not here: a site's outage isn't a bad release)
//   - only an app that says it uses the secure chip opens it; after full control the wedgie asks (tools/chipaskprobe.mjs)
//   - Safe Signer's key is made once and locked for good, never replaced (tools/test_safekey.py, a fake Trust M and ATECC608)
//     and its signing runs in the shelf copy's memory (tools/safechip.mjs)
// Only apps changed since the last signed list (release/firmware.txt, apps.txt): the static checks and each changed app's
// fresh plug-in; safechip only for Safe Signer, the chip installs only for Buttons or Hello (Austin, 10-27: an
// ETH Price update waited 10 min on Safe Signer's test). The core changed, or --all: everything.
// Not covered: the virtual chip has no computer reading the WEDGIE drive at boot (macOS does: that's
// when 0.3.13 broke), and no real board. Run tools/boardprobe.py on one before telling anyone it works.
//   node tools/gate.mjs [--all]    (needs uv; run from the tree being signed)
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { firmware } from "./rp2040/image.mjs";
import { releaseText, appsText } from "./release.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fw = join(root, "firmware");
const UV = ["uv", "run", "-q", "--with", "mpy-cross==1.29.0.post2", "python3"];

function bootSource() {
  // the core may keep only these two as source: MicroPython runs nothing else at boot from a .py
  const carts = JSON.parse(readFileSync(join(fw, "carts.json"), "utf8"));
  const claimed = new Set(carts.flatMap((c) => c.files.map((n) => n.replace(/\.m?py$/, ""))));
  const names = readdirSync(fw);
  return names.filter((n) => n.endsWith(".py") && !["boot.py", "main.py"].includes(n) && !claimed.has(n.slice(0, -3)) && !names.includes(n.slice(0, -3) + ".mpy"));
}

const carts = firmware().carts.map((c) => c.mod);       // firmware/carts.json and the shelf (community.json)
// What changed since the signed list: the core (any file's hash, or the version), and which apps
const core = (t) => t.split("\n").filter((l) => /^[0-9a-f]{64}  |^version /.test(l)).join("\n");
const byApp = (t) => Object.fromEntries(t.split(/^(?=@app  )/m).filter((b) => b.startsWith("@app")).map((b) => [JSON.parse(b.split("\n")[0].slice(6)).mod, b]));
// The signed list before this release: release/ on disk, or (this tree already signed: the gate runs after the
// push) the one before, from git
const git = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" }).stdout || "";
const disk = (n) => { try { return readFileSync(join(root, "release", n), "utf8"); } catch { return ""; } };
const signedNow = core(disk("firmware.txt")) === core(releaseText(0)) && disk("apps.txt") === appsText();
const before = signedNow && git("log", "-2", "--format=%H", "--", "release/firmware.sig").split("\n")[1];
const read = (n) => before ? git("show", `${before}:release/${n}`) : disk(n);
const was = byApp(read("apps.txt")), now = byApp(appsText());
const coreSame = !process.argv.includes("--all") && read("firmware.txt") && core(read("firmware.txt")) === core(releaseText(0));
const changed = Object.keys(now).filter((m) => now[m] !== was[m]);
const want = (name) => !coreSame || ["test_job", "test_cli", "test_netswap", "test_chipcheck", "test_uf2", "test_release", "test_memory", "test_style", "test_docs", "test_pqaddr", "mpy --check"].includes(name)
  || (/^(safechip|test_safekey)/.test(name) && changed.includes("safe"))
  || (/^chip: /.test(name) && changed.some((m) => m === "buttons" || m === "hello"))
  || changed.some((m) => name === `fresh plug-in: ${m}`);
const all = [
  ["test_job", ["python3", "tools/test_job.py"]],
  ["test_cli", ["python3", "tools/test_cli.py"]],
  ["test_netswap", ["python3", "tools/test_netswap.py"]],
  ["test_chipcheck", ["node", "tools/test_chipcheck.mjs"]],
  ["test_uf2", ["node", "tools/test_uf2.mjs"]],
  ["test_pqaddr", ["node", "tools/test_pqaddr.mjs"]],
  ["test_release", ["node", "tools/test_release.mjs"]],
  ["test_memory", ["python3", "tools/test_memory.py"]],
  ["test_style", ["python3", "tools/test_style.py"]],
  ["test_docs", ["python3", "tools/test_docs.py"]],
  ["test_tls", ["uv", "run", "-q", "--with", "cryptography", "python3", "tls/test_tls.py"]],
  ["test_safekey", ["uv", "run", "-q", "--with", "cryptography", "python3", "tools/test_safekey.py"]],
  ["safechip", ["node", "tools/safechip.mjs", "--frag"]],
  // what Instant Wallet sends, on a broken-up heap (10-30: safe-47 ran out of memory on a real wedgie's IW swap)
  ["safechip: Instant Wallet swap", ["node", "tools/safechip.mjs", "--frag", "--txs", "tools/fixtures/iw-swap.json"]],
  // the WEDGIE drive's ~23 KB held, as on a real wedgie from power-up (10-31: a fresh one ran out on this swap)
  ["safechip: Instant Wallet swap, drive up", ["node", "tools/safechip.mjs", "--drive", "--txs", "tools/fixtures/iw-swap.json"]],
  ["mpy --check", [...UV, "tools/mpy.py", "--check"]],
  ["chipask: who may open the secure chip", ["node", "tools/chipaskprobe.mjs"]],
  ["chip: install Buttons + update", ["node", "tools/chipprobe.mjs", "--from", "hello", "--to", "buttons"]],
  ["chip: install over Buttons + update", ["node", "tools/chipprobe.mjs", "--from", "buttons", "--to", "hello"]],
  ...["none", ...carts].map((a) => [`fresh plug-in: ${a}`, ["node", "tools/bootprobe.mjs", a]]),
];
const jobs = all.filter(([name]) => want(name));

const t0 = Date.now();
const src = bootSource();
let failed = src.length ? [`compiled core: ${src.join(" ")} would compile on the wedgie at boot (run tools/mpy.py)`] : [];
console.log(`gate: ${jobs.length + 1} checks, side by side` + (coreSame ? ` (only apps changed: ${changed.join(" ") || "none"}; the rest ran when the core was signed; --all for every one)` : ""));
const results = await Promise.all(jobs.map(([name, cmd]) => new Promise((res) => {
  const p = spawn(cmd[0], cmd.slice(1), { cwd: root });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  p.on("close", (code) => {
    // never an ok line: safechip's say "OSError" (the virtual chip has no key), and those hid the real FAIL (10-30)
    const fails = out.split("\n").filter((l) => !/^\s*ok\s/.test(l) && /^FAIL|FAILED|out of date|Error/.test(l)).slice(0, 3);
    console.log(`${code === 0 ? "ok  " : "FAIL"} ${name} (${Math.round((Date.now() - t0) / 1000)} s)${code === 0 ? "" : "\n       " + (fails.join("\n       ") || out.slice(-300))}`);
    res(code === 0 ? null : name);
  });
})));
console.log(`${src.length ? "FAIL" : "ok  "} compiled core: nothing but boot.py and main.py runs from source`);
failed = failed.concat(results.filter(Boolean));
console.log(failed.length ? `gate FAILED: ${failed.join("; ")}` : `gate passed (${Math.round((Date.now() - t0) / 1000)} s)`);
process.exit(failed.length ? 1 : 0);
