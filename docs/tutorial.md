# Tutorial: from a Veridian identity to spending funds locked to it

## Who this is for

You hold a KERI identity in the Veridian wallet app. A registry already exists on Cardano's preprod test network, and you want your
identity in it: test ADA locked to your identity, which only a signature of your identity's current key can move, and which keeps
working after you rotate that key.

This page takes you there with three programs, one step after the other. At the end you have a confirmed payment approved in
Veridian, a rotated key recorded on chain, and a second payment approved with the new key. Each step says what you see when it works,
what can go wrong with the exact message, and what to do.

The programs and what each is for:

| Program    | What it does here                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------- |
| `sckw`     | reads your identity's key event log from Veridian, shows the wallet's funds, pays from them after your approval |
| `ckeri`    | stages the registry's writes (registering your identity, recording a rotation) and reads the checkpoint back    |
| `singular` | creates the vault that holds the Cardano key paying fees, signs what `ckeri` staged, and sends it               |

## The versions this page was run with

The shell of this page is built from the `cardano-keri` release `v0.8.0`, which the wallet's flake pins, and from the `singular` release `v1.2.0`, which that `cardano-keri` release pins. The page was last rehearsed end to end on preprod with the set of the `wallet-0.2.0` tag; the transcript of that run is kept under `docs/evidence`, and the rehearsal is repeated with the release.

| Repository                   | Reference | Commit                                                  | Program        |
| ---------------------------- | --------- | ------------------------------------------------------- | -------------- |
| `simple-cardano-keri-wallet` | `main`    | the commit of the run <!-- x-release-please-version --> | `sckw` 0.2.0   |
| `cardano-keri`               | `v0.8.0`  | `f98ba5155d4f442a2c528192e361b5c7da8cb7c6`              | `ckeri` 0.8.0  |
| `singular`                   | `v1.2.0`  | `e5562680587c098f6d3f82acfdde9f7078c5e05e`              | `singular` 1.2 |

The shell takes `ckeri` and `singular` from the second and third, and `sckw` from `main`. `--version` prints these lines:

```text
ckeri 0.8.0
singular 1.2.0 (commit e5562680587c098f6d3f82acfdde9f7078c5e05e)
```

<!-- x-release-please-start-version -->

```text
sckw 0.2.0 (commit ea53f07)
```

<!-- x-release-please-end -->

A hosted check builds those three programs and fails when this page names a command or a flag they do not have. Everything here is
for test networks only: the registry commands of `ckeri` print `ckeri: not for mainnet` first, also when they succeed, and nothing is wrong
when you see it.

## The journey

```mermaid
flowchart TB
    A["1. Tools and settings<br/>programs, vault, singular.json"] -->|"programs and settings ready"| B["2. Event log<br/>sckw kel, with Veridian"]
    B -->|"kel.cesr"| C["3. Register<br/>ckeri stages, singular signs and sends"]
    C -->|"request booked"| D["4. Fold<br/>ckeri registry fold, ckeri checkpoint"]
    D -->|"identity on chain"| E["5. Lock and spend<br/>fund, sckw balance, sckw pay"]
    E -->|"first payment confirmed"| F["6. Rotate<br/>Veridian, sckw kel, ckeri registry advance"]
    F -->|"new key recorded"| G["7. Pay with the new key<br/>sckw pay"]
```

## What you need

| You need                                    | Why                                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Nix with flakes, on Linux, with a terminal  | it fetches the programs; the first run builds for several minutes; step 1 says how to get it              |
| The Veridian wallet app, with your identity | it shows you each payment and signs it; its cloud agent must be reachable from the computer you type on   |
| About 200 test ADA at your vault's address  | the vault pays fees and the registration deposit, and stands as collateral; the faucet of step 1 sends it |
| About 20 test ADA for the wallet's address  | the funds you lock and spend in step 5                                                                    |

Three things cost real attention. The deposit of a registered identity stays in the identity's checkpoint: the tools describe no way
for you to take it back, so register an identity you want registered. A registration has a clock: the request must be folded
within the registry's process time, six minutes, after it is booked; step 4 says when. And the app's recovery phrase is the only
way back to your identity: the app's home screen asks you to verify your recovery phrase until you have; do it, and write the words
down and keep them somewhere safe. If the phone is lost or reset without them, the identity cannot be used
again: its registration stays on chain, the funds locked to it stay locked, and you start again from a new identity.

## 1. Tools and settings

### Get Nix

Everything below is fetched and run by Nix. If `nix --version` prints a version, and `nix flake --help` does not refuse, you have it.
Otherwise install it with the official installer at `https://nixos.org/download/`, open a new terminal, and enable flakes, the one setting
the commands below rely on:

```sh
mkdir -p ~/.config/nix
echo "experimental-features = nix-command flakes" >> ~/.config/nix/nix.conf
nix --version
```

**You see** a line starting `nix (Nix)`.

| If you see                                               | What to do                                                                                    |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `nix: command not found`                                 | the installer has not run, or this terminal predates it: install it, then open a new terminal |
| `experimental Nix feature 'flakes' is disabled` later on | the setting above is not in the file Nix reads: repeat the `echo` line and try again          |

### Get the programs

Make a folder for everything of this page, and enter the shell of the tutorial: one package of the wallet's flake that holds `sckw`, `ckeri`,
`singular` and the few ordinary tools the page calls, and nothing else. It is taken from `main` until the next release of `sckw`; its `ckeri` and
`singular` are the ones of the releases above.

```sh
mkdir keri-tutorial
cd keri-tutorial
nix shell --accept-flake-config --ignore-env --keep-env-var HOME --keep-env-var TERM 'github:lambdasistemi/simple-cardano-keri-wallet/main#tutorial' --command bash
```

The flag of `nix shell --accept-flake-config` lets Nix use the two binary caches the wallet's flake names (`paolino.cachix.org` and `cache.iog.io`), where these programs are already built. Without it Nix does not use them and builds every program from source, which takes hours. Nix uses the caches only for a user it trusts: if it prints a line saying it ignores an untrusted substituter, add your user name to `trusted-users` in `/etc/nix/nix.conf` and restart the Nix daemon.

Everything below is typed in that shell, in that folder. If you leave the shell, enter it again with the last line above; the values you
copied into it (`ADDRESS`, `AID`, `BOOKING`) are gone with it, so set them again. The shell clears your environment and keeps only `HOME` and `TERM`. Check that all three programs answer:

```sh
ckeri --version
singular --version
sckw --version
```

**You see** the three lines of the versions above, and no others; the `sckw` line names the commit of `main` it was built from, which is not the one of the run. Your prompt has changed, to show the shell you are in.

| If you see                                            | What to do                                                                                     |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `command not found` for `ckeri`, `singular` or `sckw` | you are not inside the shell: leave it with `exit` and enter it again with the last line above |
| a different version line                              | the page was run with the lines above; a newer program may name commands this page does not    |

### Create your vault

The vault is a file holding the Cardano key that pays fees and deposits and stands as collateral. It is locked by a passphrase you
choose and type at a prompt that shows nothing.

```sh
singular wallet create --vault alice.vault --network-magic 1
```

**You see** `New vault passphrase:` and `Confirm vault passphrase:`, then one line, your vault's address, beginning `addr_test1`.
Copy it, and keep it for the commands that follow:

```sh
ADDRESS=<the address the command printed>
```

| If you see                                 | What to do                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------- |
| a refusal naming `alice.vault` as existing | the file is already there and untouched: choose another name, or use that vault |
| the two passphrases differ                 | type them again; nothing was written                                            |

### Fund it from the faucet

Open the Cardano test networks faucet at `https://docs.cardano.org/cardano-testnets/tools/faucet/`, choose **Preprod**, paste the
address, and ask for test ADA. Ask for at least 200. The faucet states its own limits on its page. Nothing in this step is typed
into the terminal.

### Write the settings

`singular.json` names the network, the provider that reads the chain, and the registry. The registry of this page is named by its
state token: the policy of the token the registry keeps its state in, a dot, and the token's name.

```sh
demo-settings --state-token 7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f.7aa55c8565dd61073a04a50a773985193289e3f05909439328560e7acb92d60e
cat singular.json
```

**You see** what was written:

```text
{
  "koios-url": "https://preprod.koios.rest/api/v1",
  "network-magic": 1,
  "state-token": "7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f.7aa55c8565dd61073a04a50a773985193289e3f05909439328560e7acb92d60e"
}
```

Koios is the service the commands read the chain through; the address above needs no token, but a busy provider limits the requests of one
address, and the section "When Koios says too many requests" below says what to do then. Every later `ckeri` command and
`singular submit` reads this file, so the chain and the registry are typed once.

Make sure the registry answers, before anything is spent. This reads the checkpoint of an identity that is already registered in it:

```sh
ckeri checkpoint --aid EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y
```

**You see** that identity's checkpoint: its identifier, its `current-key`, the transactions that made it, and last
`links: complete`. That is the proof that the registry exists and that the tools read it.

| If you see                      | What to do                                                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `ckeri: missing --state-token`  | `singular.json` is not in the folder you are in: `cd` to the folder of this page                                                             |
| `registry-predates-attestation` | the shell is not the one of the pinned commits: enter it again with the line of this step                                                    |
| a Koios error or a timeout      | the provider is down or slow: run the command again in a minute; if it says too many requests, see "When Koios says too many requests" below |

### When Koios says too many requests

The provider limits how many requests one address may make, and every command of this page reads the chain through it. When the limit
is reached, the commands refuse with a line that ends in `RateLimited Nothing`, for example:

```text
ckeri: registry fold stopped, the provider could not be read: BackendReadFailure "ClientFailure {failureCall = CallAddressUtxos, failureAttempts = 5, failureReason = RateLimited Nothing}"
nothing was submitted; nothing was spent
```

or, from some reads, an uncaught exception, which is printed with a call stack after its two first lines:

```text
ckeri: Uncaught exception ghc-internal:GHC.Internal.IO.Exception.IOException:
user error (the provider could not be read: BackendReadFailure "ClientFailure {failureCall = CallAssetInfo, failureAttempts = 5, failureReason = RateLimited Nothing}")
```

And the provider itself answers `429` with `Too many requests`. Nothing was sent. Wait a few minutes and run the command again; a
step with a clock (the fold, step 4) says what the wait costs. If the refusal stays, get a token from the provider (koios.rest), save it
in a file that only you can read, and name that file in `singular.json`. `ckeri`, `singular` and `sckw` all read that key and send the
token with every request to the provider:

```sh
KOIOS_TOKEN_FILE=<the path of the file that holds your Koios token>
cat > singular.json <<EOF
{
  "koios-url": "https://preprod.koios.rest/api/v1",
  "network-magic": 1,
  "state-token": "7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f.7aa55c8565dd61073a04a50a773985193289e3f05909439328560e7acb92d60e",
  "koios-token-file": "$KOIOS_TOKEN_FILE"
}
EOF
```

The file holds the token alone, and white space around it is ignored. A path that is not absolute is taken from the folder you run
from. A file that cannot be read, or whose content is not a token, is refused by name before any request, and no command prints the
token. Without the key no token is sent. `sckw balance` and `sckw pay` also accept the setting as a flag, `--koios-token-file`; `sckw kel` reads no provider and has no such flag (it
refuses it, exit status 2).

## 2. Your identity's key event log

`ckeri registry register` takes the file with the key events of your identity. Veridian has no export for it: what it shares is an
address (an OOBI), and the answer at that address mixes your identity's events with its agent's. `sckw kel` fetches the answer once
and keeps only your identity's own events, byte for byte, with their signatures.

```sh
sckw kel --out kel.cesr
```

**You see** a QR code in the terminal, a line `link for the wallet app:` and a line `waiting up to 600 seconds for the wallet app
to connect and give its OOBI`. In Veridian, open the home screen's **Cardano connect** tile, tap **Connect using Cardano** (on a later visit the Connections screen lists the earlier connection, and the way in is the **+** at its top right), and scan the QR code (a browser
without a camera offers **Paste contents**, where the link goes instead). The app asks `Would you like to establish a CIP-45
Connection?`: tap **Accept**. The app gives the identity it holds and the address of its key event log, and the terminal prints one line:

```text
wrote kel.cesr: the key event log of <your identifier>
```

Copy the identifier, the 44 characters beginning with `E`:

```sh
AID=<the identifier the command printed>
```

| If you see                                                          | What to do                                                                                                                                  |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `the wallet app did not answer within 600 seconds`                  | nothing connected: run the command again and scan sooner                                                                                    |
| `fetch-failed`, with the address                                    | this computer cannot reach your identity's cloud agent at that address: reach it, then run the command again                                |
| `identifier-mismatch`                                               | the app is on another identity than its address names: choose your identity in the app                                                      |
| `no-oobi-url`                                                       | the app gave no address for the identity: update the app                                                                                    |
| `no-inception`, `delegated` or `out-of-sequence`                    | the answer is not a plain key event log of one identifier: this tutorial needs an ordinary identity                                         |
| `unframeable-stream at offset N`                                    | the answer was cut short: run the command again                                                                                             |
| `cannot write kel.cesr: kel.cesr.<number>.partial is already there` | a file of that name, left by a run that stopped, is in the folder: remove it and run again; an existing `kel.cesr` is replaced by a new one |

## 3. Register

Registering is a booking: a request that locks your deposit at the registry, which someone then folds into the registry's state.
`ckeri` stages the booking, and `singular` signs it with your vault and sends it. Staging signs and spends nothing.

```sh
ckeri registry register --wallet-address "$ADDRESS" --bundle register-bundle.json --kli-export kel.cesr
```

**You see** `ckeri: not for mainnet`, a line for each step it staged, `registry register waiting-for-signatures` and a last line
`receipt:` naming a file. The command exits with status 19 (`echo $?` shows it): that is expected here, not a failure. The receipt
holds what the booking will be. Its file name carries the time, so if several are printed the last is the newest:

```sh
cat ~/.local/state/singular/receipts/registry-register-*.json
```

In `expected` it names the booking, and how long the staged transactions stay valid (`time-left-ms`, about nine minutes: sign and send
before then):

- `booking-output`, the booking's reference, a transaction id, `#` and a number: copy it;
- `deadline-ms`, the instant the booking's deadline passes, in milliseconds since 1 January 1970.

```sh
BOOKING=<the booking-output the command printed>
```

| If you see                                                               | What to do                                                                                   |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `already registered in this registry: the active token of … stands at …` | this identity is registered: there is nothing to book; go to step 5                          |
| `kli-export-invalid: … joint-witness: …`                                 | the log lacks the witnesses' receipts; ask the app's cloud agent for a log with its receipts |
| `deposit-below-floor: …`                                                 | only if you passed `--deposit`: leave it out, the default is the floor                       |
| `cannot read the vault`, no funds, or a Koios error                      | the vault has no funds yet, or the provider failed: see step 1                               |

Now sign what was staged and send it. The vault asks for its passphrase:

```sh
singular wallet sign register-bundle.json --vault alice.vault --out register-witnesses
singular submit register-bundle.json --witnesses register-witnesses --receipt register-receipt.json
```

**You see** the vault asking `Vault passphrase:`, then for each of the two transactions of a booking the path of its witness file and a
line `signed …, deadline …, among 1 signer addresses`. Then `singular submit` sends the two transactions, each waited for before the next,
which takes one to two minutes, and prints `submit success`, the `bundleHash` and a `receipt:` line naming the file that holds the whole
receipt, whose `outcome` is `success`.

| If you see                                                                                                    | What to do                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `the tip has expired`, or `expired, rebuild` in the receipt                                                   | the bundle's time window passed: remove its files with `rm -r register-bundle.json register-witnesses`, then stage it again with the `ckeri registry register` command above and sign again |
| `the witness carrying the public key … verifies against no transaction of the bundle` (nothing was submitted) | the folder `register-witnesses` still holds witnesses of an older bundle: remove it with `rm -r register-witnesses`, sign again and send                                                    |
| a refusal naming the vault's address                                                                          | the vault is not the one whose address you staged for: use that vault                                                                                                                       |
| exit status 15, `partial`                                                                                     | something was sent and the run stopped: run `singular submit` again with the same arguments; it sends only the rest                                                                         |

## 4. Fold, and read the checkpoint

The booking is folded into the registry by anyone with a wallet; you fold your own. Koios lists a new request up to about two
minutes after it is booked, so wait, and fold before the deadline of the booking: the registry gives six minutes from the booking.

```sh
sleep 120
ckeri registry fold --pending "$BOOKING" --wallet-address "$ADDRESS" --bundle fold-bundle.json
```

**You see** `waiting-for-signatures` again, exit status 19, and a `receipt:` line. Read it as above, with `registry-fold-*.json`: its
`folded` names your booking's output.

```sh
cat ~/.local/state/singular/receipts/registry-fold-*.json
```

```sh
singular wallet sign fold-bundle.json --vault alice.vault --out fold-witnesses
singular submit fold-bundle.json --witnesses fold-witnesses --receipt fold-receipt.json
```

**You see** a receipt with `outcome` `success`. Then read your identity back from the chain:

```sh
ckeri checkpoint --aid "$AID"
```

**You see** the identifier, its `current-key`, the `checkpoint-output`, and, last, `links: complete`. `links: complete` is what says the
chain of evidence from your booking to the checkpoint is whole.

| If you see                                                                                                             | What to do                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `there is nothing to fold yet: Koios lists a new request up to about two minutes after …`                              | wait a minute and run the fold command again                                                                                    |
| `the bundle file fold-bundle.json already exists: name a new file, the bundle is created exclusively` (exit status 10) | an earlier fold left its files in the folder: remove them with `rm -r fold-bundle.json fold-witnesses`, then run the fold again |
| `KeyAlreadyRegistered`                                                                                                 | the identity is registered already; the booking can never be folded; go to step 5                                               |
| a refusal about the deadline, or a fold evaluated and refused                                                          | the six minutes passed: the booking is not folded; give its deposit back as below, then start again from step 3                 |
| `checkpoint: none (no output holds the active token of this identifier)`                                               | not folded yet, or the provider has not indexed it: wait a minute and read again                                                |
| `links: not linked`, with `failed-link:`                                                                               | the provider does not show a transaction of the chain of evidence yet: read again; do not treat the identity as verified        |

### If you start again with a new identity

If the app's state is lost, the identity is lost (see "Three things cost real attention"): its registration stays on chain and you
start again from step 2 with a new identity in the app. The folder still holds the files of the earlier booking, and `ckeri` creates
a bundle file only when none exists, so booking again is refused until they are removed:

```text
reason: the bundle file register-bundle.json already exists: name a new file, the bundle is created exclusively
```

```sh
rm -r register-bundle.json register-witnesses
```

After the booking is sent and folded, the fold is refused the same way if the earlier identity's fold files are there (step 4 shows
the row); remove them:

```sh
rm -r fold-bundle.json fold-witnesses
```

`sckw kel --out kel.cesr` replaces the earlier `kel.cesr` by itself. The wallet's settings, `sckw.json`, are written again with the new
identifier, and the wallet address, which depends on it, is a new one.

### If the booking's deadline passes before the fold

A booking that is not folded in time stays at the registry with your deposit in it. After its deadline anyone may return it, and the
deposit goes back to the address the booking named, the vault's, less the tip the returner keeps. The booking is the `BOOKING` of
step 3:

```sh
ckeri registry return --request "$BOOKING" --wallet-address "$ADDRESS" --bundle return-bundle.json
singular wallet sign return-bundle.json --vault alice.vault --out return-witnesses
singular submit return-bundle.json --witnesses return-witnesses --receipt return-receipt.json
```

**You see** the same three outputs as for any staged write: `waiting-for-signatures` with exit status 19, the signing, and
`submit success`. Before the deadline the command refuses and spends nothing:

| If you see                                          | What to do                                                                          |
| --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `deadline-not-reached: the request's deadline is …` | the booking is not yet returnable: wait for the instant the line names, then repeat |

When the return has landed, the files of the booking that was not folded are still in the folder, and booking again stages a new
bundle under the same name, which `ckeri` refuses (exit status 10):

```text
reason: the bundle file register-bundle.json already exists: name a new file, the bundle is created exclusively
```

Remove them, and go back to step 3:

```sh
rm -r register-bundle.json register-witnesses
```

## 5. Lock funds to your identity, and spend them

### The wallet's settings

The wallet address is computed from your identity and the registry. Its settings go in `sckw.json`: your identifier, the registry's
state policy, the output the registry's creation consumed (its seed), the script hash of the checkpoint validator, and how long a
checkpoint must have lived before a payment may rely on it, the application policy of the registry's release, the attestation policy that
`ckeri attestation publish` prints as `policy-id`, and how many minutes after the instant an attestation states a payment may still rely
on it. The registry of this page publishes the three values that are its own; the application policy and the attestation policy are the
ones of the registry's release and of the network, set as `APPLICATION_POLICY` and `ATTESTATION_POLICY`:

```sh
cat > sckw.json <<EOF
{
  "identifier": "$AID",
  "state-policy": "7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f",
  "seed": "1cde4118536067ab99cf0e26da5c64b91133e5d4ed62ef55a247518a30991e77#1",
  "checkpoint-credential": "0670d0e4ca3769fbc0dda042d8e7392f648c1229d16a816adb996d22",
  "window-milliseconds": 300000,
  "application-policy": "$APPLICATION_POLICY",
  "attestation-policy": "$ATTESTATION_POLICY",
  "attestation-window-minutes": 15
}
EOF
```

### Mint an attestation

A payment is accepted by the script only with an attestation of the identity's checkpoint: a token that says the witnesses of your
identifier, answering at a date, reported exactly the state the checkpoint holds. `sckw pay` reads the freshest one that passes, and
refuses before it asks the app to sign when there is none. You mint one with `ckeri attestation mint`, from a file of the replies your
witnesses signed; the policy is published once per network with `ckeri attestation publish`.

**This step was not run for this page.** The registry this page started from was created under the naming of wallet 0.2.0, which this
wallet does not read (the registry's name is taken from its seed together with the application policy of its release), and no attestation was minted
for it. The commands are shown as the release documents them; the tutorial check proves that they and their flags exist in the
programs of this page and nothing more.

Each of the two commands only stages its transaction, as `ckeri registry advance` does in step 6: sign the bundle with the vault and send it
before the next command. `mint` reads the output the publication creates, so it cannot be staged before the publication is on the chain.

```sh
ckeri attestation publish --wallet-address "$ADDRESS" --bundle publish-bundle.json --attestation-reference-out attestation-reference.json
singular wallet sign publish-bundle.json --vault alice.vault --out publish-witnesses
singular submit publish-bundle.json --witnesses publish-witnesses --receipt publish-receipt.json
ckeri attestation mint --aid "$AID" --replies replies.cesr --attestation-reference attestation-reference.json --wallet-address "$ADDRESS" --bundle mint-bundle.json
singular wallet sign mint-bundle.json --vault alice.vault --out mint-witnesses
singular submit mint-bundle.json --witnesses mint-witnesses --receipt mint-receipt.json
```

The attestation is read by every payment while it is young enough: a payment relies on it for the window of `sckw.json` (fifteen
minutes) after the instant it states, and the payment's validity ends then. One lagging or compromised witness is enough to attest a
state that is no longer current for as long as the window lasts, because neither the wallet nor the script asks for a minimum number of
witnesses.

### See the funds

```sh
sckw balance
```

**You see** the wallet address first, then the funds it holds and the state of your identity's checkpoint. Straight after step 4 the
wallet holds nothing, and the checkpoint is too young:

```text
wallet address: addr_test1w…
outputs:
  none
checkpoint: too young until <time>: a payment may only rely on a checkpoint that has lived for the wallet's window
chain tip: slot … (<time>)
```

Send test ADA to the wallet address with the faucet, as in step 1, wait for the time the line names, and run the command again until
the output is listed and the checkpoint is usable:

```text
outputs:
  <transaction id>#0  30000000 lovelace
checkpoint: usable (current key D…)
```

The checkpoint line must say `usable` before a payment can go through.

| If you see                                                                          | What to do                                                                   |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `no wallet settings`, `no chain address` or `no network`                            | `sckw.json` or `singular.json` is not in this folder, or lacks the key named |
| `the live holder of the identity's representative asset sits at another credential` | the `checkpoint-credential` of `sckw.json` is not the registry's: correct it |
| `checkpoint: too young until …`                                                     | the checkpoint is younger than the wallet's window of five minutes: wait     |
| `checkpoint: no checkpoint`                                                         | step 4 is not complete for this identity                                     |

### Pay

Pay five test ADA to your vault's address. The vault pays the fee and stands as collateral, so it asks for its passphrase.

```sh
sckw pay --to "$ADDRESS" --amount 5000000 --vault alice.vault
```

**You see** the prompt `vault passphrase:`, then the text of the payment, field by field (`asking the wallet app to sign: …`), a QR
code, a line `link for the wallet app:` and a line saying it waits for the app. When the wallet holds several plain outputs, `sckw pay`
first merges them into one and waits until the merge is confirmed. In Veridian, open **Cardano connect** and connect as in step 2 (the
app may say it is still connected to an earlier session and ask whether to disconnect and continue: tap **Continue**). The app shows a
screen with the identity it will sign with and the signature data, field by field: the domain, the output spent, the payment, the
destination and the change. Check that it is the payment you asked for, tap **Sign**, and type the app's PIN if it asks. The program
checks the signature against the checkpoint's current key and only then builds, sends and waits. It prints `submitting <id>` with a
link and the slot after which that transaction can no longer be included, `payment transaction <id> submitted; waiting for it to
confirm`, and ends with:

```text
transaction id: <64 hexadecimal characters>
explorer: https://preprod.cexplorer.io/tx/<the same id>
```

![Veridian's approval screen: the domain, the spent output, the payment, the destination and the change](images/veridian-sign-request.png)

| If you see                                                                                       | What to do                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `the wallet can pay at most N lovelace now`                                                      | only plain ADA outputs are spent: pay less                                                                                                                   |
| `the change would be below the minimum`                                                          | pay exactly the total, or leave at least the minimum                                                                                                         |
| `the wallet app did not sign within N seconds`                                                   | run the command again, or raise `--timeout`                                                                                                                  |
| `the signature does not verify under the identity's current key`                                 | the app signed with a key the chain does not hold: see step 6, where this is the point                                                                       |
| `no attestation of this identifier's checkpoint is on the chain`                                 | mint one with `ckeri attestation mint`: see the step above                                                                                                   |
| `an attestation names another state of the checkpoint`                                           | the checkpoint advanced after the attestation was minted: mint a new one                                                                                     |
| `the newest attestation of the checkpoint's state is N minutes old, and the window is M minutes` | mint a fresh one with `ckeri attestation mint`                                                                                                               |
| `the outcome of the merge or payment … is unknown`                                               | approve again only when `sckw balance` still lists the output the earlier text named and its chain tip is later than the time printed beside the transaction |

## 6. Rotate your key

### In Veridian

On the app's home screen tap **Rotate key**. The screen shows the identity's current signing key, by its first and last
characters, and a **Rotate key** button: tap it. The app signs a rotation, its cloud agent has the witnesses confirm it, which takes a
few seconds, and from then on the app signs with the new key. The chain still holds the old one.

### See why the wallet refuses

A payment now is refused, because the app's current key is not the key the chain holds. Run `sckw pay` again and approve it in the
app:

```sh
sckw pay --to "$ADDRESS" --amount 5000000 --vault alice.vault
```

**You see** a new QR code and a new link (each request makes its own), the approval in the app, and then one line and no transaction. The line names the first characters of
the key the checkpoint holds, which is the old key; it ends by saying that no payment was built or sent:

```text
sckw pay: the signature does not verify under the identity's current key <first characters of the old key>… held by its checkpoint: the wallet app signed with another key or another identity; no payment was built or sent
```

Nothing was built or sent. An app cannot sign with a key it has rotated away, so a signature by the old key after the chain has advanced cannot be produced from the app; the refusal of a
signature by another key is recorded against the real script in [the recorded refusals](evidence/preprod-refusals.json).

### Record the rotation on chain

Fetch the identity's key event log again; it now holds the inception and the rotation:

```sh
sckw kel --out kel-rotated.cesr
```

Scan with the app, as in step 2. Then stage the rotation, sign it, send it, and read the checkpoint:

```sh
ckeri registry advance --aid "$AID" --rotation-export kel-rotated.cesr --wallet-address "$ADDRESS" --bundle advance-bundle.json
cat ~/.local/state/singular/receipts/registry-advance-*.json
singular wallet sign advance-bundle.json --vault alice.vault --out advance-witnesses
singular submit advance-bundle.json --witnesses advance-witnesses --receipt advance-receipt.json
ckeri checkpoint --aid "$AID"
```

**You see**, from each command:

| Command                  | What it prints                                                                                                                                 |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `ckeri registry advance` | the staging lines, `registry advance waiting-for-signatures` and a `receipt:` line, with exit status 19                                        |
| `cat` of the receipts    | what the rotation will be: `advance-transaction`, the old `checkpoint-spent` and the new `checkpoint-output`                                   |
| `singular wallet sign`   | the path of the witness file and a `signed …` line                                                                                             |
| `singular submit`        | `submit success`, the `bundleHash` and a `receipt:` line; the receipt itself is in `advance-receipt.json`                                      |
| `ckeri checkpoint`       | the checkpoint: a `checkpoint-output` that is not the earlier one, an `advance-transaction`, the new `current-key`, and last `links: complete` |

| If you see                                             | What to do                                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| a refusal naming the witnesses' signatures or receipts | the rotation lacks the outgoing witnesses' confirmation: wait for the app to finish the rotation and fetch the log again |
| a refusal naming no later rotation                     | the log is the old one: run `sckw kel` again after the app shows the rotation done                                       |
| `no registry history` or a Koios error                 | the provider must serve the checkpoint's transaction: run the command again in a minute                                  |

## 7. Pay with the new key

The advance changed the checkpoint, so the attestation of step 5 names the state before it, and `sckw pay` refuses it, in one line that says
the attestation names another state. Ask your witnesses for their signed replies again, now that they state the rotation, and mint a new
attestation as in step 5 (the policy is already published, so only the minting is repeated):

```sh
ckeri attestation mint --aid "$AID" --replies replies-rotated.cesr --attestation-reference attestation-reference.json --wallet-address "$ADDRESS" --bundle mint-bundle-rotated.json
singular wallet sign mint-bundle-rotated.json --vault alice.vault --out mint-witnesses-rotated
singular submit mint-bundle-rotated.json --witnesses mint-witnesses-rotated --receipt mint-receipt-rotated.json
```

Then read the balance, and pay. The advance did not make the checkpoint too young: the balance is usable at once.

```sh
sckw balance
sckw pay --to "$ADDRESS" --amount 5000000 --vault alice.vault
```

**You see** `checkpoint: usable (current key …)` naming the new key, where step 5 named the old one; then the approval in the app,
with the new key, and a confirmed transaction. The same wallet address holds the funds throughout: only the key that may move them changed.

| If you see                                             | What to do                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| `checkpoint: too young until …`                        | wait for the time named                                                         |
| the refusal of step 6 again                            | the advance is not on chain yet: read `ckeri checkpoint` again                  |
| `an attestation names another state of the checkpoint` | the attestation is the one of step 5: mint a new one for the rotation, as above |

## What this page did not do

It did not deploy a registry: registries are made by their operators, and this page starts from one. It did not take the deposit
back: no tool does. Your vault still holds what is left of the faucet's test ADA, and the wallet address what is left of your
funds.
