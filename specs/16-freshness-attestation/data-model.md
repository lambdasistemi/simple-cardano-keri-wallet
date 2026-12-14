# Data

## Wallet parameters (changed)

Existing fields unchanged. Added:

- `attestation_policy: PolicyId` — the freshness policy id of the registry's
  release and configuration, as `ckeri attestation publish` and `read` print
  it (`policy-id`).
- `attestation_window: Int` — the window in minutes, at least 1.
- Whatever makes the registry's name computable exactly as an attestation's
  `registry` field holds it: the release's `registry_asset` name is the hash of
  the seed and the release's application policy, which the wallet today leaves
  empty. Either the application policy becomes a parameter or the registry's
  name does; the choice is the commit owner's, stated in the redeemer/address
  layout page, and must give the name `ckeri` prints for the registry.

Invariant: the off-chain encoding of the parameters and the on-chain type are
one layout, fixed by the published vectors.

## Presented attestation (read, never stored by the wallet)

The inline datum of a reference input that holds a token of
`attestation_policy`: the facts record of the release
(`domain, registry, aid, s, d, ee, k, n, attested_at, count`). It is an
attestation only when the record, serialised as read, hashes to the name of a
token of the policy that the same output holds, and its domain is the
release's tag.

## Settings (changed)

`singular.json` and the flags gain the attestation policy and the window
(names the commit owner chooses, in the style of the existing settings); a
missing or malformed value is refused before any request, like the others.
