# Simple Cardano KERI wallet, version 1: specification

Source of the design: https://github.com/lambdasistemi/cardano-keri/issues/708.
Formats this wallet reads are owned elsewhere:
https://github.com/lambdasistemi/cardano-keri/issues/707 (checkpoint) and
https://github.com/lambdasistemi/singular/issues/872 (vault, settings file,
asset names).

## User stories

1. **See my funds.** A person whose KERI identity lives in Veridian and is
   registered on Cardano with `ckeri` runs `sckw balance` and sees the wallet
   address, every output sitting at it (ADA and tokens), and whether the
   identity's checkpoint currently allows a payment (live, frozen, poisoned,
   too young, awaiting termination, or absent).
2. **Pay someone.** They run `sckw pay --to <address> --amount <lovelace>`.
   The program merges the ADA-only outputs at the wallet address if there is
   more than one, prints a QR code in the terminal, Veridian shows the
   payment field by field, they approve, and the payment goes out. Fee and
   collateral are paid from their Singular vault.
3. **Nobody else can pay.** Without a signature by the identity's current
   key, nothing leaves the wallet address except back to it.
4. **A compromised or disputed identity stops payments.** While the
   checkpoint is frozen or poisoned, no payment goes through until a rotation
   lands; after a conviction the checkpoint is gone and the funds stay locked.

## Requirements

### On-chain script

- **signed-spend-takes-one-output.** A transaction whose redeemer carries a
  signature spends exactly one output from the wallet address. Any second
  input from the same address makes every signed branch fail.
  Every other input of that transaction is locked by a key, not by a script, so
  no other script's spend can share its payment output.
- **signed-text-is-rebuilt-from-the-transaction.** The signature is checked
  over one canonical text, the only text accepted for that transaction. It
  names the spent output, the payment's destination address and amount, and
  the change. Any other byte string, including one that differs in a single
  byte, is refused.
- **signature-checked-against-the-live-checkpoint-key.** The signature is an
  Ed25519 signature that verifies under the current key of the identity's
  checkpoint, read from a reference input. The checkpoint stores that key as
  CESR text (an Ed25519 code `D` and 43 base64url characters); the script
  decodes it on chain. Version 1 accepts only a checkpoint with exactly one
  current key and an unweighted signing threshold of 1; any other key state
  refuses.
- **holding-follows-the-consumer-rule.** The checkpoint is accepted only when
  it satisfies `consumableHolding` of the cardano-keri Lean model, through the
  released Aiken consumer library (`cardano_keri/consumer`), with the
  wallet's fixed context: network, registry release fields, registry seed,
  identifier and checkpoint credential, and the wallet's own juvenility
  window. Exactly one reference input may satisfy it; zero or several
  refuse. "Now" is the lower bound of the transaction's validity interval.
- **payment-and-change-are-exact.** The payment output sits at the address
  the text names and holds exactly the named lovelace and nothing else. When
  the text names a change, exactly one change output goes back to the same
  full address (payment and stake parts) as the spent output and holds the
  spent value minus the payment: the named lovelace and every token of the
  spent output. When the spent value minus the payment is zero, the text
  names no change and no change output is required.
- **unsigned-merge-of-ada-only-outputs.** A transaction whose redeemer
  carries no signature succeeds only when it takes at least two outputs from
  the wallet address, every one of them holds ADA only, and exactly one
  output goes back to the same full address, holding ADA only, with no datum
  and no reference script, and at least the sum of the merged inputs.
- **merge-converges.** Every accepted merge lowers the number of ADA-only
  outputs at the address by at least one; no unsigned transaction can raise
  it or take value away. Outputs that carry tokens are never merged.
- **lifecycle-locks.** A frozen, poisoned, too young or
  termination-pending checkpoint refuses every signed spend; a convicted
  identity has no checkpoint, so every signed spend is refused.
- **accepted-blocking-attack.** A stranger can make a signed payment fail by
  sending a new ADA-only output and merging it with the user's; each attempt
  leaves at least the minimum ADA of an output with the user. This is
  accepted and documented, not prevented.

### Published layouts (versioned, with generated vectors)

- **wallet-address-layout.** How the script and its address are derived from
  the wallet's parameters (the fixed context above and the juvenility
  window), with vectors: parameters in, script hash and address out.
- **signed-text-layout.** The text's fields, their order and number format,
  and a domain string carrying the layout's version, with vectors: spent
  output, payment and change in, exact UTF-8 bytes out. The text is JSON, so
  Veridian shows it field by field.
- **redeemer-layout.** The redeemer's Plutus data: which branch, the
  signature bytes, and whatever indices the script needs, with vectors.
- Every layout changes only with a new version and regenerated vectors;
  vectors are generated by code, never written by hand.

### Command line

- **balance-shows-funds-and-checkpoint.** `sckw balance` prints the wallet
  address, its outputs, and the checkpoint's state as the script would judge
  it now.
- **pay-merges-signs-and-submits.** `sckw pay --to --amount` merges first
  when the address holds more than one ADA-only output, builds the signed
  text, shows a CIP-45 QR link in the terminal, waits for `signKeri`, checks
  the returned signature against the checkpoint's current key before
  building the transaction, and submits a transaction whose fee and
  collateral come from the Singular vault.
- **reads-singular-files.** The program reads `singular.json` and opens the
  same age vault; the passphrase is read without echo or from a file named
  on the command line or in the environment, never from an argument value
  and never printed.
- **refuses-before-spending.** A refusal the script would make (wrong key,
  unusable checkpoint, two outputs under one signature) is reported by the
  program before anything is submitted.

## Observable success

1. The repository holds the script and `sckw`; CI builds both and runs their
   tests.
2. The script's holding check returns the published verdict on every
   consumer vector of the pinned cardano-keri release, and accepts the live
   preprod checkpoint datum of
   `43515e75f5b670c95fb0b0f3d2d19c0a14bb4f405f6a2c382c895083614b55bd#0`.
3. The three layouts are published under `docs/` with generated vectors, and
   CI fails when a regenerated vector differs from the committed one.
4. On preprod, from a Veridian identity registered with `ckeri`: one
   payment confirmed, and the script refuses, under evaluation of a real
   transaction, a signature by another key, two outputs spent under one
   signature, and a frozen checkpoint (the same transaction evaluated with
   the checkpoint's datum marked frozen, since `ckeri` 0.6.0 cannot freeze a
   checkpoint on preprod).

## Not in version 1

Identities with several current keys or a threshold above 1; a deadline in
the signed text; recovery of funds after a conviction; a phone scanning the
QR code (Veridian's web build is used); tokens in the payment.
