# Tasks

## Linux artifacts

- [x] linux-artifacts: AppImage, DEB, RPM and checksum file as flake outputs, release and dev versions
- [x] linux-smoke: the smoke app, run in CI on a runner without Nix against each format

## Darwin artifacts

- [x] darwin-flake: the flake evaluates and builds the program on aarch64-darwin, existing checks unchanged
- [x] darwin-bundle: tarball, formula and checksum as flake outputs, running without a Nix store
- [x] darwin-install: Homebrew install and test on a runner without Nix

## Release wiring

- [x] release-wiring: a release created by release-please and a pre-release tag both reach the artifact workflows; pull requests publish nothing

## Install documentation

- [x] install-docs: README and documentation site, per platform, with checksum verification

## Dry run and release (after the merge: a dispatch needs the artifact workflows on main)

- [x] dry-run: `v0.2.0-rc.1` through the whole pipeline, leftovers cleaned
- [x] release-verified: the 0.2.0 assets downloaded, checked and run on each target
