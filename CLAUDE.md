# wedgie-dev

The website (wedgie.dev) and the wedgie firmware. Overview: `README.md`. Read `EXPECTATIONS.md` first.
Push to main = deploy (Vercel). **Ship first, test after** (Austin, 10-27), for the site, firmware and apps alike:
push, then in the background `node tools/loadprobe.mjs` (site: every page on a phone, a firmware update from a
background tab) or `node tools/sign.mjs --gate-only` (firmware/apps). A FAIL means it's live: patch it now.

**Big changes go to staging first** (Austin, 12-12: "not push to production raw dog any more"): stage.wedgie.dev, the
`stage` branch in its own worktree, deployed by hand (`node tools/stage.mjs deploy`), apps signed with
`node tools/sign.mjs --stage`. **`stage` is never merged to `main` without Austin's word**; `main` is merged into
`stage`. Small fixes still go straight to `main`. What counts as big, the switch (`isStage()`), the checks: `docs/STAGE.md`.

**Clear signing:** read `../clear-descriptors/MAP.md` first (all the repos, the marks). A call no one can read gets a descriptor, never new code.
**wedgie.dev/clear goes stale** with every Safe Signer release and every new clear-signing data tag: the gate fails (`test_docs`) until you redo it: `python3 -u tools/clear_gallery.py refresh ~/.wedgie-clear` in the background (minutes for new data, hours for new app code or firmware; keep that folder), then commit `public/clear/screens` and push. `docs/CLEAR-GALLERY.md`.

## Docs that must stay true

- `public/skill.md` (the index) + `usb.md`, `build.md`, `safe.md`, `shop.md`, `virtual.md`, `security.md`, `code.md`,
  `trustm.md`: for outside agents (also `public/llms.txt`). Edit any time. The drive carries a frozen copy
  (`tools/drive_SKILL.md`); at a firmware release `tools/drive.py --refresh`. `tools/test_docs.py` checks them.
- App rules: `src/apps/appjson.mjs`, `folder_app` in `public/wedgie.py`, `public/code.md`. Keep in step.
- Style: `docs/STYLE.md`, enforced by `tools/test_style.py`. Apps: `docs/APPS.md`. Memory: `docs/PLAN-MEMORY.md`.
- Clear signing (ERC-7730 wire format, used by Safe Signer) and its next steps: `wire/README.md`.
  Our own descriptors live in clawdbotatg/clear-descriptors (a checkout beside this repo), never here; write them
  there, then PR them to the EF registry.

## Battery test (wedgie.dev/batt)

Ours, not linked anywhere. Puts a special firmware on a wedgie (BOOTSEL, like /reset): `public/device/batt.py`, one file,
plain MicroPython, no wedgie firmware. It never sleeps, burns all the power it can (backlight, screen pushed non-stop, both
cores, 250 MHz), shows the battery and logs it to `batt.csv` every 30 s. The page (`src/pages/batt.ts`) reads the log back
and draws each run. Test: `node tools/battchip.mjs --shots <dir>` (virtual chip, ~45 min; one core, so not the load). Back to a wedgie: /reset.
**"Look at the battery log":** `uv run -q --with pyserial python3 tools/battlog.py` reads it off the plugged-in board, keeps it in
`~/wedgie-batt/` and prints every run (minutes to 3300/3000/2800 mV). Only the full-to-flat runs compare.

## The atomic wedgie (wedgie.dev/atomic)

**Hidden for now (Austin, 11-20: the battery may charge too fast).** `ATOMIC_ON = false` in `src/shop/catalog.ts`: no
/atomic page, nothing on the front page, not on /order, the server refuses it. All the code is kept. Bring it back: set
it `true`, `git revert 15f5a6bf` (the public docs, the sitemap, loadprobe's page), push.
**Why it's too fast (12-16):** the RP2040-Plus charges at 1 A (its ETA6096, R16 = 160k on Waveshare's schematic) and the cell
is 100 mAh: 10x the cell an hour, where a LiPo wants 0.5x to 1x. A new resistor can't fix it: that chip pre-charges a flat
cell at 200 mA and stops at 130 mA whatever the resistor. Nothing cuts the cell off low either (the log: ~2300 mV every run).

A wedgie with a battery inside: Waveshare RP2040-Plus, a 601120 LiPo, the red base, a RESET plunger. Shop items `atomic`
and `atomickit` ($10 more, own stock, shared surge, US only: `src/shop/catalog.ts`). The picture: `src/ui/atomic.ts`.
**Words (Austin, 11-19):** it plays unplugged and it's air-gapped (no Wi-Fi, no Bluetooth). It can't sign unplugged:
never "sign anywhere", never a signing screen in its picture. "Plug it in to sign."

## Accounts

X [@wedgiedev](https://x.com/wedgiedev) (log in with Google), Gmail wedgie@buidlguidl.com, ENS wedgie.eth,
Cloudflare (log in with Google; API token in `.env`; unused: Workers can't reach sites on Cloudflare). The TLS relay: `relay/`.
Passwords: `.env` here and `~/.wedgie-credentials.env`. Never in git. New account: add to both.
The inbox: `python3 tools/mail.py list|read|send` (Gmail app password). Google 2-Step code: `python3 ~/.wedgie-totp.py`.

## Firmware rules

1. **Bump `VERSION`** in `firmware/wedgie.py` when the core changes.
2. **Compiled:** core files ship as `.mpy` (`tools/mpy.py`). Change the .py, rebuild, commit both.
3. **RAM is tight** (~190 KB, 16-color screen). The emulator can't catch memory bugs. Before shipping:
   `tools/chipprobe.mjs` and a real board. No `+=` growing strings; USB only through `wedgie.lines()`
   (`tools/test_memory.py`).
4. **New screen or question:** draw over the app, save nothing, a no reboots, rare code in its own file.
5. **Slow?** List every step click to screen, fix them all in one release.
6. **USB drops ~1 s after power-up** (the drive re-enumerates). Find a wedgie by ID, retry opens, never
   soft-reset just to restart the app. Details: `firmware/boot.py`.
7. **Locked:** a host gets the REPL only after a real A press (`slot.let_in`). Never add a way around it.
8. **Busy = the boot logo + bar** (`ui.progress`), one look (`firmware/ui.py`). Never "working...".
9. **Apps live in their own repos** (`clawdbotatg/wedgie-*`). Shelf: `node tools/community.mjs add|update`,
   `node tools/sign.mjs`, commit.
10. **Saves** (`/saves/<app>/`) are never touched by an install or update.
11. Nothing touches `navigator.serial` until the user tapped Connect (Mac Bluetooth prompt).
12. The page never drives a wedgie by default. Everything is MIT.

## The shop (/order)

Never holds an address it can read. The browser seals it (`src/shop/seal.ts`) to omen's key (`OMEN_KEY`,
committed; private half only on omen, `wedgie-shipping/orders.py`). `api/` (Vercel + Neon) keeps only the
sealed text and wipes it when USPS says delivered (60 days at most after it ships). Stripe gets no address. Never log a request body in `api/`.
Email (`api/_mail.ts`, from wedgie@buidlguidl.com): stored only as a keyed hash (sign in by emailed link, `api/login.ts`) and
locked till it ships (paid + shipped mails). Test: `node tools/mailprobe.mjs`.
USDC: each order has its own deposit address; any amount counts. Never change the contract codes.
All of it: `docs/SHOP.md`. Private (EIN, Stripe, keys): `PRIVATE-SHOP.md`, local only, never commit.
Prices: `src/shop/catalog.ts`. Test: `ORDERS_PY=<wedgie-shipping>/orders.py node tools/shopprobe.mjs`.

## Run / check

```
npm run dev                                   # localhost:5173
npm run build && npx vite preview --port 4173
node tools/sign.mjs                           # sign (Touch ID at once); push; then in the background:
node tools/sign.mjs --gate-only               # the gate, ~13 min. FAIL = the release is live: patch it now
node tools/chipprobe.mjs                      # virtual RP2040, real heap
python3 tools/boardprobe.py buttons           # real board
node tools/safechip.mjs                       # Safe signer app on a virtual RP2040
```

Other probes: `ls tools/`.

**Virtual wedgie** (real firmware, fake Trust M, no hardware): `node tools/emu.mjs` and its curl API, or
wedgie.dev/virtual. Test installs, screens, buttons and signing on it before shipping: `docs/EMU.md`.
The full rig (Austin's browser, the Safe, a dapp over WalletConnect): skill `virtual-wedgie`.
Austin's screenshots of the virtual wedgie go in `screenshots/` (gitignored). "The screenshots from the simulator" = that folder; newest first (`ls -t`).
