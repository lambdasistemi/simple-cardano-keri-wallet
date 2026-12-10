# Data

## Wallet parameters (applied to the script; fix its address)

| field | meaning | constraint |
|---|---|---|
| network | network discriminator | equals the address header's network |
| state policy | the registry's state policy (the policy of its state token and of every representative asset) | the registry's released value |
| seed | the registry's creation seed (an output reference) | its state preimage hashes to the registry's state token name |
| identifier | the KERI identifier's qualified CESR text | non-empty ASCII |
| checkpoint credential | the checkpoint validator's script hash | never taken from a candidate output |
| juvenility window | milliseconds a checkpoint must have lived | zero or more |

The wallet address is the script's payment credential with an optional stake
part the user chooses; the stake part is not a parameter.

The release's application policy, application credential and state program
are not parameters. On chain the consumer rule reads them only when it
compares the trusted context with the resolved one, and the script's trusted
context is its own parameters, so they would add bytes and no check.

## Redeemer

Two forms: a signed spend carrying the 64 signature bytes and the indices
the script needs to find the payment and change outputs; a merge carrying no
signature. Exact layout: `redeemer-layout`.

## Signed text

Fields, in order: domain string with version, spent output reference,
payment (lovelace and destination address), change (lovelace, or absent when
nothing returns). Exact layout: `signed-text-layout`.

## Settings

- `singular.json`: read for the Koios address, the network and the vault
  path (keys as Singular publishes them).
- The wallet's own file: the wallet parameters above and the stake part.
- Passphrase: typed without echo, or read from a named file.

## Invariants

- The parameters, the address and the script hash correspond one to one
  through `wallet-address-layout`.
- The signed text is a function of the transaction; the redeemer indices
  only locate outputs, they never change the text.
