# Plan

## Strategy

- **Script in Aiken**, Plutus V3, compiler v1.1.23 (the version cardano-keri
  builds with). The consumer rule, the datum decoder, the identity bytes and
  base64url come from the cardano-keri release on preprod (tag `v0.6.0`),
  pinned once as a flake input. That pin is the only place the release is
  named, so moving to the next registry generation (a state preimage of seed
  and application instead of seed alone) is one change of that pin plus
  regenerated vectors. The modules are taken from the pinned source at build
  time, never copied by hand into the tree.
- **Command line in Node** (TypeScript or JavaScript with type checks),
  packaged by the flake as `sckw`. It reads the chain through Koios, which
  also evaluates and submits transactions. The CIP-45 link uses
  `@fabianbormann/cardano-peer-connect` as the application side, with the
  same stand-ins for browser parts that the 2026-12-10 probe used.
- **Vectors are generated.** One generator per layout writes the vectors
  under `docs/`; CI regenerates them and fails on any difference. The
  script's tests read the same vectors.
- **Consumer conformance** is checked by running the wallet's holding check
  over the consumer vectors published by the pinned cardano-keri release and
  over the live preprod checkpoint datum.
- **Cost** of the signed branch is measured (memory and steps) and published
  with the redeemer layout; it must fit preprod's per-transaction limits with
  room for the fee payer's inputs.

## Live boundaries

- Koios preprod (`https://preprod.koios.rest/api/v1`): reads, evaluation,
  submission.
- The public WebSocket tracker `wss://tracker.webtorrent.dev:443/announce`
  for CIP-45 (the Cardano Foundation tracker in Veridian's list does not
  resolve).
- Veridian's web build against a local KERIA and witness stack, for the
  acceptance run.
- The preprod funding key and the user's Singular vault, used by path only.

## Slices, in order

1. **Scaffold** (keeps behaviour; hosted CI is the gate). Flake with Aiken,
   Node, `just` and MkDocs; `just ci`; CI with a build gate and one job per
   check; a census that fails when a flake check or app is run by no job;
   docs site; release automation; the cardano-keri pin. The script and the
   program exist as empty shells that build.
2. **Script** (changes behaviour). The validator, its tests for every
   on-chain requirement and refusal, the three layouts with generators and
   vectors, the consumer-vector and live-datum checks, the cost measurement.
3. **Command line** (changes behaviour). Settings and vault, chain reads,
   `balance`, the merge transaction, the signed payment with the CIP-45
   link and the pre-submission signature check, tests against a recorded
   provider.
4. **Preprod acceptance** (changes behaviour only in docs). One payment from
   the registered Veridian identity; the three refusals as failed
   evaluations of real transactions; the user guide with the transaction
   links.

Each slice is one pull request opened as a draft.

## Decisions taken here

- Single-key identities only in version 1 (see the specification).
- The checkpoint credential and the registry seed are wallet parameters the
  user supplies once; `sckw` checks at start that the live holder of the
  representative asset sits at that credential and refuses otherwise. No
  value is ever taken from the candidate checkpoint output.
- The wallet's own settings live in their own file next to `singular.json`,
  so the rule that `singular.json` refuses unknown keys is not touched.
