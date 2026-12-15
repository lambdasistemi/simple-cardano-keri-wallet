# A spend requires a fresh attestation of the checkpoint

Issue: https://github.com/lambdasistemi/simple-cardano-keri-wallet/issues/16

## Story

The owner of funds locked in the wallet wants a spend to require a recent
freshness attestation of their checkpoint, so that a key that leaked before a
rotation the checkpoint has not caught up with cannot move the funds.

## Model position

Inside: the consumer check `CardanoKeri.Freshness.fresh` of cardano-keri
(`lean/CardanoKeri/Freshness/Machine.lean`, at the cardano-keri revision the
flake pins), with the requirement `minCount = 0`, `maxAge` the window in
milliseconds and the establishment comparison: the release's `wallet_fresh`
(ruling R20 on lambdasistemi/cardano-keri#725: date only, window in minutes,
read not burn, no minimum count).

## Requirements

- **window-in-minutes** — the wallet is parameterised by an attestation window
  in minutes; it is part of the wallet's parameters, so two windows are two
  wallet addresses.
- **attestation-read-not-burnt** — a signed spend reads the attestation as a
  reference input; the attestation token is neither spent nor burnt, so one
  attestation serves many spends while it is young enough.
- **accepted-when-fresh** — a signed spend that satisfies every existing rule
  is accepted when the attestation token is held under the attestation policy
  of the pinned cardano-keri release, its facts name the checkpoint's current
  state (the wallet's registry and identifier, the establishment event, the
  current keys and the next-key commitments with their thresholds), and the
  transaction's upper validity bound is no later than the attested time plus
  the window.
- **refused-without-attestation** — a signed spend with no attestation among
  its reference inputs is refused (the model's `noAttestation`).
- **refused-not-minted** — an attestation whose token is not held under the
  attestation policy, or whose facts do not hash to the token's name, is no
  attestation: refused (`notMinted` or `noAttestation`, as the release's check
  decides).
- **refused-other-state** — an attestation of another state (another
  registry, identifier, establishment event, current keys or next keys) is
  refused (`notCheckpointState`), including an attestation made before the
  checkpoint advanced.
- **refused-too-old** — an attestation whose attested time plus the window is
  earlier than the upper validity bound is refused (`tooOld`); a transaction
  without a finite upper bound is refused before the check.
- **no-witness-minimum** — no minimum count of witnesses is checked. Known
  limit, stated in the user documentation: an attestation built from a single
  lagging or compromised witness passes.
- **merge-unchanged** — the merge of ADA-only outputs needs no attestation and
  is otherwise unchanged.
- **sckw-finds-the-attestation** — `sckw pay` finds an attestation of the
  checkpoint's current state under the policy, refuses before asking for a
  signature when none is fresh enough for the transaction it would build (a
  line for each reason: none, another state, too old, naming the age and the
  window), and otherwise reads it as a reference input with an upper bound no
  later than the attested time plus the window.
- **minting-through-ckeri** — minting an attestation is done by
  `ckeri attestation mint` of the pinned release; the user documentation shows
  the command, and sckw's refusal for a missing or stale attestation names it.
- **each-refusal-on-devnet** — the accepted spend and each refusal (none,
  another state, too old) are run against a devnet node, the script itself
  judging, in a hosted CI job.
- **one-preprod-spend** — one spend on preprod reads a real attestation; its
  transaction is recorded in the documentation's evidence.
- **released-upstreams-only** — the released wallet pins the cardano-keri
  release tag that ships the attestation policy and Singular v1.2.0.

## Observable success

On devnet, a funded wallet with a fresh attestation pays; the same wallet with
no attestation, with an attestation of the state before an advance, and with
an attestation older than the window cannot pay, and sckw says which. On
preprod one payment carries the attestation as a reference input. A release
of the wallet pins the cardano-keri release.

## Not in this issue

A minimum count of witnesses; the latest-event comparison; sckw fetching
witness replies; burning attestations from sckw.
