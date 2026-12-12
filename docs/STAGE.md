# Staging: try it before it's live

Austin, 12-12: "stage big changes there and not push to production raw dog any more". The plan this came from:
`docs/PLAN-STAGING.md`.

| | Staging | Live |
|---|---|---|
| Address | https://stage.wedgie.dev (and https://wedgie-stage.vercel.app) | https://wedgie.dev |
| Branch | `stage` | `main` |
| Vercel project | `wedgie-stage`, no GitHub link | `wedgie-dev` |
| Deploys | by hand: `node tools/stage.mjs deploy` | on a push to `main` |
| Apps | the `stage` branch's shelf, signed with `--stage` | `main`'s shelf |

A push to `stage` deploys nothing. `tools/stage.mjs` knows only the staging project: it can't deploy wedgie.dev.
**`stage` is never merged to `main` without Austin's word.** `main` is merged into `stage`.

## What goes through staging

- **Big changes:** a new page or flow, anything that moves money or keys, a new app version that changes what a
  wedgie signs or shows, a new contract or network, the shop's server. If you would want Austin to try it before
  everyone gets it, it is big.
- **Small changes** (words, a style fix, a bug with an obvious fix) still go straight to `main`, as before.

## How to use it

Work in the stage worktree, never by switching the shared checkout off `main`:

```
git worktree add .claude/worktrees/stage stage     # once (then: ln -s ../../../node_modules there)
node tools/stage.mjs                 # what is on stage, against the branch and against wedgie.dev
node tools/stage.mjs merge           # bring main in first (main's signed files win; then sign again)
...the change, committed and pushed to stage...
node tools/stage.mjs deploy          # it goes on stage.wedgie.dev; then the checks below
```

After a deploy, in the background: `node tools/loadprobe.mjs https://stage.wedgie.dev` (every page on a phone) and,
for an app or firmware change, `node tools/stageprobe.mjs` (the update, below). Austin tries it there. On his word:
merge `stage` into `main`, sign again on `main` (`node tools/sign.mjs`: the serial goes up), push. That is the live
deploy, with the usual checks after.

## The one switch

`isStage()` in `src/stage.ts`: true on the staging site's name (and on this computer with `?stage` or
`VITE_STAGE=1 npm run dev`), false on wedgie.dev always. Something that must not show on wedgie.dev yet, even
after its code is merged, goes behind it. The server's side is `STAGE` in `api/_shop.ts` (the staging project sets
`WEDGIE_STAGE=1`).

Today the switch does this, and nothing else:

- A red **Staging** tag by the name and one line under the header, on every page. The tab says stage.wedgie.dev.
- **No shop.** /order, /orders, /signin, /claim and /telegram go to wedgie.dev. The shop's server routes answer 404.
  Staging has no Stripe key, no mail, no Telegram bot, no admin token.
- No analytics, and search engines are told to stay out.

The post-quantum pages are on both sites today, the same. See "Open" below.

## What is the same as live, what is not

- **Your wedgie: the same.** A real wedgie, its real chip key and its real Safes work on staging. Real money.
- **What the browser remembers: not shared.** Staging is its own site to the browser: allow the wedgie once more,
  and your saved Safes list starts empty (they are read back from the wedgie and the chain).
- **A virtual wedgie: its own.** It lives in the browser, per site. stage.wedgie.dev/virtual is a different wedgie
  from wedgie.dev/virtual. It starts with the stage branch's firmware and runs the stage branch's apps.
- **Its own database** (the Neon dev branch): rate limits, the Safe cache, counts, bug reports.
- **Its own Alchemy key** (clawd's general one). It has Ethereum and Base only: the other networks' reads fail on
  staging until they are turned on for that key.
- **Shared with live:** the Safe API key, and `PRICE_KEY` (the Price app pins its public half, so it has to be).
- **Not on staging:** the plain-words explainer (`/api/explain`: no key), mail, the shop.
- **The relay and the simulator** (relay.wedgie.dev, sim.wedgie.dev) are live's. The relay takes wedgie.dev pages
  only: a wedgie app's own TLS is not tried on staging.

## The apps and the firmware: a staging lane

A wedgie installs only what a release key signed. So a staging version of an app is signed too, on the `stage`
branch, and only the staging site offers it:

```
node tools/community.mjs add clawdbotatg/wedgie-pqsafe@stage    # the app repo's stage branch, pinned by commit
git diff community/                                             # read it: this runs on real wedgies
node tools/sign.mjs --stage                                     # Touch ID
```

- **`--stage` signs with the serial wedgie.dev has now, never one more.** A wedgie refuses a list with a lower
  serial than the last it took, and takes an equal one. So a wedgie that took the staging version can always go
  back to wedgie.dev's, and a staging list stops working on a wedgie once it takes a newer release from wedgie.dev.
  `sign.mjs` refuses a plain signing on `stage` and `--stage` anywhere else; `stage.mjs deploy` refuses a serial
  above live's.
- **After wedgie.dev signs again, staging is behind:** a wedgie updated on wedgie.dev refuses staging's list
  ("an older signed list"). `node tools/stage.mjs` says so. Merge `main`, sign with `--stage` again, deploy.
- **Going back:** on wedgie.dev/connect the app shows "Replace" (a version wedgie.dev doesn't know). It puts
  wedgie.dev's version on. Saves are not touched.
- **A staging signature is a real signature.** Any wedgie takes that list from any computer while its serial
  holds. Sign on staging only what you would let a wedgie run.
- **A firmware (core) change on staging is one way** for the wedgie that takes it: a wedgie refuses firmware
  older than its own, so it can't go back until wedgie.dev has that version. Use a spare wedgie, or the virtual
  one. Never /reset to go back: it wipes saves, and for an app that keeps a key there, that is the key.
- **Memory:** a staging build is checked on a real wedgie, not only the virtual one (EXPECTATIONS 2).
- **The app repos** (wedgie-pqsafe, wedgie-pq) have a `stage` branch too, with the same rule: never merged to their
  default branch (`main`; wedgie-pq's is `master`) without Austin's word.

## Three signers, three places

Safe Signer (/safe), PQ Safe Signer (/pqsafe, and /pqsafe13 for version 13's keys) and SLH-DSA Safe Signer
(/slhdsasafe) are all on wedgie.dev and all on staging (Austin, 12-12: "All three of those should exist both on
stage and in production"). Nothing comes down from wedgie.dev because staging exists.

And any commit runs on your own computer (Austin, 12-12: "someone can pick any old version and bring that up
locally and use it too"): README, "Run it yourself". A clone at that commit has the signed firmware, the signed
apps and the pages of that day. `node tools/localprobe.mjs <local url>` checks it: a new virtual wedgie takes
each signer from the local copy, and nothing is asked of wedgie.dev.

- Tried 12-12 on a commit from 12-05 (firmware 0.3.91, Safe Signer 76, PQ Safe Signer 7): passes.
- A real wedgie that is ahead of that commit refuses it (older firmware, an older signed list). Use a spare
  wedgie or the virtual one. Never /reset the wedgie that holds your money to get there: it wipes the saves, and
  PQ Safe Signer keeps part of its key in them. Not tried on a real board.
- Reading a Safe on a local copy needs your own key: `ALCHEMY_API_KEY=<key> npm run dev` (an old commit doesn't
  read it from `.env`). Signing on a local copy: not tried.
- A commit builds with the packages of its own day (`npm ci`). The run on 12-12 used today's.

## The checks

| | |
|---|---|
| `node tools/stage.mjs` | The branch against main, the two signed serials, the apps that differ, which commit is up. |
| `node tools/loadprobe.mjs https://stage.wedgie.dev` | Every page loads on a phone. |
| `node tools/stageprobe.mjs` | The update, as a person does it, on a new virtual wedgie: wedgie.dev's version of the app, then staging's (Update, a yes), then back to wedgie.dev's (Replace). It doesn't sign. |
| `node tools/localprobe.mjs <local url>` | A commit served on your own computer: a new virtual wedgie takes each signer from it, each signer's page loads, nothing is asked of wedgie.dev. |
| `node tools/pq-out-check.mjs` | Every shared contract /pqsafe needs has the code we expect and is verified on Etherscan, on every network the page lists. Run before staging offers a new build, and again before it moves to wedgie.dev. |
| `node tools/pqreal.mjs`, `tools/pqchip.mjs` | The staged app signs, on a virtual chip with a real heap (they read the branch's shelf copy). |

Austin's rules for a rollout (12-12): every shared contract is out on every network and verified, from our wallet,
before the site offers it, so no user pays for it. Each new build is rolled out on staging as a real update, even a
small one. An update is a notice, one button and the signatures it needs: never a new wallet, never moving money by
hand. And one real, small send with a real wedgie on staging before anything moves to wedgie.dev.

## DNS

wedgie.dev's DNS is at AWS Route 53, not Vercel. stage needs one record there:
`stage  A  76.76.21.21` (what Vercel asks for; `stage  CNAME  cname.vercel-dns.com` also works).
Added 12-12 (the A record): stage.wedgie.dev answers, with Vercel's certificate.

## Tried, and not

- 12-12: the first deploy. All 23 pages load on a phone. The shop is off, analytics are off, `/api/rpc` reads
  Ethereum and Base with staging's own key. wedgie.dev's front page was byte for byte the same before and after.
- 12-12: `pq-out-check` passes for today's build (the verifier and SphincsSafeFactory, Ethereum and Base).
- Not yet: a real wedgie on staging. Real money on staging. A staging app version (nothing differs from wedgie.dev
  yet, so `--stage` has never signed and the update has never been offered).

## Answered, and open

- **The three signers stay on wedgie.dev and on staging** (Austin, 12-12). wedgie.dev keeps what it has until a
  staged version is moved over.
- **A staging wedgie:** Austin sets one up (12-12). That board lives on staging's versions; firmware changes on
  staging are tried on it and on the virtual one only.
- **Not on `main` yet** (Austin, 12-12: "I don't really wanna merge to production yet until we're solid on the
  plan"). All of this is on the `stage` branch only. Until it is merged, sessions on `main` don't see the rule.

Open:

1. Merge this to `main`, on Austin's word.
3. A signature after the update inside `stageprobe` (it stops at "the wedgie runs it"). Its Update, Replace and
   firmware steps have never run: nothing has differed from wedgie.dev yet.
4. First use. It was to be `docs/PLAN-PQ-BUILD-2.md`; that is on hold for `docs/PLAN-PQ-MOVE-ONCE.md` (Austin
   12-12: "Is there any way to do this where we only move once?"), which is a plan, not yet a go.
5. Found on the way: /connect/<ID> opened cold in a new browser says the virtual wedgie "isn't plugged in"; /connect
   (the list) finds it. On wedgie.dev too.
