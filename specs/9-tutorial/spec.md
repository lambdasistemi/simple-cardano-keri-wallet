# Tutorial: from a Veridian identity to spending funds locked to it

Issue: https://github.com/lambdasistemi/simple-cardano-keri-wallet/issues/9

Class: documentation and a CI check. No product behaviour changes.

## Story

A person holds a KERI identity in the Veridian wallet app. A registry already exists on preprod, named by its state token. The
person wants to lock test ADA to that identity and spend it, using `sckw`, `ckeri` and `singular` together. They follow one page,
top to bottom, and reach a confirmed payment, then a key rotation after which payments go through with the new key and the old key
is refused.

## Requirements

- tutorial-page-published: one page in the documentation site's navigation, opened by the story above and one diagram of the
  journey. Every command is written out in full, ready to paste.
- journey-complete: the page covers, in order: tools and settings (getting the three programs, creating the Singular vault,
  writing `singular.json` with network, provider and the existing registry's state token); `sckw kel`; register (staged by
  `ckeri registry register`, signed and submitted by `singular`), fold by the person with `ckeri registry fold`, and
  `ckeri checkpoint`; funding the wallet address, `sckw balance` and `sckw pay` with one approval in Veridian by QR code; rotation
  in Veridian, `sckw kel` again, `ckeri registry advance` signed and submitted, `sckw pay` with the new key, and the old key
  refused.
- step-anatomy: each step says what the person sees when it works, what can go wrong with the exact message, and what to do.
- no-deployment-command: no registry deployment command appears anywhere in the page. The page starts from a registry named in
  `singular.json`.
- versions-stated: the top of the page names the exact versions the page was run with: `ckeri` 0.6.0 and the `singular` that ships
  with it, and `sckw` with its commit.
- command-names-exist: every `sckw`, `ckeri` and `singular` command and flag the page names exists in the built programs of those
  versions. A hosted CI job fails when the page names one they do not have, and fails when a deployment command appears in the page.
- rehearsed-from-zero: the whole journey was run once on preprod by following the page literally, from an empty home directory,
  with a transcript kept in the repository. No secret appears in the page or the transcript. Every step that needed improvising was
  fixed in the page and that step was run again from the fixed page.
- stand-ins-named: the transcript names what stood in for the phone app (Veridian's web build against a local KERIA and witness
  stack) and for any other part a person would do by hand (for example the faucet).

## Rejected

- Deploying a registry in the tutorial: the operator excluded it; registries are deployed by their operators.
- A transcript without a command check in CI: a page can drift from the programs after the run; the check keeps it honest.
