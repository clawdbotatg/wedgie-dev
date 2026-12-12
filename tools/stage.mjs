// The staging site, stage.wedgie.dev (docs/STAGE.md): the `stage` branch, deployed by hand to its own Vercel
// project (wedgie-stage). A push to `stage` deploys nothing, and nothing here can reach wedgie.dev's project.
//   node tools/stage.mjs            what is on stage, against the branch and against wedgie.dev
//   node tools/stage.mjs deploy     put the stage branch on stage.wedgie.dev (clean, pushed, signed)
//   node tools/stage.mjs merge      bring main into stage (do it before signing and before a deploy)
// Sign a staging release with: node tools/sign.mjs --stage
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Not secrets: the team and the staging project (never wedgie-dev's id: this tool can't deploy the real site).
const ORG = "team_CGnKjJxxZopM4R0pQR8RsBSP", PROJECT = "prj_G9skQ0YfIWImE929BfCp29HJVHVS";
export const SITES = ["https://stage.wedgie.dev", "https://wedgie-stage.vercel.app"];
// Written by a signing, never by hand: on a merge the other side's copy is taken, then stage signs again.
const SIGNED = ["release/firmware.txt", "release/firmware.sig", "release/apps.txt", "public/virtual/wedgie-fs.img.gz", "public/sandbox/safe-fs.img.gz"];

const git = (...a) => spawnSync("git", a, { cwd: root, encoding: "utf8" });
const out = (...a) => git(...a).stdout.trim();
const die = (m) => { console.error(m); process.exit(1); };
const serialOf = (t) => Number(((t || "").match(/^@serial  (\d+)$/m) || [])[1] || 0);
const shelfOf = (t) => { try { return Object.fromEntries(JSON.parse(t).repos.flatMap((e) => Object.keys(e.v || {}).map((m) => [m, `${e.version?.[m] || "?"} (${e.sha.slice(0, 7)})`]))); } catch { return {}; } };
const versionOf = (t) => ((t || "").match(/^version (\S+)$/m) || [])[1] || "?";
const onStage = () => out("rev-parse", "--abbrev-ref", "HEAD") === "stage";

/** The first staging address that answers: { site, commit, stage } or null. */
export async function up() {
  for (const site of SITES) {
    const v = await fetch(site + "/version.json", { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null), () => null);
    if (v && typeof v.commit === "string") return { site, ...v };
  }
  return null;
}

/** origin, as it is now: a failed fetch stops here (old refs would say "pushed" and "not above main" wrongly). */
const fetchOrigin = (who) => { const f = git("fetch", "-q", "origin"); if (f.status !== 0) die(`${who}: git fetch failed: ${(f.stderr || "").trim()}`); };

async function status() {
  fetchOrigin("status");
  const has = (ref) => git("rev-parse", "-q", "--verify", ref).status === 0;
  if (!has("origin/stage")) die("no origin/stage branch yet");
  const ref = onStage() ? "HEAD" : "origin/stage";
  const [behind, ahead] = out("rev-list", "--left-right", "--count", `origin/main...${ref}`).split(/\s+/).map(Number);
  console.log(`stage branch (${ref} ${out("rev-parse", "--short", ref)}): ${ahead} commit${ahead === 1 ? "" : "s"} wedgie.dev doesn't have, ${behind} behind main${behind ? ": node tools/stage.mjs merge" : ""}`);
  const live = out("show", "origin/main:release/firmware.txt"), mine = out("show", `${ref}:release/firmware.txt`);
  console.log(`firmware: stage ${versionOf(mine)}, wedgie.dev ${versionOf(live)}${versionOf(mine) !== versionOf(live) ? "  (a wedgie updated on stage can't go back until wedgie.dev has it: docs/STAGE.md)" : ""}`);
  const sl = serialOf(live), sm = serialOf(mine);
  console.log(`signed serial: stage ${sm}, wedgie.dev ${sl}` + (sm > sl ? "  WRONG: stage is above wedgie.dev. Sign again with --stage" : sm < sl ? "  (a wedgie updated on wedgie.dev refuses stage: merge main, then node tools/sign.mjs --stage)" : ""));
  const a = shelfOf(out("show", "origin/main:community.json")), b = shelfOf(out("show", `${ref}:community.json`));
  const diff = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((m) => a[m] !== b[m]);
  console.log(diff.length ? "apps that differ:\n" + diff.map((m) => `  ${m}: stage ${b[m] || "not there"}, wedgie.dev ${a[m] || "not there"}`).join("\n") : "apps: the same as wedgie.dev");
  const v = await up();
  if (!v) console.log(`${SITES[0]}: not answering`);
  else console.log(`${v.site}: commit ${v.commit.slice(0, 7) || "?"}` + (v.commit === out("rev-parse", ref) ? ", the branch's newest" : `, the branch is at ${out("rev-parse", "--short", ref)}: node tools/stage.mjs deploy`)
    + (v.stage ? "" : "  WRONG: not a staging build"));
  return sm > sl ? 1 : 0;
}

function merge() {
  if (!onStage()) die("merge: this isn't the stage branch (git worktree add .claude/worktrees/stage stage)");
  if (out("status", "--porcelain")) die("merge: commit your changes first");
  fetchOrigin("merge");
  const m = spawnSync("git", ["merge", "--no-edit", "origin/main"], { cwd: root, stdio: "inherit" });
  if (m.status === 0) { console.log("main is in. If the shelf or firmware differ from main: node tools/sign.mjs --stage"); return 0; }
  // the signed files conflict whenever both sides signed: take main's, stage signs again
  const left = out("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
  if (!left.length) die("merge: git merge failed, and not on a conflict. Read what it said above");
  const mineAll = left.filter((f) => SIGNED.includes(f));
  for (const f of mineAll) if (git("checkout", "--theirs", "--", f).status !== 0 || git("add", "--", f).status !== 0) die(`merge: could not take main's ${f}. Fix it by hand (git status)`);
  const rest = left.filter((f) => !SIGNED.includes(f));
  if (rest.length) die(`merge: fix these by hand, then git commit, then node tools/sign.mjs --stage:\n  ${rest.join("\n  ")}`);
  if (spawnSync("git", ["commit", "--no-edit"], { cwd: root, stdio: "inherit" }).status !== 0) die("merge: the merge commit failed. Read what it said above (git status)");
  console.log("main is in (its signed files taken). Now: node tools/community.mjs && node tools/sign.mjs --stage");
  return 0;
}

async function deploy() {
  if (!onStage()) die("deploy: only from the stage branch (git worktree add .claude/worktrees/stage stage)");
  if (out("status", "--porcelain")) die("deploy: commit your changes first (what is on stage must be a commit)");
  fetchOrigin("deploy");
  const head = out("rev-parse", "HEAD");
  if (git("rev-parse", "-q", "--verify", "origin/stage").status !== 0 || out("rev-parse", "origin/stage") !== head) die("deploy: push first (git push origin stage)");
  if (git("merge-base", "--is-ancestor", "origin/main", "HEAD").status !== 0) console.log("deploy: main has commits stage doesn't. Going on; next time: node tools/stage.mjs merge");
  const live = serialOf(out("show", "origin/main:release/firmware.txt")), mine = serialOf(readFileSync(join(root, "release/firmware.txt"), "utf8"));
  if (mine > live) die(`deploy: stage's signed serial (${mine}) is above wedgie.dev's (${live}). Sign with: node tools/sign.mjs --stage`);
  const env = { ...process.env, VERCEL_ORG_ID: ORG, VERCEL_PROJECT_ID: PROJECT };
  // --archive: public/clear alone is 40,000 files, more than the CLI can list in one request
  const d = spawnSync("vercel", ["deploy", "--prod", "--yes", "--archive=tgz", "--build-env", `WEDGIE_COMMIT=${head}`, "--build-env", "VITE_STAGE=1"], { cwd: root, env, stdio: "inherit" });
  if (d.status !== 0) die("deploy: failed. The last staging deploy is still up");
  const v = await up();
  if (!v || v.commit !== head || !v.stage) die(`deploy: went up, but ${v ? `${v.site} says commit ${v.commit.slice(0, 7) || "?"}` : "no staging address answers"}`);
  console.log(`stage: ${head.slice(0, 7)} is on ${v.site}. Then: node tools/loadprobe.mjs ${v.site}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2] || "status";
  const run = { status, merge, deploy }[cmd];
  if (!run) die("usage: node tools/stage.mjs [status | merge | deploy]");
  process.exit((await run()) || 0);
}
