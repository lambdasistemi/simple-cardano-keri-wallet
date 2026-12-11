# Release binaries for macOS (Apple Silicon) and Linux (x86_64)

Issue: https://github.com/lambdasistemi/simple-cardano-keri-wallet/issues/6

Class: build plumbing, release workflows and documentation. The program's behaviour does not change.

## User stories

- As a macOS user on Apple Silicon, I run `brew tap lambdasistemi/tap` and `brew install sckw`, and `sckw` runs
  without Nix installed.
- As a Linux user on x86_64, I download the AppImage, the DEB or the RPM from the release page, and `sckw` runs
  without Nix installed.
- As a user, I check what I downloaded against the checksums published with the release.
- As the maintainer, merging the release pull request publishes every binary of that release with no further step.

## Requirements

| Name | Requirement |
| --- | --- |
| clean-machine | Every artifact runs on a machine where Nix is not installed: the program carries Node, its dependencies, its native parts and the compiled script blueprint. The proof is a smoke run on a runner without Nix. |
| reports-version | In a release, `sckw --version` prints `sckw <X.Y.Z> (commit <sha>)`, where `v<X.Y.Z>` is the release tag and `<X.Y.Z>` the version of `offchain/package.json`. A tag that disagrees with the package version fails before anything is published. |
| help-answers | On its target, each artifact answers `sckw --help`, `sckw balance --help` and `sckw pay --help`, offline. |
| linux-formats | Each release carries an x86_64-linux AppImage, DEB and RPM. |
| darwin-formula | Each release carries an aarch64-darwin tarball, and the `sckw` formula of `lambdasistemi/homebrew-tap` is updated to it by the pipeline. |
| checksums | Every binary asset of a release is listed in a checksum file attached to the same release, and the listed sums verify the downloaded bytes. |
| flake-owned | The artifacts, their checksum files and the smoke programs are flake outputs. A workflow selects a mode, builds an output, runs a smoke app and publishes; it stages nothing itself. |
| release-unattended | The release that release-please creates when its pull request merges gets every asset and the tap update without a manual step. |
| pre-release-dry-run | A tag `v<X.Y.Z>-rc.<N>` pushed by a person runs the whole pipeline: build, smoke on runners without Nix, a GitHub pre-release with every asset and checksum, and the tap update of a separate `sckw-dev` formula. The stable `sckw` formula is never touched by a pre-release. |
| pull-request-build-only | A pull request that touches the release workflows or the Nix files builds the artifacts and smoke-tests them, and mutates no release and no tap. |
| census-covered | Every new flake app or check is run by a workflow step, or is listed in `census-exceptions.txt` with its class and reason. |
| existing-ci-unchanged | Every existing CI job keeps passing on x86_64-linux with the same commands. |
| install-documented | The README and the documentation site say how to install on each platform and how to verify a checksum. |

## Out of scope

- Merging release-please's pull request for 0.2.0.
- Any hand edit of `lambdasistemi/homebrew-tap`.
- Intel macOS and aarch64 Linux.
