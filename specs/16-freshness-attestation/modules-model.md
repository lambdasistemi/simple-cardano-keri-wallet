# Modules

| Module | Responsibility (new or changed) | Depends on |
|---|---|---|
| `onchain/validators/wallet.ak` | a signed spend also requires `wallet_fresh` to accept; a merge is unchanged | `sckw/attestation`, `sckw/checkpoint_key` |
| `onchain/lib/sckw/attestation.ak` (new) | the presented attestation found among the reference inputs, the upper bound, the wallet's verdict | `cardano_keri/freshness` (pinned, staged) |
| `onchain/lib/sckw/checkpoint_key.ak` | returns the authenticated checkpoint's datum with its key, so the check reads the same checkpoint | `cardano_keri/consumer` |
| `onchain/lib/sckw/parameters.ak` | the new parameters (data-model) | — |
| `nix/project.nix` | stages `freshness` and the freshness vectors from the pinned release; a conformance test per verdict row the wallet's requirement applies to | pinned cardano-keri |
| `offchain/src/layouts/wallet-address.ts`, vectors generator | the parameters' encoding and the address | — |
| `offchain/src/attestation.ts` (new) | find attestations of the policy for the registry and identifier, judge them with the model's clauses, pick one for a transaction's upper bound | chain provider |
| `offchain/src/transactions.ts`, `pay.ts`, `settings.ts` | the reference input, the upper bound, the settings, the refusals | `attestation.ts` |
| devnet journey (new, location the commit owner chooses under `offchain/test` or `nix`) | the accepted spend and each refusal against a devnet node | Singular `devnet`, `ckeri` |

Dependency direction: the wallet depends on the release's library; nothing of
the release is copied. The off-chain judgement mirrors the on-chain clauses
and is checked against the same freshness vectors.
