# simple-cardano-keri-wallet

The simple Cardano KERI wallet (`sckw`): funds held at a Cardano script
address that only a KERI identity can unlock. A payment is approved with a
signature from the Veridian wallet, and the script checks that signature
against the current key of the identity's checkpoint, registered on Cardano
with `ckeri` (https://github.com/lambdasistemi/cardano-keri).

Work in progress; the design is recorded in
https://github.com/lambdasistemi/cardano-keri/issues/708. Documentation:
https://lambdasistemi.github.io/simple-cardano-keri-wallet/

## Install

`sckw` runs on macOS on Apple Silicon and on Linux on x86_64, and needs no Nix.

macOS, through Homebrew:

```sh
brew tap lambdasistemi/tap
brew install sckw
```

Linux: take the AppImage, the DEB or the RPM from the
[releases page](https://github.com/lambdasistemi/simple-cardano-keri-wallet/releases/latest).

```sh
sudo apt install ./sckw-VERSION-x86_64-linux.deb     # Debian, Ubuntu
sudo dnf install ./sckw-VERSION-x86_64-linux.rpm     # Fedora
chmod +x sckw-VERSION-x86_64-linux.AppImage          # any distribution
```

With Nix: `nix run github:lambdasistemi/simple-cardano-keri-wallet#sckw -- --version`.

Each release lists the sums of its files, one file per platform
(`sckw-VERSION-x86_64-linux.SHA256SUMS`, `sckw-VERSION-aarch64-darwin.SHA256SUMS`). To check what you downloaded:

```sh
sha256sum --check --ignore-missing sckw-VERSION-x86_64-linux.SHA256SUMS   # Linux
shasum -a 256 --check sckw-VERSION-aarch64-darwin.SHA256SUMS              # macOS tarball
```

The [user guide](https://lambdasistemi.github.io/simple-cardano-keri-wallet/user-guide/#install) has the details,
including the pre-release channel.

## Layout

| Path        | Content                                                          |
| ----------- | ---------------------------------------------------------------- |
| `onchain/`  | the spending script (Aiken, Plutus V3)                           |
| `offchain/` | the `sckw` command line (Node, TypeScript)                       |
| `docs/`     | the documentation site (MkDocs) and the published vectors        |
| `fixtures/` | recorded preprod outputs the tests read                          |
| `specs/`    | the specification and plan of each version                       |
| `nix/`      | the checks, the packages and the development shell               |

The script is built on modules of one cardano-keri release. The release is
named once, as the `cardano-keri` input of `flake.nix`; the build takes the
modules from that source and none of them is stored in this repository.

## Build and check

```sh
nix develop            # Aiken, Node, just, MkDocs and the formatters
just ci                # every check: nix flake check
nix run .#sckw -- --help
nix run .#format       # rewrite the sources into their formatted shape
nix run .#vectors      # rewrite docs/vectors from the layout code and the compiled script
```

The vectors under `docs/vectors` are never edited by hand: `vectors-check` regenerates them and fails on any
difference, so a change of the script or of a layout is committed together with the regenerated vectors.

Each check is a flake app and a flake check of the same name; CI runs each
app as its own job (`nix run .#<name>`), and a census check fails when a
check or app is run by no workflow.
