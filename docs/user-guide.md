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
| The program           | a Mac with Apple Silicon or a Linux machine on x86_64, and no other software: see [Install](#install)                          |
| A Singular vault      | its key pays the fee and stands as collateral; the same vault Singular writes, opened with the same passphrase                 |
| A registered identity | the identifier, the registry's state policy and seed, and the checkpoint validator's script hash, all of which `ckeri` reports |
| A Koios address       | `https://preprod.koios.rest/api/v1` for preprod                                                                                |

## Install

`sckw` needs no Nix. Pick what matches your machine.

### macOS on Apple Silicon

```sh
brew install lambdasistemi/tap/sckw
sckw --version
```

The command taps `lambdasistemi/tap` and installs `sckw` from it; Homebrew trusts that formula, and only that one, because you
named it in full. Homebrew downloads the tarball of the release, checks its sum, and links `sckw` into its `bin` folder. The
program carries its own Node runtime and the compiled script. `brew upgrade sckw` brings a later release.

### Linux on x86_64

Download one of the three files from the [releases page](https://github.com/lambdasistemi/simple-cardano-keri-wallet/releases/latest);
`VERSION` is the number of the release, for example `0.2.0`.

| File                                 | For                          | Install                                            |
| ------------------------------------ | ---------------------------- | -------------------------------------------------- |
| `sckw-VERSION-x86_64-linux.deb`      | Debian, Ubuntu and their kin | `sudo apt install ./sckw-VERSION-x86_64-linux.deb` |
| `sckw-VERSION-x86_64-linux.rpm`      | Fedora, RHEL and their kin   | `sudo dnf install ./sckw-VERSION-x86_64-linux.rpm` |
| `sckw-VERSION-x86_64-linux.AppImage` | any distribution             | `chmod +x` the file and run it                     |

The DEB and the RPM put the program and the libraries it needs under `/opt/sckw`, writable by root alone, and link `sckw`
into `/usr/bin`; nothing else on the machine changes and Nix itself is not installed. Remove the package with `sudo apt remove
sckw` or `sudo dnf remove sckw`. On a machine that has Nix and the package of release 0.3.0 or earlier, the installation
stops before it changes anything and prints the commands to run first.

The AppImage is one file that carries the same store. To run, it needs unprivileged user namespaces, which a desktop
distribution allows and a default container or a hardened kernel may not; where they are refused it prints `cannot unshare`,
and the DEB or the RPM is the way. It mounts itself with FUSE; where FUSE is missing, run it with `--appimage-extract-and-run`,
which unpacks it to a temporary folder first:

```sh
./sckw-VERSION-x86_64-linux.AppImage --appimage-extract-and-run --version
```

### With Nix

```sh
nix run github:lambdasistemi/simple-cardano-keri-wallet#sckw -- --version
```

### Check what you downloaded

Each release carries one file of sums per platform, `sckw-VERSION-x86_64-linux.SHA256SUMS` and
`sckw-VERSION-aarch64-darwin.SHA256SUMS`. Put it beside the file you downloaded and name the file you want checked, so that the
result is about that file and no other:

```sh
grep ' sckw-VERSION-x86_64-linux.deb$' sckw-VERSION-x86_64-linux.SHA256SUMS | sha256sum --check -   # Linux
shasum -a 256 --check sckw-VERSION-aarch64-darwin.SHA256SUMS                                          # the macOS tarball
```

Each prints the name of the file followed by `OK`. `FAILED` means the file is not the one the release published, and a missing
file is reported as an error: download it again. Homebrew does this check itself on every install.

### Pre-releases

Before a release, a pre-release tagged `vX.Y.Z-rc.N` carries the same files for trying out. It is marked as a pre-release on the
releases page and does not count as the latest release. On macOS it installs as a separate formula, which never replaces `sckw`:

```sh
brew install lambdasistemi/tap/sckw-dev
```

The first line `sckw --version` prints names the version and the commit the program was built from.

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

A paid Koios tier gives a token. Name the file that holds it with the key `koios-token-file` of that file, the variable
`SINGULAR_KOIOS_TOKEN_FILE` or `--koios-token-file`, and every request to Koios carries it as `Authorization: Bearer`; `ckeri` and
`singular` read the same key. The file holds the token alone, and white space around it is ignored. A relative path is taken from the
folder you run from. A file that cannot be read, or whose content is not a token (at least 32 characters of letters, digits and `-._~+/`, then
optional `=` padding, and not hexadecimal digits only), is refused by name before any request, and the token is never printed. Without the setting no token is sent.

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
  "window-milliseconds": 300000,
  "application-policy": "c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1",
  "attestation-policy": "a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7a7",
  "attestation-window-minutes": 15
}
```

| Key                          | Meaning                                                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identifier`                 | the identity's qualified identifier                                                                                                                              |
| `state-policy`               | the registry's state policy, which is also the policy of every representative asset                                                                              |
| `seed`                       | the output the registry's creation consumed: transaction id, `#`, output index                                                                                   |
| `checkpoint-credential`      | the script hash of the checkpoint validator; the program refuses to start when the live holder of the identity's representative asset sits at another credential |
| `window-milliseconds`        | how long a checkpoint must have lived before a payment may rely on it                                                                                            |
| `application-policy`         | the application policy of the registry's release: the registry's name is the hash of the seed together with it (28 bytes in lowercase hexadecimal)               |
| `attestation-policy`         | the freshness attestation policy of the registry, as `ckeri attestation publish` and `read` print it (`policy-id`)                                               |
| `attestation-window-minutes` | how many minutes after the instant an attestation states a payment may still rely on it; one or more                                                             |
| `stake-key`, `stake-script`  | optional: a stake part for the wallet address                                                                                                                    |

A missing setting is refused in one line that names the flag, the variable and the key that would give it. The settings of
`singular.json` come from a flag first, then a variable (`SINGULAR_KOIOS_URL`, `SINGULAR_KOIOS_TOKEN_FILE`, `SINGULAR_NETWORK_MAGIC`,
`SINGULAR_VAULT`, `SINGULAR_CONFIG`), then the file; the wallet file is `--wallet` or `SCKW_WALLET`.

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
  48519dea4e5c9ba433546d62596c831ac3149297f8c0ae3779ca30e5a9999d67#1  22000000 lovelace
checkpoint: usable (current key DMgYVLrd…)
chain tip: slot 141243857 (2026-12-10T18:24:17Z)
```

The checkpoint line is the state of the identity's checkpoint as the script would judge it now, and the chain tip line is the slot and the time of the chain the answer was read at. The state is one of these:

| State                  | What it means for a payment                                                      |
| ---------------------- | -------------------------------------------------------------------------------- |
| usable                 | a payment can go through; the line names the first characters of the current key |
| frozen, poisoned       | no payment goes through until a rotation lands                                   |
| too young until a time | the checkpoint has not yet lived for the wallet's window                         |
| awaiting termination   | the identity is being closed                                                     |
| no checkpoint          | the identity holds none, so the funds stay locked                                |
| unsupported keys       | version 1 pays only for one current key and a threshold of one                   |

## A payment needs a fresh attestation

The script pays only against an attestation: a token on the chain that says the witnesses of your identity, answering at a date,
reported exactly the state your checkpoint holds. `sckw pay` looks at the tokens of the policy named by `attestation-policy`, keeps
those whose facts name this wallet's registry and your identifier, and judges each against the checkpoint as it is now and against
the last instant the payment will be valid: the facts must be those of the checkpoint's state (its establishment event, its keys and
its next-key commitments), and the instant they state, plus `attestation-window-minutes`, must not be earlier than the last instant
the payment is valid. It reads the freshest attestation that passes, as a reference input: the token is read, never spent or burnt, so
one attestation serves every payment while it is young enough. The payment's validity ends no later than the attestation's instant
plus the window, and no later than twenty minutes from the chain tip.

A merge needs no attestation and reads none.

Mint an attestation with `ckeri attestation mint`, from a file of the replies your witnesses signed. The policy is published once per
network with `ckeri attestation publish`, which writes the file `mint` reads as `--attestation-reference`; the commands and the
replies are described on [ckeri's attestation page](https://github.com/lambdasistemi/cardano-keri/blob/main/docs/user/attestation-journey.md).

```sh
ckeri attestation mint --aid "$AID" --replies replies.cesr --attestation-reference attestation-reference.json --vault alice.vault --passphrase-fd 3 3<passphrase.txt
```

When no attestation passes, `sckw pay` refuses before it asks the wallet app to sign, before it merges anything, and before it sends
anything, with one line for each reason that applies:

| The line says                                                                                  | What it means                                                                                                  | What to do                                                       |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| no attestation of this identifier's checkpoint is on the chain                                 | no token of the policy states this wallet's registry and your identifier                                       | mint one with `ckeri attestation mint`                           |
| an attestation names another state of the checkpoint (the state before an advance)             | the checkpoint has advanced since the attestation was minted: its keys are no longer the checkpoint's          | mint a new one after the advance                                 |
| the newest attestation of the checkpoint's state is N minutes old, and the window is M minutes | it names the checkpoint's state, but its instant plus the window is behind the time the payment would be valid | mint a fresh one; or raise the window, which changes the address |

The program judges the attestation again after you have signed: an attestation that ages out, or a checkpoint that advances, while
the wallet app is open is refused before anything is built.

**A known limit.** The wallet asks for no minimum number of witnesses. An attestation built from the reply of one witness counts as
much as one built from every witness, so one lagging or compromised witness is enough to attest a state that is no longer current,
for as long as the window lasts. The window bounds the harm; the number of witnesses is the choice of whoever mints.

**Slots of one second.** The program counts a slot as one second, as the public test networks and mainnet have them, when it
ends a payment's validity at the end of the attestation's window. On a chain whose slots are shorter, as a local development chain's,
the validity ends earlier than the window and the payment is still accepted; on a chain whose slots are longer it would end later, and
the script would refuse it.

**A registry made under the naming of wallet 0.2.0 is not readable by this wallet.** This wallet takes the registry's name, and with
it the asset name of your checkpoint and the name an attestation carries, from the registry's seed together with the application
policy of its release (`application-policy`). A registry created with a release that names its registry without the application
policy has other names: the wallet finds neither its checkpoint nor its attestations, and its funds are not spendable by this wallet.

## Pay

```sh
sckw pay --to addr_test1vzdqjmt98smx8my6f5uum0szghuy8ff2hep2e64a9w2pehgnv4mdx --amount 5000000 --passphrase-fd 3 3<passphrase.txt
```

The program plans everything it can refuse before it sends anything: the destination, the checkpoint, the amount against the wallet's
ADA-only outputs, and the change against the minimum an output must hold. When the wallet holds several ADA-only outputs it then
merges them into one and waits until the merge is confirmed, because the text you sign names one output and that output must exist.

This is what it printed on preprod, with the QR code left out. The wallet held three ADA-only outputs, so it merged them first; with one output the merge lines are absent. Each transaction is announced with its id, a link and the slot after which it can no longer be included:

```text
merging 3 outputs of the wallet into one
submitting 9b86aeb0083a80a92b2e60e48ed27402a44de2a7719b37223d4bf84dc33f39d2 (https://preprod.cexplorer.io/tx/9b86aeb0083a80a92b2e60e48ed27402a44de2a7719b37223d4bf84dc33f39d2), valid until slot 141244359 (2026-12-10T18:32:39Z)
merge transaction 9b86aeb0083a80a92b2e60e48ed27402a44de2a7719b37223d4bf84dc33f39d2 submitted; waiting for it to confirm
asking the wallet app to sign: {"domain":"simple-cardano-keri-wallet/unlock/1","spend":"9b86aeb0083a80a92b2e60e48ed27402a44de2a7719b37223d4bf84dc33f39d2#0","payment":4000000,"to":"addr_test1vzdqjmt98smx8my6f5uum0szghuy8ff2hep2e64a9w2pehgnv4mdx","change":22000000}
█ ▄▄▄▄▄ █   █▄███▀▄▀▀▀█ ▄▄▄▄▄ █
█ █   █ █ ▀▄ █▄▀   ▀█ █ █   █ █
█ █▄▄▄█ █▀██▀▀  ▀▄ ▀▀▀█ █▄▄▄█ █
█▄▄▄▄▄▄▄█▄▀▄█ █ █▄▀▄█ █▄▄▄▄▄▄▄█
█  ▀▀ ▄▄██▀▀▄▀▄▄▄███▄▀██ ▀ ▄ ▄█
█ █▀█▀▄▄▀▄█▀ ▄ ▄▄█▀▀█▀ ██  █▀▄█
██ ██ █▄█▄▀▄█▄ ▀▀ ▄█▄█ █▀▀▄▀▄▄█
█▄█ ▄█▀▄  ▄▄█▀█▀  ▀▀▀█ ▀▀█▄█▀▄█
█ ▄ ██▄▄▄▄██▄▀▄▄▄▀▀███ ▀▀▀█▀▄▄█
███▀█▀▀▄▀▀█▄ ▄ ▄▄▄ ██ ▀ ██▀█▀▄█
█▄▄▄▄▄█▄▄▀ ▄█▄ ▀▀▄██▄ ▄▄▄ ▄▀█▀█
█ ▄▄▄▄▄ █▀▄▀█▀█▀▄▀▀█▀ █▄█ ▀█▀▄█
█ █   █ █▄ ▄▄▀▄▄█▀ ▀▄ ▄▄  ▄██▀█
█ █▄▄▄█ █▀█▄ ▄ ▄▄█▀ █ ▀▀▀█ █  █
link for the wallet app: bNNYe4dmpUaoJXt3iUzt4txZSsXRoGC6Hw
waiting up to 900 seconds for the wallet app to connect and sign
submitting 48519dea4e5c9ba433546d62596c831ac3149297f8c0ae3779ca30e5a9999d67 (https://preprod.cexplorer.io/tx/48519dea4e5c9ba433546d62596c831ac3149297f8c0ae3779ca30e5a9999d67), valid until slot 141244435 (2026-12-10T18:33:55Z)
payment transaction 48519dea4e5c9ba433546d62596c831ac3149297f8c0ae3779ca30e5a9999d67 submitted; waiting for it to confirm
merge transaction: 9b86aeb0083a80a92b2e60e48ed27402a44de2a7719b37223d4bf84dc33f39d2 (https://preprod.cexplorer.io/tx/9b86aeb0083a80a92b2e60e48ed27402a44de2a7719b37223d4bf84dc33f39d2)
transaction id: 48519dea4e5c9ba433546d62596c831ac3149297f8c0ae3779ca30e5a9999d67
explorer: https://preprod.cexplorer.io/tx/48519dea4e5c9ba433546d62596c831ac3149297f8c0ae3779ca30e5a9999d67
```

Veridian's web build took the link through its camera fallback, the field "Paste contents", and showed the text of the payment one
field to a line. Approving it asks for the PIN.

![Veridian's approval screen: the domain, the spent output, the payment, the destination and the change](images/veridian-sign-request.png)

The program checks the signature against the identity's current key, as the checkpoint on chain records it, before it builds
anything. A signature by another key is refused there, in one line naming the first characters of the checkpoint's key. Only then does
it build the transaction, evaluate it through Koios, sign it with the vault's key, submit it and wait.

## Hand your identity to ckeri

`ckeri registry register` and every later `ckeri registry advance` take a file with the key events of your identity. Veridian has no
export for it; what it shares is an OOBI address, and the answer at that address mixes your identity's events with the agent's own
identifiers and other records. `sckw kel` fetches the answer once and keeps only your identity's own inception, rotations and
interactions, byte for byte, with their signatures.

```sh
sckw kel --oobi http://127.0.0.1:3902/oobi/EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y/agent/EHKZ2H8mezWqQY8blGXzVfOTCZk-7HjhbhR89iT-bT21 --out kel.cesr
sckw kel --out kel.cesr
```

The second form shows the QR code and the link of the wallet app, as a payment does; the app gives the identifier and its OOBI address,
and the identifier must be the one the address names. The command needs neither settings file. The file is written whole or not at
all: a refusal leaves whatever was at `--out` as it was. The format of the file is on its [own page](kel-file-layout.md).

## What was recorded on preprod

### A payment that reads a fresh attestation

This record is of a **scripted** identity. A program held the keys of the identity and of its two witnesses and made every step without a
person: it created a registry with `ckeri` 0.8.0, registered the identity, published the attestation policy, funded the wallet, minted an
attestation from key-state replies that its own witnesses signed, and ran the code of `sckw pay`, signing the text with the identity's key
where a wallet app would. It shows the script accepting a real attestation on a real network. It does not show a wallet app, or witnesses
independent of the identity's controller; the payment signed through a wallet app, further down, remains the record of the signing step.

```mermaid
flowchart LR
    A["Create the registry"] --> B["Register the identity"]
    B --> C["Publish the attestation policy"]
    C --> D["Fund the wallet"]
    D --> E["Mint an attestation"]
    E --> F["Merge, then pay,<br/>reading the attestation"]
```

<!-- the list below is written from docs/evidence/preprod-spend.json by the run's tool; edit the record, not the list -->

- The registry's booking attestation published as a reference script: [c42d5a5e…](https://preprod.cexplorer.io/tx/c42d5a5e39e4d7668d7c30fea75a1478d8e40f6e6a9842d914b73c6ce0492a4e), fee 862,637 lovelace
- The registry's application published as a reference script: [f72e3bcb…](https://preprod.cexplorer.io/tx/f72e3bcb39f9b0f9ec9cecaeb9955515c9b5a9e8049f67ae804970ea092df80b), fee 673,921 lovelace
- The registry's state script published as a reference script: [2de28b88…](https://preprod.cexplorer.io/tx/2de28b8855d97f9c3466905809459592f5bafe0dc7a12247bd7829e1c6155d52), fee 530,833 lovelace
- The registry's hash proof published as a reference script: [4574de31…](https://preprod.cexplorer.io/tx/4574de3132c1e00833389e76d20fc067298ecff33030eefb6b46eb644459c9e5), fee 610,209 lovelace
- The registry's chunk certificate published as a reference script: [d4cfd5f0…](https://preprod.cexplorer.io/tx/d4cfd5f04c5d6db8807c5c8bc069b570dc9d45e5d6fcdc0551ea89b0101105dc), fee 520,581 lovelace
- The registry's fact policy published as a reference script: [58839c7b…](https://preprod.cexplorer.io/tx/58839c7b058d8519405739a92886ea5a8efd2d72b5ae21e4b3e159fcdc50ac82), fee 670,753 lovelace
- The registry's change policy published as a reference script: [c9484c32…](https://preprod.cexplorer.io/tx/c9484c3236bb82dc4129abd413520df6aedb66c24a568dcb6b217cf3337f679b), fee 840,593 lovelace
- The registry's checkpoint validator published as a reference script: [a045571d…](https://preprod.cexplorer.io/tx/a045571d1cd57726d4359e33a0913ed01f39c5a1aa9e686c0f13cd9b27bcaa24), fee 626,401 lovelace
- The creation of the registry: its state token is minted: [dba1639f…](https://preprod.cexplorer.io/tx/dba1639f8eff6939c7911fefc86ff9356b3a646a3281ff880e13c4d489276853), fee 597,440 lovelace
- The preparation of the registration: a proof minted into the payer's output: [7b5f4cfa…](https://preprod.cexplorer.io/tx/7b5f4cfa0953241a7642d4e0f9a0d50f14c1f009744adeea2a9c167ff0b359b1), fee 1,184,994 lovelace
- The booking of the identity's registration: [c76b94e6…](https://preprod.cexplorer.io/tx/c76b94e644ede60a1b0fff8af27b480cd27bcce3d1f2f83dc5b4a6e9a90b80ff), fee 1,264,310 lovelace
- The fold that gave the identity its checkpoint: [c9c1730d…](https://preprod.cexplorer.io/tx/c9c1730d9821eef1993309a7b6f41ed3da9b33178745b8134c3cd0f7be95a5f8), fee 732,396 lovelace
- The attestation policy published as a reference script: [8763e8c8…](https://preprod.cexplorer.io/tx/8763e8c8ea5ca0a66f3f295cce749ab85e6b03d32dcce263061d8f6a3a5f8466), fee 601,145 lovelace
- Test ADA sent to the wallet, as three outputs of 10, 6 and 4 ADA: [411d61ce…](https://preprod.cexplorer.io/tx/411d61ce9a8deea6c645db2c38caeb220312f9a532fd952261c15667da6f58f7), fee 169,373 lovelace
- The attestation of the checkpoint, minted from the witnesses' replies: [2891dab6…](https://preprod.cexplorer.io/tx/2891dab628d1e248afa85870115dbf0f0625cdaf0b86af36b9e1fa1dfd17d3ad), fee 610,567 lovelace
- The merge of the wallet's three outputs into one: [d0d9d231…](https://preprod.cexplorer.io/tx/d0d9d231f0c98917a090fcb75b96cebfcaa63c719087c32708c008923f3b930e), fee 788,227 lovelace
- The payment of 4 ADA, signed by the scripted identity, reading the attestation as a reference input: [029ee882…](https://preprod.cexplorer.io/tx/029ee882cf3e9913b5f257e2859135c7f478afc1f5684feb372aac2d3c8b9914), fee 1,110,073 lovelace

The payment is the last line of the list. Read it from the chain, not from this page: it spends one output of the wallet script under the
signed-spend redeemer, lists the attestation made by the attestation transaction and the identity's checkpoint as reference inputs and
spends neither, and its upper bound is no later than the instant the attestation states plus the wallet's window of 15 minutes. The answers
the chain gave for each transaction are kept in [the answers of the chain](evidence/preprod-spend-chain.json), beside
[the record of the run](evidence/preprod-spend.json). A test reads them on every build and fails when an id is edited, when a transaction is
not the kind its line says, or when the payment does not read the attestation as a reference input inside the window.

### The signing step, by a wallet app

The payment below was signed through a person's wallet app. It was made before the script asked for an attestation, so it carries none; it
stays as the record of the signing step, with the refusals that were evaluated against the script of that time. It was made with the program packaged from the pushed commit: `sckw --version` printed `sckw 0.1.0 (commit 32a3d80)`.
Everything below is that run. The balance shown earlier on this page was printed by the program packaged from the later commit
`8f2d9dc`, which adds the chain tip line; the code that merges and pays is the same in both.

| What                                                                        | Transaction                                                                                                     | Cost                                                                                                                          |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Two more outputs sent to the wallet, 6 and 5 ADA, beside the 15 ADA it held | [f03dd8e3…](https://preprod.cexplorer.io/tx/f03dd8e341a8f8efe6c9afb3be724acacadf017ec566f2bcfc277c8622bb09eb)   |                                                                                                                               |
| The merge of the three outputs into one of 26 ADA                           | [9b86aeb0…](https://preprod.cexplorer.io/tx/9b86aeb0083a80a92b2e60e48ed27402a44de2a7719b37223d4bf84dc33f39d2)   | fee 665,233 lovelace, 9,927 bytes; valid until slot 141244359, which the chain reports as the transaction's upper bound       |
| The payment of 4 ADA, with 22 ADA back to the wallet                        | [48519dea…](https://preprod.cexplorer.io/tx/48519dea4e5c9ba433546d62596c831ac3149297f8c0ae3779ca30e5a9999d67)   | fee 919,232 lovelace, 9,970 bytes; valid until slot 141244435; the script used 3,827,248 memory units and 1,229,459,932 steps |
| The identity's checkpoint                                                   | [43515e75…#0](https://preprod.cexplorer.io/tx/43515e75f5b670c95fb0b0f3d2d19c0a14bb4f405f6a2c382c895083614b55bd) | read as a reference input, never spent                                                                                        |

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

Before a transaction is handed to the provider the program prints `submitting <id>`, a link to it, and the slot and time after which it
can no longer be included (every transaction is valid for twenty minutes). The merge is a transaction of its own and stays on chain
even when a later step refuses, for instance a wallet app that does not answer in time or a signature by another key. The wallet then
holds one output instead of several; the next `sckw pay` finds it, merges nothing, and asks you to sign the text of that output.

A refusal that comes after a transaction was handed over names each one by its id and says how far it is known to have got: a merge
that was confirmed, a merge not yet known to be confirmed, a payment that may still confirm. When the provider's answer was lost, or
named another transaction, the sentence is that the outcome of that transaction is unknown. A transaction that was handed over is never
reported as unsent.

Approve again only when both hold: the chain has a block later than the time printed beside the transaction id (the `chain tip` line
of `sckw balance` shows the time of the chain it read, and the explorer shows the latest block), and `sckw balance` still lists the output
the earlier text named. Together they prove the earlier transaction can never be included: it has expired, and the output it would
spend is still there.

## When it refuses

Every refusal is on standard error with exit status 1, one line, or one line for each reason when an attestation is missing; a mistake in the command line is exit status 2 with a pointer to the
command's help. The ones you will meet:

| Refusal says                                                                      | What to do                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| no chain address, no network, no wallet settings, no vault                        | give the flag, the variable or the key it names                                                                                                                                                                                                             |
| the vault could not be opened with that passphrase                                | the passphrase, or the file, is wrong; nothing was asked of the chain                                                                                                                                                                                       |
| the live holder of the identity's representative asset sits at another credential | correct `checkpoint-credential` in `sckw.json`                                                                                                                                                                                                              |
| the identity's checkpoint does not allow a payment                                | the state it names; see the table above                                                                                                                                                                                                                     |
| no attestation, an attestation of another state, or an attestation N minutes old  | see the table in the section on attestations; the line names `ckeri attestation mint`                                                                                                                                                                       |
| the wallet can pay at most N lovelace now                                         | only ADA-only outputs are spent; pay less                                                                                                                                                                                                                   |
| the change would be below the minimum                                             | pay exactly the total, or leave at least the minimum                                                                                                                                                                                                        |
| the destination has a pointer stake part                                          | the script cannot write it into the signed text; use a base or enterprise address                                                                                                                                                                           |
| the signature does not verify under the identity's current key                    | the wallet app signed with another key or another identity. A merge that came before it is confirmed and stays; no payment was built or sent. Run the command again with the identity's own wallet app: it finds one output, merges nothing, and asks again |
| the wallet app did not sign within N seconds                                      | run the command again, or raise `--timeout`                                                                                                                                                                                                                 |
| the merge M was confirmed; no payment was submitted                               | the merge is done and stays; run the command again                                                                                                                                                                                                          |
| the outcome of the merge or payment P is unknown                                  | approve again only when the chain tip printed by `sckw balance` is later than the time given beside P and `sckw balance` still lists the output the earlier text named                                                                                      |
| the payment P was submitted and may still confirm                                 | the same: wait for the time given, then check both conditions before approving again                                                                                                                                                                        |
| no-inception, delegated, out-of-sequence (from `sckw kel`)                        | the answer does not hold a plain key event log of that identifier: no inception, a delegated identifier, or a gap or repeat in the sequence                                                                                                                 |
| unframeable-stream at offset N (from `sckw kel`)                                  | the answer is cut short or holds bytes that are not messages; fetch it again                                                                                                                                                                                |
| fetch-failed, no-oobi-url, identifier-mismatch (from `sckw kel`)                  | the address could not be fetched, names no identifier, or is not the wallet app's identity                                                                                                                                                                  |

## The program's own help

Quoted from the program, and checked against it on every change.

<!-- quoted from the program: sckw --help -->

```text
The simple Cardano KERI wallet: funds locked by a script that pays only on a signature
from the current key of a KERI identity registered on Cardano.

Usage: sckw COMMAND [OPTIONS]

Commands:
  balance  show the wallet address, its outputs, whether the identity's checkpoint allows a payment, and the chain tip it read
  pay      pay from the wallet, approved by a signature from the identity's wallet app
  kel      write an identifier's key event log from its OOBI address, in the file ckeri registry takes

Options:
  --version  print the version and the commit this build comes from
  --help     print this text; `sckw COMMAND --help` describes one command

Settings come from a flag, then a variable, then singular.json; the wallet's own
settings are in sckw.json. Start with `sckw balance --help` or `sckw pay --help`.
```

<!-- quoted from the program: sckw balance --help -->

```text
Usage: sckw balance [OPTIONS]

show the wallet address, its outputs, whether the identity's checkpoint allows a payment, and the chain tip it read.

Options:
  --koios-url URL         the Koios API base address, for reads, evaluation and submission; variable SINGULAR_KOIOS_URL; key "koios-url" of singular.json
  --koios-token-file FILE the file that holds the Koios API token, sent as a bearer token with every request; without it no token is sent; variable SINGULAR_KOIOS_TOKEN_FILE; key "koios-token-file" of singular.json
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
  --timeout SECONDS       how long to wait for the wallet app; default: 600
  --koios-url URL         the Koios API base address, for reads, evaluation and submission; variable SINGULAR_KOIOS_URL; key "koios-url" of singular.json
  --koios-token-file FILE the file that holds the Koios API token, sent as a bearer token with every request; without it no token is sent; variable SINGULAR_KOIOS_TOKEN_FILE; key "koios-token-file" of singular.json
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

<!-- quoted from the program: sckw kel --help -->

```text
Usage: sckw kel --out FILE [OPTIONS]

write an identifier's key event log from its OOBI address, in the file ckeri registry takes.

Required:
  --out FILE              where to write the key event log; nothing is written when the command refuses

Options:
  --oobi URL              the OOBI address of the identifier, whose answer holds its events; without it the wallet app gives it
  --timeout SECONDS       how long to wait for the wallet app; default: 600
  --help                  print this text

One request fetches the OOBI answer, which mixes the identifier's events with the agent's own identifiers and
other records. Only the identifier's own inception, rotations and interactions are kept, byte for byte, with their
signatures. Without --oobi a QR code and a link are shown for the wallet app, which gives the identifier and its OOBI.
A delegated identifier, a gap in the sequence or an answer that cannot be read is refused and nothing is written.

Example:
  sckw kel --oobi http://127.0.0.1:3902/oobi/EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y/agent/EHKZ2H8mezWqQY8blGXzVfOTCZk-7HjhbhR89iT-bT21 --out kel.cesr

Exit status: 0 done; 1 refused, with the reason on one line; 2 the command line is wrong.
```

## What version 1 does not do

Identities with several current keys or a threshold above one, a deadline in the signed text, recovery of funds after a conviction, a phone scanning the QR code, and tokens in the payment. Outputs that carry tokens stay at the wallet address and are not spent.
