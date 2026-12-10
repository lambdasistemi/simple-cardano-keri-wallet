# Modules

Dependencies point downward in each list.

## On-chain (`onchain/`, Aiken)

- **wallet validator**: the spending script. Chooses the signed branch or
  the merge branch from the redeemer and applies the rules of
  `spec.md`. Depends on everything below.
- **signed text**: builds the canonical text of `signed-text-layout` from a
  transaction's spent output, payment and change.
- **checkpoint key**: finds the one consumable checkpoint among the
  reference inputs and returns its single current key as 32 raw bytes.
- **released consumer library** (from the pinned cardano-keri source, not
  edited here): consumer predicate, datum decoder, identity bytes,
  base64url.

## Off-chain (`offchain/`, Node)

- **command line**: argument parsing, the two commands, exit codes and
  messages.
- **payment**: builds the merge and the signed payment transactions, checks
  a returned signature before building, evaluates before submitting.
- **link**: the CIP-45 application side; prints the QR code, returns
  `signKeri`'s signature.
- **chain**: Koios reads, evaluation and submission behind one interface a
  test can replace with recorded answers.
- **settings and vault**: reads `singular.json` and the wallet's own
  settings file, opens the age vault.
- **layouts**: the off-chain twins of the three published layouts (address,
  signed text, redeemer), used by the generators and by the payment module.

The off-chain layouts and the on-chain script must agree byte for byte; the
shared vectors are that seam's check.
