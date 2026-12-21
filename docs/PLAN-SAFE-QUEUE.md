# Plan: move /safe to the Safe Queue Service

On stage.wedgie.dev 2026-12-21, not on wedgie.dev yet. Written 2026-11-30.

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

## Checked (2026-12-21, Base, the real service)

Instant Wallet's `web/tools/safe-queue-check.mts` and `tools/safelive.mjs` here.

- **A wedgie as first signer:** taken.
- **Delete:** only the wallet that proposed it can. A wedgie can't, not even its own proposal ("Only EOA and ETH_SIGN
  signatures are supported"). Its Remove goes to Instant Wallet's queue, which hides it on every wedgie.dev page;
  Safe{Wallet} still shows it, and the page says so before it asks.
- **The delete message** has the new service's name in it. Instant Wallet's queue takes that and the old one (what the
  wedgie's app signs), so the app needs no update.
- **A signature may be 2,048 bytes at most.** A post-quantum one isn't sent: /pqsafe shares by Instant Wallet's queue and the link.
- **An unknown hash** is a 404. One it already has is a 409: the page then sends each signature on its own.

## Left

1. Austin's word, then `stage` to `main` before 19 January 2027.
2. After that date: take the old paths out of `api/safe.ts` (kept for pages opened before the move).

## Learn more

- Migration guide (every endpoint and field): https://docs.safe.global/core-api/safe-queue-service-migration
- Queue Service overview: https://docs.safe.global/core-api/safe-queue-service-overview
- Safe's announcement: https://safe.global/blog/new-queue-service-multichain-by-default
- Safe's own SDK doing the split: https://github.com/safe-global/safe-core-sdk/pull/1454
- Another project's move, small and readable: https://github.com/banteg/brownie-safe/pull/78
- API keys and plan: https://developer.safe.global
- The email: "Action required: migrate to the Safe Queue Service by 19 January 2027", from pro@safe.global,
  2026-11-24, in Austin's ethereum.org inbox.
