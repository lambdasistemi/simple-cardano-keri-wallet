# Tasks

## Scaffold

- [x] flake-and-ci: flake with Aiken, Node, just and MkDocs; `just ci`; CI with build gate, one job per check, census of flake checks and apps
- [x] release-pin: cardano-keri release pinned once as a flake input, its consumer modules available to the Aiken build
- [x] docs-site: MkDocs site with the user stories page, strict build in CI, Pages deploy on main
- [x] release-automation: release-please for the Node package

## Script

- [x] signed-branch: one output, canonical text, checkpoint key, exact payment and change
- [x] merge-branch: ADA-only inputs, one ADA-only output back, convergence
- [x] lifecycle-refusals: frozen, poisoned, too young, termination pending, absent
- [x] consumer-conformance: published consumer vectors and the live preprod datum
- [x] layouts-and-vectors: address, signed text and redeemer layouts with generated vectors checked fresh in CI
- [x] cost-measured: memory and steps of the signed branch published

## Command line

- [ ] settings-and-vault: `singular.json`, the wallet settings file, the age vault, passphrase without echo
- [ ] balance-command
- [ ] merge-transaction
- [ ] pay-command: link, signature check before building, evaluation, submission

## Preprod acceptance

- [ ] preprod-payment: one confirmed payment from the registered Veridian identity
- [ ] preprod-refusals: wrong key, two outputs under one signature, frozen checkpoint
- [ ] user-guide: install, configure, balance, pay, with the transaction links
