# Plan: move the post-quantum wedgie to leanSPHINCS build 2

Written 2026-12-12 by the Instant Wallet session, for the wedgie session. Austin: "we can update wedgie from that
repo, right, not us doing it? you write a plan and put it in their repo."

**On hold (12-12).** Austin wants the wedgie to move once and never again: `docs/PLAN-PQ-MOVE-ONCE.md`. If he says go
there, this plan is not done for the wedgie.

**This goes out through staging first: `docs/PLAN-STAGING.md`.** Nothing here lands on wedgie.dev or on every
wedgie until Austin moves it over.

## What changed

The Ethereum Foundation changed their verifier once since we pinned it. Commit `28e21de` (their PR #67): a
signature whose WOTS+C digits don't add up to 340 is now turned down before the chains are walked. Same answers
as before, less gas for a bad signature. Nothing else in `evm/src/LeanSphincs.sol` changed between `1758c48` and
`a6d1db6` (read 12-12).

| | build 1 (the wedgie today) | build 2 |
|---|---|---|
| `ethereum/lean-sphincs` commit | `1758c48` | `28e21de` |
| The verifier (deterministic deployer, salt 0) | `0x141120F50842B1334d7237d300cc5Dd003eA28cD` | `0x6B7E6C45BB2236fA469658c2bFF980841BE4a5Ec` |
| keccak256 of the creation code | `0x19110b7a…5d90` | `0x44c752c4…0a25` (11,561 bytes) |
| keccak256 of the code on chain | | `0xf8d8fcc5…29a8` |
| On | Ethereum, Base | Ethereum, Base, Gnosis, Optimism, Arbitrum |

Build 2 is already out. We put it on all five networks on 12-12 and verified it on Etherscan and Sourcify on each.
**Nothing to deploy for the verifier, and no user pays for it.** Settings to rebuild it: their own
(`forge build` in `evm/`, solc 0.8.39, via-ir, 1,000,000 runs, cancun). The bytes are also in
`instant-wallet` branch `pq`: `packages/foundry/contracts/pq/LeanSphincsCode2.sol`.

Instant Wallet (branch `pq`, pq.instantwallet.io) is on build 2 since commit `e00f1ad`.

## The hard part: the wedgie's address changes

The verifier's address is a constructor argument of `LeanKey`. So a new verifier gives a new `LeanKey` address,
so a new `BothSigner` address. **That is the address on the wedgie's screen**, and the one that owns its Safes.

- The keys don't change. Same chip key, same leanSPHINCS key, same signatures.
- A Safe owned by the build 1 address stays owned by it until someone swaps the owner.
- The post-quantum key signs a hash tied to the `BothSigner` address (`slhHash`). So a wedgie that only knows its
  build 2 address can't sign for a Safe still owned by its build 1 address.

So the wedgie has to know both addresses for a while, and each Safe needs one owner swap.

## Decide first (ask Austin if the repo doesn't already say)

1. **Which address is on the home screen after the update?** Our guess: the build 2 one, with the old one still
   signed for. EXPECTATIONS in instant-wallet says a wedgie is always shown as its own screen address.
2. **Who does the swap?** In Instant Wallet a passkey wallet does it itself: a red 1 on the gear, Update, two
   Face IDs (`swapOwner(old, new)` plus a check that the new owner can sign, in one batch). For a wedgie's own
   Safe on wedgie.dev/pqsafe the same shape would be: one transaction, signed by the old address, that swaps in
   the new one and proves the new one signs.

## To do

1. [ ] **wedgie-pq:** add build 2's creation code beside `contracts/src/LeanSphincsCode.sol` (keep build 1: old
   Safes use it). Pin both hashes and both addresses in `Pin.t.sol` / `AuditCheck.t.sol`. A test: one signature
   passes on both builds; a bad digit sum fails on both.
2. [ ] **wedgie-pq:** `SphincsSafeFactory` names its verifier, so a build 2 factory is a new address. Deploy it on
   every network the site lists, from our own wallet, and verify it on Etherscan and Sourcify **before** the site
   offers it. Austin, 12-12: "we should deploy and verify everything first - NOT put the costs on the first user".
   How to verify with no key to ask for: the `verify-contracts` skill in the library, or `docs/VERIFY.md` in
   instant-wallet (branch `pq`).
3. [ ] **wedgie-pqsafe:** `pqsafe_addr.py` `VERIFIER` becomes a list of builds. Work out and keep the address for
   each. Sign for a Safe by the address that owns it. Check memory on a real wedgie (`--frag`): this adds one more
   address to work out, once per key.
4. [ ] **wedgie-dev:** `src/safe/pqaddr.ts` the same: `VERIFIER` per build, `ownerAt` / `bothAt` take a build,
   newest by default. `tools/test_pqaddr.mjs` covers both.
5. [ ] **wedgie-dev:** the update itself on `/pqsafe`: a Safe owned by the old address gets one "Update" that swaps
   to the new one, both keys signing once. Test on a fork with a Safe made on build 1.
6. [ ] **wedgie-dev:** `src/pages/pq.ts` lists the contracts: add build 2's verifier and the new factory, keep the
   old ones under "before December 12".
7. [ ] **Tell the Instant Wallet session** when 3 and 4 are pushed. We then run our checks (below).

## What Instant Wallet already does

- It looks for a wedgie on every build: `pqWedgieAt` in `web/lib/safe/pq/lean.ts` tries each build's address
  against the wedgie's screen address, newest first. So a wedgie still on build 1 should keep working as a
  co-signer there. Not yet run with a real wedgie on build 1 and the wallet on build 2.
- Not built: swapping a wedgie co-signer's old address for its new one inside an Instant Wallet. If the wedgie's
  screen address changes, the wallet that has it as a signer needs that swap. Say when you have picked the answer
  to "Decide first" and we build it to match.

## Checks, ours, after your push

```
cd instant-wallet/web   # branch pq
npx tsx tools/pq-wedgie-check.mts <wedgie-dev>/src/safe     # the two sides work out the same addresses
node tools/pq-wedgie-e2e.mjs                                # a PQ wedgie signs in the wallet
npx tsx tools/pq-out-check.mts                              # build 2 is on every network, verified
```

Today the first one fails on its first line (the verifier: `0x6B7E…a5Ec` here, `0x1411…28cD` there). That is
expected until step 4. It reads `A.VERIFIER`, `A.ownerAt(pk)`, `A.bothAt(pk, c)` and `A.slhHash(...)` from
`pqaddr.ts`: keep those names giving the newest build, or tell us the new ones.
