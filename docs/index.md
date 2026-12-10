# Simple Cardano KERI wallet

## Who this is for

A person whose identity lives in the Veridian wallet and is registered on
Cardano with `ckeri` can keep funds at a Cardano address that only that
identity can unlock. The program is `sckw`.

You run `sckw pay`, Veridian shows the payment field by field, you approve
it, and the payment goes out. Nobody else can move the funds: the script at
the address checks the signature against the identity's current key, as the
identity's checkpoint on Cardano records it.

The [user stories](what-the-wallet-does.md) say what you see when a payment
goes through and what you see when it is refused.

## How the pieces fit

```mermaid
flowchart LR
    person["You"] -->|"sckw pay"| cli["sckw command line"]
    cli -->|"payment text, as a QR link"| veridian["Veridian wallet"]
    veridian -->|"signature of that text"| cli
    cli -->|"transaction"| chain["Cardano"]
    chain -->|"spends from"| script["Wallet script address"]
    script -.->|"reads, as reference input"| checkpoint["Identity checkpoint, registered with ckeri"]
```

The command line builds the transaction and carries the approval. The
decision to let funds leave is the script's: it reads the identity's
checkpoint and accepts only a signature by the identity's current key over
exactly the payment the transaction makes.

## Status

This site grows with the wallet. At this point the repository holds the
build, the checks and an empty script and command line; the next steps add
the script, then the command line, then a payment on the preprod network.
