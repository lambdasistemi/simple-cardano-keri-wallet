# User guide

## Who this is for

You hold a KERI identity in the Veridian wallet and have registered it on Cardano with `ckeri`. You want a Cardano address whose
funds only that identity can move, and a command that pays from it. This page takes you from nothing to a confirmed payment on the
preprod network: install the program, write its two settings files, fund the address, look at the funds, and pay.

What you see when it works is a QR code in the terminal, a Veridian screen that shows the payment field by field, and a transaction
on the explorer. What you see when it is refused is one line saying what is wrong and what to do.

```mermaid
sequenceDiagram
    participant You
    participant S as sckw
    participant K as Koios
    participant V as Veridian
    participant C as Cardano
    You->>S: sckw pay --to ADDRESS --amount LOVELACE
    S->>K: read the wallet's outputs and the identity's checkpoint
    S->>C: merge the ADA-only outputs into one (several outputs only)
    S->>V: the payment text, as a link and a QR code
    V->>You: the payment, field by field
    You->>V: approve
    V->>S: the signature of the text
    S->>S: check it against the checkpoint's current key
    S->>K: evaluate the transaction with the real script
    S->>C: submit it, then wait until it is confirmed
```

## What you need

| You need              | Why                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Nix with flakes       | the program and the compiled script are one package: `nix run github:lambdasistemi/simple-cardano-keri-wallet#sckw`            |
| A Singular vault      | its key pays the fee and stands as collateral; the same vault Singular writes, opened with the same passphrase                 |
| A registered identity | the identifier, the registry's state policy and seed, and the checkpoint validator's script hash, all of which `ckeri` reports |
| A Koios address       | `https://preprod.koios.rest/api/v1` for preprod                                                                                |

## Install

```sh
nix run github:lambdasistemi/simple-cardano-keri-wallet#sckw -- --version
```

The first line it prints names the version and the commit it was built from. The same line opens every `--help`.

## Configure

The program reads the settings Singular reads, from the same file. In the folder you run it from, `singular.json` holds the chain
address, the network and the vault:

```json
{
  "koios-url": "https://preprod.koios.rest/api/v1",
  "network-magic": 1,
  "vault": "alice.vault"
}
```

Any other key of that file is ignored, so the same file serves Singular and `ckeri`. A key that names a passphrase is refused: the
passphrase is typed when asked, or read from a descriptor with `--passphrase-fd`, and is never an argument or a file setting.

The wallet's own settings are in `sckw.json` beside it. They are the parameters of the wallet address, so the same file always gives
the same address:

```json
{
  "identifier": "EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y",
  "state-policy": "7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f",
  "seed": "1cde4118536067ab99cf0e26da5c64b91133e5d4ed62ef55a247518a30991e77#1",
  "checkpoint-credential": "0670d0e4ca3769fbc0dda042d8e7392f648c1229d16a816adb996d22",
  "window-milliseconds": 300000
}
```

| Key                         | Meaning                                                                                                                                                          |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identifier`                | the identity's qualified identifier                                                                                                                              |
| `state-policy`              | the registry's state policy, which is also the policy of every representative asset                                                                              |
| `seed`                      | the output the registry's creation consumed: transaction id, `#`, output index                                                                                   |
| `checkpoint-credential`     | the script hash of the checkpoint validator; the program refuses to start when the live holder of the identity's representative asset sits at another credential |
| `window-milliseconds`       | how long a checkpoint must have lived before a payment may rely on it                                                                                            |
| `stake-key`, `stake-script` | optional: a stake part for the wallet address                                                                                                                    |

A missing setting is refused in one line that names the flag, the variable and the key that would give it. The settings of
`singular.json` come from a flag first, then a variable (`SINGULAR_KOIOS_URL`, `SINGULAR_NETWORK_MAGIC`, `SINGULAR_VAULT`,
`SINGULAR_CONFIG`), then the file; the wallet file is `--wallet` or `SCKW_WALLET`.

## Fund the address

`sckw balance` prints the wallet address first. Send ADA there from any wallet. The vault needs ADA of its own, at its own address, in
at least one plain output: that output pays the fee and stands as collateral.

## See the funds

```sh
sckw balance
```

On preprod, after the payment below:

```text
wallet address: addr_test1wp8dxelqs77z2pjp0d7kke4e0ejygn85a5n68xww096dr9q3sss9m
outputs:
  fb0f9ff390d02bb517b1c9372b71ee74f9abb68d4c87fd54812a1a7a4e0eaac4#1  15000000 lovelace
checkpoint: usable (current key DMgYVLrd…)
```

The last line is the state of the identity's checkpoint as the script would judge it now. It is one of these:

| State                  | What it means for a payment                                                      |
| ---------------------- | -------------------------------------------------------------------------------- |
| usable                 | a payment can go through; the line names the first characters of the current key |
| frozen, poisoned       | no payment goes through until a rotation lands                                   |
| too young until a time | the checkpoint has not yet lived for the wallet's window                         |
| awaiting termination   | the identity is being closed                                                     |
| no checkpoint          | the identity holds none, so the funds stay locked                                |
| unsupported keys       | version 1 pays only for one current key and a threshold of one                   |

## Pay

```sh
sckw pay --to addr_test1vzdqjmt98smx8my6f5uum0szghuy8ff2hep2e64a9w2pehgnv4mdx --amount 5000000 --passphrase-fd 3 3<passphrase.txt
```

The program plans everything it can refuse before it sends anything: the destination, the checkpoint, the amount against the wallet's
ADA-only outputs, and the change against the minimum an output must hold. When the wallet holds several ADA-only outputs it then
merges them into one and waits until the merge is confirmed, because the text you sign names one output and that output must exist.

This is what it printed on preprod, with the QR code left out. The wallet held three ADA-only outputs, so it merged them first; with one output the merge lines are absent:

```text
merging 3 outputs of the wallet into one
submitting 1fe9b8bfb5a6ebc44eea499606b5d5b16c01e292661e398217565d818d5e669c (https://preprod.cexplorer.io/tx/1fe9b8bfb5a6ebc44eea499606b5d5b16c01e292661e398217565d818d5e669c)
merge transaction 1fe9b8bfb5a6ebc44eea499606b5d5b16c01e292661e398217565d818d5e669c submitted; waiting for it to confirm
asking the wallet app to sign: {"domain":"simple-cardano-keri-wallet/unlock/1","spend":"1fe9b8bfb5a6ebc44eea499606b5d5b16c01e292661e398217565d818d5e669c#0","payment":4000000,"to":"addr_test1vzdqjmt98smx8my6f5uum0szghuy8ff2hep2e64a9w2pehgnv4mdx","change":15000000}
█ ▄▄▄▄▄ █▄▀ ▀  ▄▄▀███▄█ ▄▄▄▄▄ █
█ █   █ █   █▀█▀▀▄▀▄█▀█ █   █ █
█ █▄▄▄█ █▄█▀ ▄▀▄▀ ▄▀ ▀█ █▄▄▄█ █
█▄▄▄▄▄▄▄█▄█ █ █▄▀ ▀ ▀ █▄▄▄▄▄▄▄█
█▄   ██▄█ █ ▄  ▀ ▄▄▄ ▄ █▀ ▄ █ █
█▄▄▄ ▀▄▄ ▄  ▄▄▄██▄██▀█ ▀█▄▄▄ ██
██▀ █▀█▄ ▀ ▄▀ █  ▄▀▀ ▄█▀▄▄▄▀▄▀█
█▄█▄▀ █▄██▄█ █▄▀▀ █▄▄▀█▀██▄█ ▄█
██ ▄▀█▀▄ ▄ ██▄█ ██▄▄   █ █▄█▄▀█
█▄███▄▀▄ ▄▀█▀█  ▄▄ ▀▀▀ ▀██▀ █▀█
██▄▄▄█▄▄▄ ▀███▄▄ ▀▄▄▀ ▄▄▄ ▀▄▀ █
█ ▄▄▄▄▄ ██▄█▀▀▀ ▀▄█▄█ █▄█ ██▄██
█ █   █ █▀▀█ █▀█▄▀▄█▀  ▄▄▄▄▄▄▀█
█ █▄▄▄█ █  ██ ▀▄▀ ▄▄▄ ▀▄▄█ ▄▀▄█
link for the wallet app: bDcyP6vzZVHSEksBiZLy3sSerUGvoLGYD5
waiting up to 900 seconds for the wallet app to connect and sign
submitting fb0f9ff390d02bb517b1c9372b71ee74f9abb68d4c87fd54812a1a7a4e0eaac4 (https://preprod.cexplorer.io/tx/fb0f9ff390d02bb517b1c9372b71ee74f9abb68d4c87fd54812a1a7a4e0eaac4)
payment transaction fb0f9ff390d02bb517b1c9372b71ee74f9abb68d4c87fd54812a1a7a4e0eaac4 submitted; waiting for it to confirm
merge transaction: 1fe9b8bfb5a6ebc44eea499606b5d5b16c01e292661e398217565d818d5e669c (https://preprod.cexplorer.io/tx/1fe9b8bfb5a6ebc44eea499606b5d5b16c01e292661e398217565d818d5e669c)
transaction id: fb0f9ff390d02bb517b1c9372b71ee74f9abb68d4c87fd54812a1a7a4e0eaac4
explorer: https://preprod.cexplorer.io/tx/fb0f9ff390d02bb517b1c9372b71ee74f9abb68d4c87fd54812a1a7a4e0eaac4
```

Veridian's web build took the link through its camera fallback, the field "Paste contents", and showed the text of the payment one
field to a line. Approving it asks for the PIN.

![Veridian's approval screen: the domain, the spent output, the payment, the destination and the change](images/veridian-sign-request.png)

The program checks the signature against the identity's current key, as the checkpoint on chain records it, before it builds
anything. A signature by another key is refused there, in one line naming the first characters of the checkpoint's key. Only then does
it build the transaction, evaluate it through Koios, sign it with the vault's key, submit it and wait.

## What was recorded on preprod

The run above was made with the program packaged from the pushed commit: `sckw --version` printed `sckw 0.1.0 (commit 9cb3924)`.
Everything below is that run.

| What                                                                       | Transaction                                                                                                     | Cost                                                                                              |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Two more outputs sent to the wallet, 6 and 5 ADA, beside the 8 ADA it held | [e0995215…](https://preprod.cexplorer.io/tx/e09952159b65bd3d29c9378ad76266c260fc77c9433c7c46967b738d497b68b8)   |                                                                                                   |
| The merge of the three outputs into one of 19 ADA                          | [1fe9b8bf…](https://preprod.cexplorer.io/tx/1fe9b8bfb5a6ebc44eea499606b5d5b16c01e292661e398217565d818d5e669c)   | fee 666,526 lovelace, 9,927 bytes                                                                 |
| The payment of 4 ADA, with 15 ADA back to the wallet                       | [fb0f9ff3…](https://preprod.cexplorer.io/tx/fb0f9ff390d02bb517b1c9372b71ee74f9abb68d4c87fd54812a1a7a4e0eaac4)   | fee 919,232 lovelace, 9,970 bytes; the script used 3,827,248 memory units and 1,229,459,932 steps |
| The identity's checkpoint                                                  | [43515e75…#0](https://preprod.cexplorer.io/tx/43515e75f5b670c95fb0b0f3d2d19c0a14bb4f405f6a2c382c895083614b55bd) | read as a reference input, never spent                                                            |

The script's refusals were recorded as failed evaluations of that payment and of variants of it, through Koios, by the tool of the
same commit. The inputs of a confirmed payment are spent, so each evaluation is given them as additional outputs; the control is the
confirmed payment itself, which passes with the same cost. The complete answers are in
[preprod-refusals.json](evidence/preprod-refusals.json). Earlier runs, each labelled with the build it was made by, are kept in
[the earlier runs](evidence/preprod-earlier-runs.json); this page does not rely on them.

| Evaluated                                                           | Answer                                                       |
| ------------------------------------------------------------------- | ------------------------------------------------------------ |
| The confirmed payment, unchanged                                    | accepted: the script used 3,827,248 memory units             |
| The same payment signed over the same text by another key           | refused: the script failed to evaluate to a positive outcome |
| Two wallet outputs spent in one transaction under the one signature | refused, the same way                                        |
| The same payment reading a copy of the checkpoint, unchanged        | accepted: the control of the substitution                    |
| The same payment reading that copy with its datum marked frozen     | refused, the same way                                        |

The checkpoint cannot be frozen on preprod with the registry tool available (`ckeri` 0.6.0), so the frozen case marks the datum in
the evaluation instead. The provider refuses an extra output that overlaps one on the ledger, so the evaluated copy sits at a
reference the ledger does not know and the transaction is made to read it. The script does not tell which condition refused: it
returns no trace. Each refusal is told from the others, and from a failure of the tools, by its control: the same transaction with
that one thing right is accepted at the same cost.

## A stranger can make a payment fail

Anyone can send an ADA-only output to the wallet address and have it merged with yours. The output a signature names then no longer
exists. If that happens before you approve, `sckw pay` has merged first, and the text names the merged output, so nothing is lost. If
it happens after you approved, the transaction is refused when it is evaluated or submitted, with a sentence, and nothing of yours
moves: run `sckw pay` again, which reads the chain again, merges if there are several outputs, and shows you the text of the output
that exists now. This is accepted and documented, not prevented: each attempt leaves at least the minimum ADA of an output with you,
and only a signature by your identity moves funds. Nobody can take funds this way; they can make you sign twice.

## When something stops half way

Before a transaction is handed to the provider the program prints its id and a link, `submitting <id>`. The merge is a transaction
of its own and stays on chain even when a later step refuses, for instance a wallet app that does not answer in time or a signature by
another key. The wallet then holds one output instead of several; the next `sckw pay` finds it, merges nothing, and asks you to sign
the text of that output.

A refusal that comes after a transaction was handed over names each one by its id and says how far it is known to have got: a merge
that was confirmed, a merge not yet known to be confirmed, a payment that may still confirm. When the provider's answer was lost, or
named another transaction, the sentence is that the outcome of that transaction is unknown, and where to check it. In every such
case, before approving again, check the transaction id the program printed at the explorer link it printed. Approve again only when that
transaction is shown as failed, or as absent after its validity window has passed, or when `sckw balance` shows the spent output still at
the address: `sckw balance` lists the current outputs and cannot look a transaction up by its id. A transaction that was handed over is
never reported as unsent.

## When it refuses

Every refusal is one line on standard error and exit status 1; a mistake in the command line is exit status 2 with a pointer to the
command's help. The ones you will meet:

| Refusal says                                                                      | What to do                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| no chain address, no network, no wallet settings, no vault                        | give the flag, the variable or the key it names                                                                                                                                                                                                             |
| the vault could not be opened with that passphrase                                | the passphrase, or the file, is wrong; nothing was asked of the chain                                                                                                                                                                                       |
| the live holder of the identity's representative asset sits at another credential | correct `checkpoint-credential` in `sckw.json`                                                                                                                                                                                                              |
| the identity's checkpoint does not allow a payment                                | the state it names; see the table above                                                                                                                                                                                                                     |
| the wallet can pay at most N lovelace now                                         | only ADA-only outputs are spent; pay less                                                                                                                                                                                                                   |
| the change would be below the minimum                                             | pay exactly the total, or leave at least the minimum                                                                                                                                                                                                        |
| the destination has a pointer stake part                                          | the script cannot write it into the signed text; use a base or enterprise address                                                                                                                                                                           |
| the signature does not verify under the identity's current key                    | the wallet app signed with another key or another identity. A merge that came before it is confirmed and stays; no payment was built or sent. Run the command again with the identity's own wallet app: it finds one output, merges nothing, and asks again |
| the wallet app did not sign within N seconds                                      | run the command again, or raise `--timeout`                                                                                                                                                                                                                 |
| the merge M was confirmed; no payment was submitted                               | the merge is done and stays; run the command again                                                                                                                                                                                                          |
| the outcome of the merge or payment P is unknown                                  | check P at the explorer link given; approve again only when it is shown as failed or absent after its validity window, or `sckw balance` still shows the spent output                                                                                       |
| the payment P was submitted and may still confirm                                 | check P at the explorer link given; approve again only when it is shown as failed or absent after its validity window, or `sckw balance` still shows the spent output                                                                                       |

## The program's own help

Quoted from the program, and checked against it on every change.

<!-- quoted from the program: sckw --help -->

```text
The simple Cardano KERI wallet: funds locked by a script that pays only on a signature
from the current key of a KERI identity registered on Cardano.

Usage: sckw COMMAND [OPTIONS]

Commands:
  balance  show the wallet address, its outputs and whether the identity's checkpoint allows a payment
  pay      pay from the wallet, approved by a signature from the identity's wallet app

Options:
  --version  print the version and the commit this build comes from
  --help     print this text; `sckw COMMAND --help` describes one command

Settings come from a flag, then a variable, then singular.json; the wallet's own
settings are in sckw.json. Start with `sckw balance --help` or `sckw pay --help`.
```

<!-- quoted from the program: sckw balance --help -->

```text
Usage: sckw balance [OPTIONS]

show the wallet address, its outputs and whether the identity's checkpoint allows a payment.

Options:
  --koios-url URL         the Koios API base address, for reads, evaluation and submission; variable SINGULAR_KOIOS_URL; key "koios-url" of singular.json
  --network-magic N       the network: 1 for preprod, 2 for preview, 764824073 for mainnet; variable SINGULAR_NETWORK_MAGIC; key "network-magic" of singular.json
  --config FILE           the Singular settings file; variable SINGULAR_CONFIG; default: singular.json in the folder the command runs from, if there is one
  --wallet FILE           the wallet settings file: identifier, state policy, seed, checkpoint credential, window; variable SCKW_WALLET; default: sckw.json in the folder the command runs from
  --blueprint FILE        the compiled script of the wallet (the packaged program sets it); variable SCKW_BLUEPRINT
  --help                  print this text

Example:
  sckw balance

Exit status: 0 done; 1 refused, with the reason on one line; 2 the command line is wrong.
```

<!-- quoted from the program: sckw pay --help -->

```text
Usage: sckw pay --to ADDRESS --amount LOVELACE [OPTIONS]

pay from the wallet, approved by a signature from the identity's wallet app.

Required:
  --to ADDRESS            the destination address of the payment (a base or enterprise address of the wallet's network)
  --amount LOVELACE       how much to pay, in lovelace, as a whole number

Options:
  --vault FILE            the Singular vault whose key pays the fee and stands as collateral; variable SINGULAR_VAULT; key "vault" of singular.json
  --passphrase-fd N       read the vault's passphrase, one line, from this open descriptor; without it the passphrase is typed at a prompt with the echo off
  --timeout SECONDS       how long to wait for the wallet app to sign; default: 600
  --koios-url URL         the Koios API base address, for reads, evaluation and submission; variable SINGULAR_KOIOS_URL; key "koios-url" of singular.json
  --network-magic N       the network: 1 for preprod, 2 for preview, 764824073 for mainnet; variable SINGULAR_NETWORK_MAGIC; key "network-magic" of singular.json
  --config FILE           the Singular settings file; variable SINGULAR_CONFIG; default: singular.json in the folder the command runs from, if there is one
  --wallet FILE           the wallet settings file: identifier, state policy, seed, checkpoint credential, window; variable SCKW_WALLET; default: sckw.json in the folder the command runs from
  --blueprint FILE        the compiled script of the wallet (the packaged program sets it); variable SCKW_BLUEPRINT
  --help                  print this text

A payment first merges the ADA-only outputs of the wallet when there are several, then shows a
QR code and a link for the wallet app, waits for its signature, checks it against the identity's
current key, and only then builds, evaluates and submits the transaction.

Example:
  sckw pay --to addr_test1vzswt08580yuq89mf0zkgdy8g23ex25zaxuv0h68e4mmhxgs248vm --amount 5000000 --passphrase-fd 3 3<passphrase.txt

Exit status: 0 done; 1 refused, with the reason on one line; 2 the command line is wrong.
```

## What version 1 does not do

Identities with several current keys or a threshold above one, a deadline in the signed text, recovery of funds after a conviction, a phone scanning the QR code, and tokens in the payment. Outputs that carry tokens stay at the wallet address and are not spent.
