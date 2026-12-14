# Tasks

## script-requires-fresh-attestation

- [ ] pin-cardano-keri-main: both cardano-keri inputs at a main commit containing cardano-keri#742; `freshness` staged, never committed
- [ ] wallet-parameters: attestation policy, window in minutes, registry name; on-chain type, off-chain layout, address vectors
- [ ] signed-spend-checks-freshness: the validator calls `wallet_fresh` on the authenticated checkpoint with the presented attestation and the upper bound
- [ ] script-tests-each-verdict: Aiken tests through whole transactions for the accepted spend, no attestation, not minted, another state, too old, no finite upper bound, merge unchanged
- [ ] freshness-vectors-conformance: the release's verdict rows run through the wallet's check
- [ ] costs-and-vectors-regenerated: cost figures within half of preprod's limits, published vectors regenerated

## sckw-pays-with-attestation

- [ ] attestation-settings: policy and window settings, refused before any request when malformed
- [ ] find-and-judge: attestations of the policy for the registry and identifier, judged by the model's clauses
- [ ] pay-attaches-attestation: reference input and upper bound; refusals before the signature with their reasons
- [ ] docs-attestation: user guide, tutorial and layout pages, the known limit of no witness minimum, the `ckeri attestation mint` command

## devnet-journey

- [ ] devnet-each-verdict: the accepted spend and each refusal judged by the script on a devnet node, as a hosted CI job

## preprod-spend

- [ ] preprod-spend-recorded: one spend on preprod with a real attestation, its transaction in the evidence

## release-pin

- [ ] pin-release-tags: cardano-keri at its release tag, Singular v1.2.0, tutorial versions
