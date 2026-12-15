# Redeemer layout (version 1)

## Who this is for

A program that builds a transaction spending an output of the wallet, and anyone who needs to know what the
script accepts. There are two ways to spend: a signed payment, and a merge of small outputs that needs no
signature.

You learn what to put in the redeemer, which transactions the script accepts, and what it costs.

## The two forms

| Form         | Plutus data   | Fields                                                                                                                                                                     |
| ------------ | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signed spend | constructor 0 | the 64 signature bytes, the position of the payment output, and the position of the change output (constructor 0 with the position, or constructor 1 when nothing returns) |
| Merge        | constructor 1 | none                                                                                                                                                                       |

The signature is the raw Ed25519 signature: the 64 bytes behind the identity's CESR signature text, without its
code. The positions are indices into the transaction's outputs.

## What the script accepts

```mermaid
flowchart TB
    spend["Spend of an output at the wallet"] --> form{"Redeemer"}
    form -->|"signed"| one{"Every other input locked by a key?"}
    one -->|"yes"| time{"Lower validity bound finite?"}
    time -->|"yes"| exact{"Payment and change exact?"}
    exact -->|"yes"| key{"One consumable checkpoint with one current key?"}
    key -->|"yes"| sig{"Signature of the rebuilt text verifies?"}
    sig -->|"yes"| fresh{"A minted attestation of that checkpoint's state, young enough for the upper bound?"}
    fresh -->|"yes"| ok["Accepted"]
    form -->|"merge"| many{"Two or more ADA-only inputs, one output back, nothing lost?"}
    many -->|"yes"| ok
    one -->|"no"| no["Refused"]
    time -->|"no"| no
    exact -->|"no"| no
    key -->|"no"| no
    sig -->|"no"| no
    fresh -->|"no"| no
    many -->|"no"| no
```

A signed spend is accepted when all of this holds:

- The spent output is the only input of the transaction locked by a script, whatever its stake part: every other input is locked by a key.
  Another script's spend in the same transaction could share this payment output, so no payment of this wallet can be met by it.
- The transaction has a lower validity bound, and that bound is "now" for the checkpoint.
- The transaction has a finite upper validity bound: the last instant it is valid at (the bound itself when inclusive, one less when exclusive). Without one the transaction is refused.
- The payment output holds exactly the named lovelace and nothing else: no token, no datum, no reference script.
- When something returns, one other output goes back to the full address of the spent output with exactly the
  spent value minus the payment, and no datum or reference script. When nothing returns there is no change output.
- Exactly one reference input is a checkpoint that satisfies the consumer rule of the pinned cardano-keri release
  for this wallet's registry and identifier: unfrozen, unpoisoned, not awaiting termination, and born at least the
  wallet's window before "now". A convicted identity has no checkpoint, so nothing passes.
- That checkpoint has exactly one current key, with the unweighted threshold one, written as a CESR key of code
  `D` that decodes to 32 bytes.
- The signature verifies under that key over the text the script rebuilds from the transaction.
- A reference input holds a token of the wallet's attestation policy and carries, as its inline datum, the facts of an attestation: the datum, as it was read, hashes to the name of a token of that policy that the same output holds. The facts name the checkpoint the script authenticated (the registry's name, the identifier, the establishment event, the current keys and the next-key commitments with their thresholds), and the last valid instant is no later than the instant the attestation states plus the wallet's window in minutes; the instant itself is accepted. The release's `wallet_fresh` judges it, with no minimum count of witnesses. The attestation is read: it is neither spent nor burnt, so one attestation serves every spend that is young enough. Refusals: no attestation, a token of another policy or a datum the name does not hash, another state (including the state before the checkpoint advanced), too old, no finite upper bound.

The script reads the first reference input that holds a token of the attestation policy, so `sckw pay` puts exactly one such output among
the reference inputs: the freshest attestation, of this wallet's registry and identifier, that names the checkpoint's current state and
is young enough for the upper bound the transaction gets. When none is, it refuses before asking for a signature, naming
`ckeri attestation mint`.

**A known limit.** Neither the script nor the wallet asks for a minimum number of witnesses: an attestation made from the reply of one
witness is accepted as readily as one made from all of them, so one lagging or compromised witness is enough to attest a state that is no
longer current, for as long as the window lasts.

A merge is accepted when the transaction takes at least two outputs from the wallet's script, all at one address
and all holding ADA only, and exactly one output at the script goes back to that address with ADA only, no datum,
no reference script, and at least the sum of the inputs. Every input of the wallet in the transaction is checked
by every run, so a transaction that mixes a signed input with merge inputs fails.

Every accepted merge lowers the number of ADA-only outputs at the address by at least one, and nothing can raise
it or take value away. Outputs that carry tokens are never merged. The tests check this over every merge shape up
to four inputs.

## A stranger can make a signed payment fail

Anyone can send an ADA-only output to the wallet address and merge it with the owner's. The owner's output then
no longer exists and a signature over it no longer applies. This is accepted and documented, not prevented: each
attempt leaves at least the minimum ADA of an output with the owner, and the next payment is signed again.

## What was decided

| Decision                                | Chosen                                     | Rejected, and why                                                                                                                                                                                              |
| --------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Other scripts in a signed spend         | none: every other input is locked by a key | Only forbidding inputs at the wallet's own script or at the destination: two wallets that signed the same payment to the same destination could still share one payment output, and the builder would keep it. |
| Counting inputs                         | by the script's payment credential         | By full address: two inputs at the same script with different stake parts could share one payment output, and the surplus would go to whoever builds the transaction.                                          |
| Checking inputs of a merge              | every input at the script, in every run    | Only the input being run: a signed input could hide among merge inputs.                                                                                                                                        |
| Output positions                        | in the redeemer                            | Searching the outputs: more steps for every payment, and the same answer.                                                                                                                                      |
| A signature over text from the redeemer | refused                                    | Letting the redeemer carry the text: the script could not know the text names what the transaction does.                                                                                                       |

## Cost

The signed branch costs at most half of preprod's per-transaction limits, 8,750,000 memory and 5,000,000,000
steps, so that the fee payer's inputs still fit. The hosted cost check fails above that, for each signed shape
measured: a spend to an enterprise address, and the costliest shape, a destination that is a base address with a
stake part (the longest address text) and a change that carries tokens back. A merge of two outputs and a merge
of ten outputs are measured and published; they have no ceiling of their own. The figures come from the
cost tests of the script: `harness` is the whole test, which includes building the transaction and is an upper
bound; `script` is what the test costs beyond building it.

```json
--8<-- "vectors/cost-v1.json"
```

## Vectors

Each vector gives a form, its fields and the exact bytes of the redeemer. The Aiken tests check that the script's
own redeemer type serialises to the same bytes.

```json
--8<-- "vectors/redeemer-v1.json"
```
