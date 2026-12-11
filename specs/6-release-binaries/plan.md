# Plan

## Reference pattern

`lambdasistemi/amaru-treasury-tx`: `.github/workflows/release.yml` (Linux Release, runner `nixos`) and
`.github/workflows/darwin-release.yml` (Darwin Release, runner `macos-14`, composite action
`paolino/dev-assets/darwin-homebrew-release`), `nix/linux-release.nix` (`NixOS/bundlers` toAppImage, toDEB,
toRPM, then `SHA256SUMS`), `dev-assets.lib.mkDarwinHomebrewBundle`. The organisation's macOS pipelines run on
GitHub's `macos-14`; its Linux pipelines on the self-hosted `nixos` runner.

## Constraints

- The flake declares `aarch64-darwin` beside `x86_64-linux`; the existing checks, apps and CI jobs keep their
  x86_64-linux meaning.
- The program today is a `makeWrapper` script over a Nix store Node package, with the blueprint and the commit in
  its environment, and a Linux-only native WebRTC part placed by hand. A tarball unpacked by Homebrew has no Nix
  store: what runs there must not need one.
- release-please creates its tag and release with the workflow token; a tag pushed that way starts no other
  workflow.
- Secrets in use by the organisation: `CACHIX_AUTH_TOKEN`, `vars.CI_APP_ID` with `CI_APP_PRIVATE_KEY` (the CI GitHub
  App, scoped at run time to `homebrew-tap`). No other secret.
- No macOS builder on the development host: the Darwin build is proved by the hosted workflow.
- Every workflow `run:` step that can run on Linux is run locally under a stripped PATH before it is pushed.

## Slices

1. linux-artifacts: the Linux artifact outputs, their smoke app, the Linux release workflow modes and the smoke on
   a runner without Nix.
2. darwin-artifacts: the flake on aarch64-darwin, the Darwin bundle outputs, the Darwin release workflow modes and
   the install through Homebrew on a runner without Nix.
3. release-wiring: the release created by release-please reaches both release workflows; pre-release tags reach
   them too.
4. install-docs: README and documentation site.
5. dry-run: `v0.2.0-rc.1` through the whole pipeline; its leftovers cleaned.
6. release-verified: after 0.2.0 is cut, the published assets are downloaded, checked against their sums and run.
