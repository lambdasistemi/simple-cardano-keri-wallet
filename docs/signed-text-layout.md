# Signed text layout (version 1)

## Who this is for

The person approving a payment, and the programs that carry the approval. Veridian shows the text of a payment
field by field and signs it; the script rebuilds the same text from the transaction and accepts the payment only
if the signature fits.

You see exactly what leaves the wallet: which output is spent, how much is paid, to whom, and how much comes back.

## The text

The text is JSON in UTF-8, with no spaces, the keys in this order, and numbers in decimal without a leading zero,
an exponent or a sign.

| Key       | Value                                                                                         |
| --------- | --------------------------------------------------------------------------------------------- |
| `domain`  | `simple-cardano-keri-wallet/unlock/1`, which carries the version of this layout               |
| `spend`   | the spent output, as the transaction id in lowercase hexadecimal, a `#`, and the output index |
| `payment` | the lovelace paid, more than zero                                                             |
| `to`      | the destination address in bech32, with the prefix of the wallet's network                    |
| `change`  | the lovelace that returns to the wallet; the key is absent when nothing returns               |

One signed text, taken from the vectors below:

```json
--8<-- "vectors/signed-text-example-v1.json"
```

## Who writes the text

```mermaid
sequenceDiagram
    participant P as sckw
    participant V as Veridian
    participant S as Wallet script
    P->>P: write the text from the spent output, the payment and the change
    P->>V: the text, as a QR link
    V->>P: signature of the text by the identity's current key
    P->>S: transaction whose redeemer carries the signature
    S->>S: write the text again from the transaction
    S->>S: check the signature against the checkpoint's current key
```

The script never takes text from the redeemer. It writes the text from the transaction: the output it guards,
the payment output the redeemer points at, and the change it derives. A signature over any other byte string, a
text that differs in one byte included, does not verify.

## Rules of the text

- The change is the spent value minus the payment, and it names only the lovelace: every token of the spent
  output returns with it. When nothing returns, the key `change` is absent and no change output is needed.
- A destination whose stake part is a pointer has no text and cannot be paid.
- The text does not depend on the positions the redeemer gives: they only locate outputs.

## What was decided

| Decision        | Chosen                    | Rejected, and why                                                                  |
| --------------- | ------------------------- | ---------------------------------------------------------------------------------- |
| Format          | JSON with fixed key order | A binary layout: Veridian could not show it field by field.                        |
| Structure       | flat keys                 | Nested objects: more bytes written on chain for nothing a person reads.            |
| Destination     | bech32 address            | Hexadecimal bytes: nobody can compare them against an address they know.           |
| Nothing returns | no `change` key           | `"change":0`: two texts for one payment, and the script would have to refuse one.  |
| Version         | in the `domain` string    | A separate key: a reader who ignores it would still sign a text of another layout. |

## Vectors

The same vectors are read by the Node tests and the Aiken tests. Each one gives the spent output, the payment,
the change, the exact text, and signatures by a fixed test key: over the text, over the text with one byte
changed, and by another key over the text.

The complete file is [signed-text-v1.json](vectors/signed-text-v1.json).
