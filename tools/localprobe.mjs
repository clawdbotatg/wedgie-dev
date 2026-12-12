// Any commit, on your own computer, with a wedgie (Austin 12-12: "someone can pick any old version and bring that
// up locally and use it too"). Against a local copy that is already serving (README, "Run it yourself"): a new
// virtual wedgie takes that copy's own signed firmware, then each signer on its shelf (Safe Signer, PQ Safe Signer,
// SLH-DSA Safe Signer: whichever that commit has) goes on with a yes, and each signer's page loads. Nothing comes
// from wedgie.dev: any request that leaves the computer for it fails the run. It doesn't sign.
//   git worktree add /tmp/old <commit> && cd /tmp/old && npm ci && npm run build
//   SHOP_DATABASE_URL_DEV=pglite npx vite preview --port 4173 &
//   node tools/localprobe.mjs http://localhost:4173        (this file, from any newer checkout)
import { chromium } from "playwright-core";
import { readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const base = (process.argv[2] || "http://localhost:4173").replace(/\/$/, "");
const SIGNERS = { safe: "/safe", pqsafe: "/pqsafe", slhdsasafe: "/slhdsasafe" };
let bad = 0;
const check = (ok, what) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) bad++; return ok; };
setTimeout(() => { console.log("FAIL: timed out"); process.exit(1); }, 25 * 60_000).unref();
const m = await fetch(base + "/fw/manifest.json").then((r) => r.json());
const mods = Object.keys(SIGNERS).filter((k) => m.carts.some((c) => c.mod === k));
console.log(`${base}: firmware ${m.version}${m.signed ? ", signed" : ", NOT signed"}; signers: ${mods.map((k) => { const c = m.carts.find((x) => x.mod === k); return `${c.name} ${c.version || ""}`; }).join(", ")}`);
check(m.signed, "its firmware and apps are the ones that were signed at that commit");

const cache = join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
const shell = readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()[0];
const exe = `${cache}/${shell}/${process.platform === "linux" ? "chrome-headless-shell-linux64" : "chrome-headless-shell-mac-arm64"}/chrome-headless-shell`;
const profile = join(tmpdir(), `wedgie-localprobe-${process.pid}`);
const ctx = await chromium.launchPersistentContext(profile, { executablePath: exe, viewport: { width: 1200, height: 1000 } });
process.on("exit", () => { try { rmSync(profile, { recursive: true, force: true }); } catch {} });
const out = new Set();
await ctx.route(/^https?:\/\/([a-z]+\.)?wedgie\.dev\//, (r) => { out.add(new URL(r.request().url()).host + new URL(r.request().url()).pathname); return r.abort(); });

const emu = ctx.pages()[0] || (await ctx.newPage());
await emu.goto(base + "/virtual?no3d");
await emu.waitForFunction(() => /% of real/.test(document.getElementById("emu-status")?.textContent || ""), null, { timeout: 180000 });
check(true, `a new virtual wedgie is up (${await emu.evaluate(() => window.wedgie?.id)})`);
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", (e) => errs.push(e.message));
for (const mod of mods) {
  const c = m.carts.find((x) => x.mod === mod), slot = `#d-shelf .cart-slot[data-mod="${mod}"]`;
  const state = () => page.evaluate((s) => document.querySelector(s + " .cart-state")?.textContent || "", slot);
  await page.goto(base + "/connect");
  if (!check(await page.waitForSelector(slot + " button.cart:not([disabled])", { timeout: 180000 }).then(() => true, () => false), `${c.name}: on the local shelf`)) continue;
  await page.click(slot + " button.cart");
  const end = Date.now() + 8 * 60_000;
  let on = false;
  while (Date.now() < end && !(on = /running|on it/.test(await state().catch(() => "")))) {
    // green only while the wedgie asks (the job hasn't moved): later it would answer the app's own first question
    const asking = await page.evaluate((s) => { const b = document.querySelector(s + " button.cart"); return !!b && b.classList.contains("busy") && !(parseFloat(b.style.getPropertyValue("--p")) > 0); }, slot).catch(() => false);
    if (asking) await emu.evaluate(() => window.wedgie.press("A", 250));
    await page.waitForTimeout(2500);
  }
  // running, not only on it
  await page.waitForFunction((s) => /running/.test(document.querySelector(s + " .cart-state")?.textContent || ""), slot, { timeout: 120000 }).catch(() => {});
  const st = await state().catch(() => "");
  check(on && /running/.test(st), `${c.name} ${c.version || ""}: a yes on the wedgie, and it runs it${/running/.test(st) ? "" : ` (the page says "${st || "nothing"}")`}`);
  const p2 = await ctx.newPage(), e2 = [];
  p2.on("pageerror", (e) => e2.push(e.message));
  await p2.goto(base + SIGNERS[mod], { waitUntil: "load" });
  await p2.waitForTimeout(4000);
  const text = await p2.evaluate(() => document.querySelector("main")?.innerText || "");
  check(!e2.length && text.length > 40 && !/did not load/i.test(text), `${SIGNERS[mod]} loads${e2.length ? ": " + e2[0] : ""}`);
  await p2.close();
}
check(!errs.length, `no page errors${errs.length ? ": " + errs[0] : ""}`);
check(!out.size, `nothing was asked of wedgie.dev${out.size ? ": " + [...out].slice(0, 6).join(", ") : ""}`);
check(!/Broke/.test(await emu.evaluate(() => document.getElementById("emu-status")?.textContent || "")), "the virtual wedgie never broke");
await ctx.close();
console.log(bad ? `FAIL: ${bad}` : "OK");
process.exit(bad ? 1 : 0);
