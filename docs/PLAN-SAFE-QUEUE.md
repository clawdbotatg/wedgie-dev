# Plan: move /safe to the Safe Queue Service

Not started. Written 2026-11-30.

## Why

Safe is removing the Transaction Service endpoints for pending transactions on **19 January 2027**.
/safe uses them to share a transaction with Safe{Wallet}. After that date those calls fail.

Pending transactions, signatures, messages and delegates move to the Queue Service at
`https://api.safe.global/queue`. Executed history, balances and Safe details stay on the Transaction Service.
Same API key (`SAFE_API_KEY`), same networks.

Both services run now and copy writes to each other within a few seconds, so the move can ship any time
before the date.

## What has to change

| Call | Where | Old | New |
|---|---|---|---|
| List pending | `src/pages/safe.ts:1468` | `GET {chain}/api/v1/safes/{safe}/multisig-transactions/?executed=false&nonce__gte=…&ordering=nonce` | `GET /api/v1/multisig-transactions/queue?safes={safe}:{chainId}&nonceOrder=asc` |
| Get one | `src/pages/safe.ts:1500` | `GET {chain}/api/v1/multisig-transactions/{hash}/` | `GET /api/v1/multisig-transactions/{hash}` |
| Propose | `src/pages/safe.ts:1527` | `POST {chain}/api/v1/safes/{safe}/multisig-transactions/` | `POST /api/v1/multisig-transactions` |
| Confirm | `src/pages/safe.ts:1530` | `POST {chain}/api/v1/multisig-transactions/{hash}/confirmations/` | `POST /api/v1/multisig-transactions/{hash}/signatures` |
| Delete | `src/pages/safe.ts:1799` | `DELETE {chain}/api/v2/multisig-transactions/{hash}/` | `DELETE /api/v1/multisig-transactions/{hash}` |
| Our proxy | `api/safe.ts:18`, `:21`, `:87`, `:103` | allows `tx-service/` paths only | also allow the `queue/` paths |

Line numbers are from main on 2026-11-30.

Details:

- **One URL for every chain.** The chain goes in the body (`chainId`) or the query (`safes={safe}:{chainId}`).
  No trailing slashes.
- **Propose.** Send `safe`, `chainId` and a `signatures` array. Drop `sender`, `signature` and
  `contractTransactionHash`: the service works out the hash. `origin` becomes `originName` and `originUrl`.
  All signatures can go in the one call, so the confirm loop after a propose may not be needed.
- **Confirm.** The body is `{ "signatures": [...] }`, owners only. It returns the new confirmations, not the
  transaction.
- **Delete.** The body is `{ "signature" }`. The typed data is `DeleteRequest` with domain name
  `Safe Queue Service`. Only EOA and `eth_sign` signatures are accepted.
- **Answers.** `transactionHash` is `txHash`. `isExecuted` is gone (executed when `txHash` is set).
  `isSuccessful` is `failed`, reversed. `submissionDate` is `created`. Numbers come back as decimal strings.
  A zero address comes back as `null`. `confirmationsRequired` and `dataDecoded` are gone: read the threshold
  from the chain.
- **Errors.** 422 where the old service said 400. 409 for a transaction it already has: posting it again no
  longer adds a signature. 422, not 404, for a Safe it does not know. 503 can be temporary.
  Line 1500 treats 404 as "not there yet": check what the new service answers for an unknown hash.
- **Limits.** `limit` defaults to 50 and stops at 100.

## What does not change

- Finding a person's Safes (`owners/{address}/safes/`, `src/pages/safe.ts:961`).
- History (`all-transactions`, `src/pages/safe.ts:1352`).
- `safes/{address}/` and `creation/`.
- Instant Wallet's own queue (`IWQ`, `src/pages/safe.ts:84`).

## Check first

1. **Delete with a wedgie proposer.** The new delete takes only EOA and `eth_sign` signatures. A transaction
   proposed by a wedgie (a contract signature) may not be removable. The guide does not say. Try it on a test
   Safe before writing code.
2. **A wedgie as first signer.** The first signature names the proposer: an owner, a delegate, or an owner
   of an owner Safe. Check that a contract signature from a wedgie owner is taken as the first one.
3. **Old transactions.** Ones with no proposer on record show `proposedVia: UNKNOWN` and cannot be deleted
   (422). /safe should say so, not show an error.

## Steps

1. Do the three checks above on a test Safe with `curl` and our key.
2. `api/safe.ts`: allow the queue paths (GET, POST, DELETE), keep the cache and the daily budget.
3. `src/pages/safe.ts`: the five calls in the table, and read the new answer shape.
4. `tools/safeprobe.mjs` (fake service), `tools/safelive.mjs` (real service) and `tools/safecompare.mjs`:
   move them too, then run them.
5. Ship, then check a real proposal shows up in Safe{Wallet} and one made there shows up on /safe.
6. Do Instant Wallet the same way: its plan is `docs/SAFE-QUEUE.md` in that repo.

## Learn more

- Migration guide (every endpoint and field): https://docs.safe.global/core-api/safe-queue-service-migration
- Queue Service overview: https://docs.safe.global/core-api/safe-queue-service-overview
- Safe's announcement: https://safe.global/blog/new-queue-service-multichain-by-default
- Safe's own SDK doing the split: https://github.com/safe-global/safe-core-sdk/pull/1454
- Another project's move, small and readable: https://github.com/banteg/brownie-safe/pull/78
- API keys and plan: https://developer.safe.global
- The email: "Action required: migrate to the Safe Queue Service by 19 January 2027", from pro@safe.global,
  2026-11-24, in Austin's ethereum.org inbox.
