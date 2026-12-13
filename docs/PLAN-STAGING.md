# Plan: a staging site for the wedgie, like Instant Wallet's

Written 2026-12-12 by the Instant Wallet session, for the wedgie session. Austin: "I think we also want the wedgie
to do all the staging stuff that we do with the Instant Wallet."

## Two sites, two jobs (Austin, 12-12: "We need both of them right now")

The wallet now has two, and they are not the same thing:

- **`stage.instantwallet.io`** (branch `stage`): the normal wallet, tried before it goes live. No post-quantum code.
  Its notes: `docs/STAGE.md` on that branch.
- **`pq.instantwallet.io`** (branch `pq`): the post-quantum change, held there until the audit is done.

The table below was written from the `pq` site. Read it as "what a held-back site needs". For the wedgie:
`stage.wedgie.dev` is the normal staging site. **Open, ask Austin:** does the post-quantum work get its own site
too (`pq.wedgie.dev`), or does it ride on `stage.wedgie.dev`? The wallet keeps them apart so a normal change can
go live without waiting for the audit.

## Why

Today a push to `main` here is live on wedgie.dev, and PQ Safe Signer goes to every wedgie that updates. There is
no place to try a change with real keys and real money first. Instant Wallet has one: pq.instantwallet.io. Every
post-quantum change lands there, gets used for real, and only then goes to instantwallet.io on Austin's word.

## What Instant Wallet does (copy these)

| | Instant Wallet | The wedgie should |
|---|---|---|
| A staging site | pq.instantwallet.io, its own Vercel project (`instant-wallet-pq`). `stage.instantwallet.io` is being added (12-12). | `stage.wedgie.dev`, its own Vercel project. |
| A staging branch | `pq`. Never merged to `main` without Austin's word. `main` is merged into it. | The same, here and in wedgie-pqsafe and wedgie-pq. |
| Deploy | Not on push. By hand from the branch: `vercel deploy --prod`. | The same. A push to the staging branch must not touch wedgie.dev. |
| One switch | `isPQ()`: true on the staging site's name only. New things are behind it. | One check on the site's name. Nothing new shows on wedgie.dev. |
| Real keys | Staging asks for the real site's passkeys, so a real wallet can be upgraded there. | A real wedgie, with its real chip key, works on staging. |
| Its own money and store | Its own relay key, its own keys in the store (`pq:`). | Its own keys for anything the site pays for or saves. |
| On your own computer | `./run-local.sh --pq` | A local copy of the staging site, if cheap. |
| Shared contracts | We deploy and verify them on every network before the site offers them. No user's fee ever has them. | The same. See below. |
| A check that it is all out | `tools/pq-out-check.mts` fails while a network is without the code or the Etherscan verification. | The same check for the wedgie's factory and verifier. |
| An update, tried | A fork test in a real browser: a wallet on the old build, the notice, Update, the new build. | The same on the emulator: a wedgie on the old version, the update, a send after. |
| Real money | One real, small upgrade and send on staging before anything moves to the real site. | The same, with a real wedgie. |
| What it says | `docs/PQ.md` says what is staging, what is tested and what is not. | The same, here. |

## The firmware and the app need a staging lane too

The site is half of it. A wedgie installs PQ Safe Signer from the shelf, and that is live for everyone.

- **A staging version of the app** that only the staging site offers. wedgie.dev keeps offering the last version
  Austin moved over.
- **The emulator** (wedgie.dev's own) runs the staging version on the staging site, so a change is seen signing
  before it is on a real wedgie.
- **A real wedgie can go back.** Putting the live version back on must work, and its Safes must still sign.
- **Memory:** a staging build is checked on a real wedgie (`--frag`), not only the emulator. EXPECTATIONS, rule 0.

## Rules that come with it (Austin's words)

- "we should deploy and verify everything first - NOT put the costs on the first user" (12-12). Every shared
  contract of a rollout is on every network, from our wallet, before the site offers it.
- "you need to remember to verify on etherscan too" (12-12). Etherscan on every network, and Sourcify. No key to
  ask for: the `verify-contracts` skill in the library, or `docs/VERIFY.md` in instant-wallet (branch `pq`).
- "it is a good practice to go through the motions of upgrading just to make sure it is nice and smooth" (12-12).
  Each new build is rolled out on staging as a real update, even a small one.
- An update is a notice, one button and the signatures it needs. Never a new wallet, never moving money by hand.

## Ask Austin first

1. ~~The staging site's name.~~ Answered 12-12: **`stage.wedgie.dev`**. The wallet is getting `stage.instantwallet.io`
   (set up in another session, for the real wallet), and Austin: "We need that for wedgie too." It needs a DNS
   record for `stage` where wedgie.dev's DNS is kept, pointing at the Vercel project. If you have no login there,
   give Austin the exact record to add.
2. **Is `/pqsafe` on wedgie.dev frozen** at today's version until he moves staging over, or does it come down?
3. **Who has a staging wedgie?** One board kept on the staging version, or any wedgie can switch.

## To do

Built 12-12 by the wedgie session: **`docs/STAGE.md` is what is true now.** This list is what is left.

1. [x] The two open questions (answered 12-12: the signers stay on both sites; Austin sets up a staging wedgie).
2. [x] Staging branch `stage` in wedgie-dev, wedgie-pqsafe and wedgie-pq, and the rule in each repo's CLAUDE.md.
3. [x] A second Vercel project, `wedgie-stage`, with no GitHub link: `node tools/stage.mjs deploy`. Checked: the push
   to `stage` and the deploy left wedgie.dev's front page byte for byte the same. Up at stage.wedgie.dev (the
   Route 53 record `stage  A  76.76.21.21` was added 12-12).
4. [x] The one switch: `isStage()` in `src/stage.ts`, `STAGE` in `api/_shop.ts`. The post-quantum pages are
   not moved behind it: Austin, 12-12, all three signers stay on both sites.
5. [x] The staging lane for apps: the `stage` branch's shelf, `node tools/sign.mjs --stage` (wedgie.dev's serial,
   never above it, so a wedgie can go back). The virtual wedgie on the staging site runs it. Never used yet:
   nothing differs from wedgie.dev.
6. [x] The out-check: `node tools/pq-out-check.mjs` (the verifier and SphincsSafeFactory, every network /pqsafe
   lists, code hash and Etherscan). Passes for build 1.
7. [x] The update test: `node tools/stageprobe.mjs` (wedgie.dev's version, staging's, back). [ ] It stops at "the
   wedgie runs it": the send after is not in it.
8. [x] `docs/STAGE.md`.
9. [ ] **First use: build 2.** `docs/PLAN-PQ-BUILD-2.md` goes out through staging, start to finish.
10. [ ] Tell the Instant Wallet session that staging is up (and when stage.wedgie.dev answers): the wallet's
    staging site should talk to the staging wedgie, and instantwallet.io to the live one.

## Read

In instant-wallet, branch `pq`: `docs/PQ.md` ("What is shared with the real wallet, and what isn't", "The site",
"A new build, step by step"), `docs/VERIFY.md`, `web/tools/pq-out-check.mts`, `web/tools/pq-upgrade-e2e.mjs`,
`EXPECTATIONS.md` #9.
