# Plan

## Versions

- `ckeri` and `singular`: the `demo` package of cardano-keri `v0.6.0` (`?dir=offchain`), the release on preprod. Not cardano-keri
  main.
- `sckw`: this branch, through the flake's `sckw` package.

## Registry

The existing preprod registry with state token
`7d80a4f24efd11171d8cbba9ad46cff79b444bd1316430bc00f0d57f.7aa55c8565dd61073a04a50a773985193289e3f05909439328560e7acb92d60e`,
deployed with ckeri 0.6.0. Confirmed with `ckeri checkpoint` before the run relies on it.

## The command check

A hosted CI job builds the three programs at the versions above and checks the tutorial page against their `--help`: every
command and every flag the page names must exist, and no deployment command may appear. Its self-test shows it refusing an
invented flag, an invented command and a deployment command. The cardano-keri check of its own skill (`scripts/check-ckeri-skill.sh`
at `v0.6.0`) is the model.

## The rehearsal

One run on preprod from an empty home directory, following the page literally. Veridian's web build, against a local KERIA and
witness stack on free ports, stands in for the phone app. The transcript is kept under `docs/evidence/`, with secrets left out.
A step that needed improvising is fixed in the page and run again.

## Slices

1. tutorial-page-and-check: the page, its navigation entry, the command check and its CI job.
2. tutorial-rehearsal: the preprod run, its transcript, and the page fixes it forced.
