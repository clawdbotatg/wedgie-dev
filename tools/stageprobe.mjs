// A staging release, tried as a real update (docs/STAGE.md; Austin 12-12: "go through the motions of upgrading
// just to make sure it is nice and smooth"). A new virtual wedgie (real firmware on a virtual RP2040, headless):
//   1. it gets the app as wedgie.dev has it today (the staging site's /fw answered by wedgie.dev's);
//   2. the staging site then offers its own version: Update, a yes on the wedgie, and the wedgie runs it;
//   3. back: wedgie.dev's version goes on again (Replace). A wedgie that tried staging is never stuck there.
// With nothing different on staging, 2 and 3 have no update to offer and say so: the install still runs.
// With other firmware on staging, 2 puts it on first and 3 is skipped: a wedgie never takes older firmware.
// It does not sign: the signature after an update is the app's own test (tools/pqreal.mjs --app, tools/pqchip.mjs).
//   node tools/stageprobe.mjs [url] [--app pqsafe] [--shots <dir>]      (default: the staging site that answers)
import { chromium } from "playwright-core";
import { readdirSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { up } from "./stage.mjs";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const LIVE = "https://wedgie.dev";
const base = (args[0] && !args[0].startsWith("--") ? args[0] : (await up())?.site || "").replace(/\/$/, "");
if (!base) { console.log("FAIL: no staging site answers"); process.exit(1); }
const shots = arg("--shots", "");
if (shots) mkdirSync(shots, { recursive: true });
let bad = 0;
const check = (ok, what) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) bad++; return ok; };
setTimeout(() => { console.log("FAIL: timed out"); process.exit(1); }, 25 * 60_000).unref();

const man = (b) => fetch(b + "/fw/manifest.json").then((r) => r.json());
const [ml, ms] = [await man(LIVE), await man(base)];
const cart = (m, mod) => m.carts.find((c) => c.mod === mod);
const differ = ms.carts.filter((c) => c.repo && cart(ml, c.mod) && cart(ml, c.mod).v !== c.v).map((c) => c.mod);
const mod = arg("--app", differ[0] || "pqsafe");
const [cl, cs] = [cart(ml, mod), cart(ms, mod)];
if (!cl || !cs) { console.log(`FAIL: ${mod} isn't on both shelves`); process.exit(1); }
const same = cl.v === cs.v;
console.log(`${base}: ${cs.name} ${cs.version || ""} (${cs.v}); wedgie.dev: ${cl.version || ""} (${cl.v})${same ? ": the same, so no update to try" : ""}`);
console.log(`firmware: staging ${ms.version}, wedgie.dev ${ml.version}`);
if (differ.length > 1) console.log(`also different on staging: ${differ.filter((m) => m !== mod).join(", ")} (run again with --app)`);

const cache = join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
const shell = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()[0];
const exe = `${cache}/${shell}/${process.platform === "linux" ? "chrome-headless-shell-linux64" : "chrome-headless-shell-mac-arm64"}/chrome-headless-shell`;
const profile = join(tmpdir(), `wedgie-stageprobe-${process.pid}`);   // a new wedgie every run
const ctx = await chromium.launchPersistentContext(profile, { executablePath: exe, viewport: { width: 1200, height: 1000 } });
process.on("exit", () => { try { rmSync(profile, { recursive: true, force: true }); } catch {} });

// The staging site's firmware, apps and new-wedgie image answered by wedgie.dev's while `asLive` (the page is still
// staging's): that is "a wedgie as wedgie.dev left it", and later "back on wedgie.dev's version".
let asLive = true;
const swap = async (route) => {
  if (!asLive) return route.continue();
  const u = new URL(route.request().url());
  try { await route.fulfill({ response: await route.fetch({ url: LIVE + u.pathname + u.search }) }); } catch { await route.abort(); }
};
await ctx.route(base + "/fw/**", swap);
await ctx.route(base + "/virtual/wedgie-fs.img.gz*", swap);

const emu = ctx.pages()[0] || (await ctx.newPage());
emu.on("pageerror", (e) => console.log("virtual wedgie error:", e.message));
await emu.goto(base + "/virtual?no3d");
await emu.waitForFunction(() => /% of real/.test(document.getElementById("emu-status")?.textContent || ""), null, { timeout: 180000 });
const id = await emu.evaluate(() => window.wedgie?.id);
check(!!id, `a new virtual wedgie is up on ${base} (${id})`);
const shot = async (name) => { if (shots) writeFileSync(join(shots, name + ".png"), Buffer.from((await emu.evaluate(() => window.wedgie.screen())).split(",")[1], "base64")); };

const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("page error:", e.message));
const slot = `#d-shelf .cart-slot[data-mod="${mod}"]`;
const state = () => page.evaluate((s) => document.querySelector(s + " .cart-state")?.textContent || "", slot);
const open = async () => {
  // the list, which opens its one wedgie: /connect/<ID> opened cold in a new browser says "isn't plugged in"
  await page.goto(`${base}/connect`);
  // the shelf, or the firmware button alone: a wedgie that is behind shows only that (style.css .need-fw)
  await page.waitForFunction((s) => { const c = document.querySelector(s + " button.cart"); return !!document.querySelector("#d-fw [data-fw].btn-pulse") || (!!c && c.offsetParent !== null); }, slot, { timeout: 120000 }).catch(async (e) => {
    if (shots) await page.screenshot({ path: join(shots, "no-shelf.png") });
    console.log(`FAIL: ${page.url()} never showed the shelf or a firmware update. It says: ${(await page.evaluate(() => document.querySelector("main")?.innerText || "")).replace(/\s+/g, " ").slice(0, 400)}`);
    process.exit(1);
  });
};
/** Green on the wedgie while it asks, until the page's job is over. Only while the job hasn't moved (asking()):
 *  the yes is grey while the signature is checked and a press then counts for nothing, and a press after the
 *  files start would answer the app's own first question (PQ Safe Signer: "make a key"). */
const yesUntil = async (done, asking, what, ms = 8 * 60_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await done().catch(() => false)) return true;
    if (await asking().catch(() => false)) await emu.evaluate(() => window.wedgie.press("A", 250));
    await page.waitForTimeout(2500);
  }
  await shot("stuck");
  console.log(`  stuck at ${what}: the page says "${(await page.evaluate(() => document.querySelector("#d-job-t")?.textContent || document.querySelector("#d-carts-note")?.textContent || "")).slice(0, 160)}"`);
  return false;
};
const cartAsking = () => page.evaluate((s) => { const b = document.querySelector(s + " button.cart"); return !!b && b.classList.contains("busy") && !(parseFloat(b.style.getPropertyValue("--p")) > 0); }, slot);
// (the firmware path has not run yet: staging has never had another firmware than wedgie.dev)
const fwAsking = () => page.evaluate(() => /green button/.test(document.querySelector("#d-job-w")?.textContent || ""));
/** The firmware first, when the page asks for it (apps can't go on a wedgie that is behind). */
const firmware = async (label) => {
  const need = await page.evaluate(() => !!document.querySelector("#d-fw [data-fw].btn-pulse"));
  if (!need) return;
  await page.click("#d-fw [data-fw]");
  check(await yesUntil(() => page.evaluate(() => { const b = document.querySelector("#d-fw [data-fw]"); return !!b && !b.classList.contains("btn-pulse") && !b.disabled; }), fwAsking, "the firmware update"), `${label}: the firmware went on`);
  await page.waitForSelector(slot + " button.cart", { timeout: 180000 }).catch(() => check(false, `${label}: the shelf is back after the firmware`));
};
/** Put on the version the site answers with now. how: the cartridge itself, or its Update / Replace button. */
const put = async (label, how, want) => {
  await open();
  await firmware(label);
  if (how === "cart") await page.click(slot + " button.cart");
  else {
    const b = slot + ' [data-cart="update"]';
    await page.waitForFunction((s) => { const e = document.querySelector(s); return e && !e.hidden && !e.disabled; }, b, { timeout: 60000 }).catch(() => {});
    const text = await page.evaluate((s) => { const e = document.querySelector(s); return e && !e.hidden ? e.textContent : ""; }, b);
    if (!check(text === how, `${label}: the page offers "${how}"${text === how ? "" : ` (it shows "${text || "nothing"}", state "${await state()}")`}`)) return false;
    await page.click(b);
  }
  const ok = await yesUntil(async () => /running|on it/.test(await state()), cartAsking, label);
  check(ok, `${label}: a yes on the wedgie, and it runs ${want.name} ${want.version || ""} (${want.v})`);
  await shot(label.replace(/\W+/g, "-"));
  return (await runs(label, want)) && ok;
};
/** The wedgie's own word, read back by a page opened again: it has this very version (not "update", not "other
 *  version") and the app is running, not only on it. */
const runs = async (label, want) => {
  await open();
  await page.waitForFunction((s) => /running/.test(document.querySelector(s + " .cart-state")?.textContent || ""), slot, { timeout: 120000 }).catch(() => {});
  const st = await state();
  return check(/running/.test(st), `${label}: read back, ${want.name} (${want.v}) is running${/running/.test(st) ? "" : ` (the page says "${st || "nothing"}")`}`);
};

// 1. as wedgie.dev left it
await put("wedgie.dev's version", "cart", cl);
// 2. the staging site's own
asLive = false;
const fwAhead = ms.version !== ml.version;
if (same) {
  await open();
  await firmware("staging's firmware");   // the firmware alone can differ
  await runs(`staging has the same ${cs.name}, nothing to update`, cs);
} else await put("staging's version", "Update", cs);
// 3. and back. Not with staging's firmware on it: a wedgie never takes older firmware, so there is no way back
// until wedgie.dev has that version (docs/STAGE.md).
if (fwAhead) console.log(`not going back: the wedgie now has firmware ${ms.version}, wedgie.dev has ${ml.version}. One way, as on a real wedgie`);
else if (!same) {
  asLive = true;
  await put("back to wedgie.dev's", "Replace", cl);
}
const broke = await emu.evaluate(() => document.getElementById("emu-status")?.textContent || "");
check(!/Broke/.test(broke), "the virtual wedgie never broke");
await ctx.close();
console.log(bad ? `FAIL: ${bad}` : "OK");
process.exit(bad ? 1 : 0);
