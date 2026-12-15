# Wallet address layout (version 1)

## Who this is for

Anyone who has to compute a wallet's address without asking a running program: the `sckw` command line, an
integrator checking what a user was told to fund, or an auditor confirming that an address belongs to a given
identity. You hold the nine parameters of a wallet; you want its script hash and its address.

You get one answer for one set of parameters. Change one byte of one parameter and you get another wallet.

## The parameters

| Field                      | Meaning                                                                                                            | Constraint                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `network`                  | `0` for a test network, `1` for mainnet                                                                            | equals the network nibble of the address                                                |
| `statePolicy`              | the registry's state policy, also the policy of every representative asset                                         | 28 bytes                                                                                |
| `seed`                     | the output the registry's creation consumed (transaction id and output index)                                      | its state preimage, with `applicationPolicy`, hashes to the registry's state token name |
| `identifier`               | the identity's qualified CESR text                                                                                 | non-empty printable ASCII                                                               |
| `checkpointCredential`     | the script hash of the checkpoint validator                                                                        | 28 bytes; never read from a candidate output                                            |
| `windowMilliseconds`       | how long a checkpoint must have lived before a payment may rely on it                                              | zero or more                                                                            |
| `applicationPolicy`        | the application policy of the registry's release: the registry's name is the hash of the seed together with it     | 28 bytes; with the seed it gives the registry's name                                    |
| `attestationPolicy`        | the freshness attestation policy of the registry, as `ckeri attestation publish` and `read` print it (`policy-id`) | 28 bytes                                                                                |
| `attestationWindowMinutes` | how many minutes after the instant an attestation states a payment may still rely on it                            | a whole number, one or more                                                             |

The address is the script's payment credential with a stake part the user may choose. The stake part is not a
parameter: the same script serves every stake part, and the script treats them as one wallet when it counts
inputs.

## From parameters to address

```mermaid
flowchart LR
    parameters["Nine parameters"] -->|"one Plutus data value, constructor 0, fields in the order above"| data["Parameter data"]
    data -->|"applied to the compiled script as a data constant"| script["Applied script"]
    script -->|"blake2b-224 of the tag byte 3 and the script bytes"| hash["Script hash"]
    hash -->|"header byte, hash, optional stake hash, bech32"| address["Wallet address"]
```

The data value is the CBOR of Plutus data as the ledger writes it: a constructor with nine fields, byte strings
over 64 bytes in chunks, non-empty lists and constructor fields with indefinite length. The application is the
one `aiken blueprint apply` performs, and the layout tests compare the script hash and the address with the ones
Aiken computes for the same parameters.

| Stake part     | Header byte             | Bytes after the header                      |
| -------------- | ----------------------- | ------------------------------------------- |
| none           | `0x70` plus the network | the script hash                             |
| a stake key    | `0x10` plus the network | the script hash, then the stake key hash    |
| a stake script | `0x30` plus the network | the script hash, then the stake script hash |

The text of the address is bech32 with the prefix `addr_test` on a test network and `addr` on mainnet.

## What was decided

| Decision                                                                  | Chosen                                                       | Rejected, and why                                                                                                                                                                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The release's application credential and state program                    | not parameters                                               | Adding them. The script's checkpoint rule reads them only to compare its own trusted context with itself, so they would add bytes to the script and no check.                                                                |
| The release's application policy                                          | a parameter, `applicationPolicy`                             | Leaving it empty, as the first layout did: the registry's name is the hash of the seed and this policy, so an empty one names another registry than the one `ckeri` deploys.                                                 |
| The registry's name, which an attestation carries in its `registry` field | computed by the script from the seed and `applicationPolicy` | A parameter of its own: the checkpoint rule already derives the name from the same two values, and a second value could disagree with it. The name is the one the release derives for the registry; `ckeri` prints the same. |
| The attestation window                                                    | minutes, in the parameters                                   | Milliseconds: the wallet's own window (`windowMilliseconds`) is the checkpoint's waiting time; the attestation window is a person's choice of minutes, and two windows are two wallet addresses.                             |
| Nine values as one record                                                 | one constructor with nine fields                             | Nine separate script arguments: nine applications to reproduce for every wallet, with no gain.                                                                                                                               |
| The identifier                                                            | its CESR text as bytes                                       | A number: the consumer rule derives the number from the text, so the text is what a person can read and compare.                                                                                                             |
| The checkpoint credential                                                 | a parameter                                                  | Reading it from the output that claims to be the checkpoint: a forged output would then name its own validator.                                                                                                              |
| The stake part                                                            | outside the parameters                                       | A parameter: the script hash, and with it every vector, would change with each stake choice.                                                                                                                                 |

A registry whose name was made without the application policy, as the wallet 0.2.0 layout assumed, has other names than the ones this layout
derives: this wallet finds neither the checkpoint of its identities nor an attestation of them, so a registry made under that naming is not
readable by this wallet.

## Vectors

The vectors below are written by the generator in this repository from the layout code and the compiled script,
and the checks regenerate them on every change: a changed script gives new hashes, and the check fails until the
vectors are regenerated and committed. Each vector gives the parameters, their data value, the stake part, the
script hash and the address. The Aiken tests read the same file and check that the script's own parameter type
serialises to the same data value. The values of `applicationPolicy` and `attestationPolicy` in the vectors are fixed illustrative bytes, not those of a deployed registry.

```json
--8<-- "vectors/wallet-address-v1.json"
```
