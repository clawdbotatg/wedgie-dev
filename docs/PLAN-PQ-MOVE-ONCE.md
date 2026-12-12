# Plan: the post-quantum wedgie moves once, then never again

Written 2026-12-12 by the wedgie session, for Austin and the Instant Wallet session. Austin, 12-12: "Is there
any way to do this where we only move once? And no matter what changes after this, it's still the same?"

**A plan only. No code changed. Nothing here is decided until Austin says so.**
It takes the place of `docs/PLAN-PQ-BUILD-2.md` for the wedgie (that plan is on hold). It goes out through
staging first: `docs/STAGE.md`.

## The problem

A post-quantum wedgie shows one address. That address owns its Safes. Today the address is worked out from
three things: the wedgie's two keys, and the address of the contract that checks post-quantum signatures
(the "checker", the Ethereum Foundation's leanSPHINCS verifier).

So every time the checker changes, the wedgie's address changes, and every Safe needs its owner swapped.
The Foundation already changed the checker once (build 2). It will happen again.

Nobody loses a Safe this way: the wedgie can keep signing for an old address. But every change is a chore for
every user, and a wedgie that has to remember a growing list of old addresses.

## The fix

One new owner contract. Its address is worked out from **the wedgie's two keys and nothing else**.

The checker is no longer part of the address. It is a setting inside the contract. The setting can be changed
by one thing only: a message signed by **both** of the wedgie's keys. No admin, no us, no one else.

- Next time the checker changes: one signature on the wedgie. Same address. No Safe is touched.
- The address is the same on every network, as today.

## What "never again" covers, and what it doesn't

Covers: any new checker, for as long as the contract stands.

Does not cover:
- **A new wedgie.** New keys, new address. Same as any wallet.
- **A fault in the new contract itself.** Then we would have to move again. This is why it gets reviewed before
  anyone's money is on it.
- **A checker that stops saying yes.** A change is signed by both keys and checked by the checkers in place now.
  If the checker in place turns down good signatures, the wedgie can't sign anything, and that includes the
  change. The Safe is then stuck. Today's contract has the same end (a checker that says no locks the Safe), so
  this is not new, but the new contract doesn't cure it. The Foundation's checker is code that can't change
  once it is on chain, so this takes a fault that was there from the start. A second way to change the checker
  (the chip key alone, after a long wait?) would cure it and would also be a way around the post-quantum key:
  one for the reviewer, question 6.

## What we give up

Today's owner contract has nothing that can change ("No storage, no owner, nothing to change"). The new one
has one thing that can change. That is a new way in: someone who gets both keys to sign a bad checker owns the
Safe. Someone who has both keys owns the Safe today too, so the line doesn't move, but the wedgie now has one
more thing it must never sign by mistake. See "The wedgie's side".

## The contract (wedgie-pq, a new file; the old contracts stay as they are)

- Made by the same deterministic deployer, salt 0. Constructor: the chip key (x, y) and the post-quantum key
  (P, root). Nothing else.
- The first checker is written into the code: build 2 (`0x6B7E6C45BB2236fA469658c2bFF980841BE4a5Ec`). The code
  never changes after this, so the address never does.
- Signing works as today: a signature is good only when both keys say so. The post-quantum key signs the hash
  tied to the network and to this contract.
- One new call: change the checker. It takes the new checker's address, the hash of its code, and both keys'
  signatures over (a fixed tag, this contract, a counter, the new address, the code hash). Both signatures are
  checked with the checkers in place now. It refuses if the code at the new address is not that hash.
- Anyone can send that call. Only the wedgie can sign it.
- Breaking one kind of key is still not enough to change the checker: it needs both.

The same for a Safe that needs the post-quantum key alone (today's `LeanKey` as the owner): a second small
contract, same idea, its one key signs the change.

## The wedgie's side (PQ Safe Signer)

- It works out the new address from its keys and shows it on the home screen.
- It still signs for its old (build 1) address, so no Safe is cut off.
- **Changing the checker is its own screen**, in plain words, never mixed with a Safe transaction. It signs a
  change only to a checker that is pinned in the signed app. A website can't hand it one.

## Safes that exist today

They are owned by the build 1 address. Each gets one "Update" on wedgie.dev/pqsafe: one transaction, signed
by the old address, that swaps in the new one and proves the new one can sign. Optional: a Safe that is never
updated keeps working, because the wedgie keeps signing for the old address.

The factory has been on chain since 12-09. Count the Safes made so far before we start: the fewer there are,
the cheaper it is to do this now.

## Instant Wallet

It uses the same contracts, and it is on build 2 on its staging site. To keep one address for a wedgie in
both places it has to use the new owner contract too. Its passkey wallets would get the same "move once".
**Its session has to agree to this plan before the contract is final.**

## To decide (Austin)

1. **Go?** This instead of build 2 for the wedgie. My pick: yes.
2. **One signature for every network, or one per network?** My pick: one for every network (the code hash in
   the signature makes that safe; anyone can then send it on each network).
3. **A waiting time before a new checker counts** (say 3 days, and the wedgie can cancel)? It guards against a
   bad app update. It also means a broken checker can't be replaced at once. My pick: no waiting time.
4. **Should the post-quantum key itself be changeable the same way?** Then a wedgie whose post-quantum key
   wears out or leaks keeps its address. More code to review. My pick: not in this version; ask the reviewer.
5. **Who reviews the contract?** It needs a real review before wedgie.dev offers it.
6. **A way out if the checker stops saying yes** (above)? My pick: none. Any second way in is weaker than
   two keys.

## To do, in order

1. [ ] Austin answers "To decide". The Instant Wallet session reads this and agrees or pushes back.
2. [ ] **wedgie-pq:** the new owner contract (and the one-key one), with tests: both keys sign; one key alone
   fails; a checker change with both signatures works and the address stays; a change with one signature, a
   wrong code hash, an old counter, or a signature made for another contract fails; a Safe signs before and
   after a change; with a checker that always says no in place, nothing signs and no change goes through (the
   limit above, written down as a test). Pin the creation code's hash.
3. [ ] **Review** of the contract. Fix what it finds. Only then:
4. [ ] **wedgie-pq:** a factory for the new owner. Deploy it and verify it (Etherscan, Sourcify) on every
   network the site lists, from our wallet, before the site offers it.
5. [ ] **wedgie-pqsafe** (`stage` branch): the new address, the old one still signed for, the change-checker
   screen. Memory on a real wedgie (`--frag`).
6. [ ] **wedgie-dev** (`stage` branch): `src/safe/pqaddr.ts` works out the new address (keep the old as
   "before"); `tools/test_pqaddr.mjs`; the "Update" on `/pqsafe`; `src/pages/pq.ts` lists the contracts;
   `tools/pq-out-check.mjs` knows the new ones.
7. [ ] **On staging:** sign with `node tools/sign.mjs --stage`, `node tools/stage.mjs deploy`,
   `node tools/stageprobe.mjs` (the update on a virtual wedgie). Then Austin's staging wedgie: make a Safe on
   the old address, update it, send from it. Then a test checker change on a fork: same address, still signs.
8. [ ] Instant Wallet runs its checks against the `stage` branch.
9. [ ] Austin says go: merge to `main`, sign, push.

## Not known yet

- How many post-quantum Safes exist today.
- Whether the Instant Wallet session agrees.
- Gas: the new owner reads one setting from storage on every signature. A small cost, not measured.
