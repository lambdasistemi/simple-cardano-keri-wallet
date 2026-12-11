# Plan

Class: changes behaviour (a new command). Topology: OWNER, one slice.

## Strategy

- A CESR stream reader in `offchain/src/layouts/` frames the answer into
  messages: the JSON body sized by its version string, then the attachment
  groups that follow it, each sized by its counter. It returns every message
  with its exact byte range, so kept plus dropped ranges cover the stream.
- A selector takes the framed messages and the named identifier and returns
  the kept events or one named refusal.
- The `kel` command wires fetch (or the CIP-45 link), the selector, and an
  all-or-nothing file write.
- Tests use the recorded answers, copied into `fixtures/oobi/` with a README
  naming their origin (the 2026-12-10 Veridian preprod evidence) and their
  sha256. Refusal tests use answers derived from those recordings.
- The page `docs/kel-file-layout.md` documents the file, listed under
  Layouts in `mkdocs.yml`.
- `sckw-smoke` gains the `kel --help` line.

## Live boundary

One run against a KERIA or witness the commit owner starts on free ports
(the stacks of other lanes are not used). The OOBI answer of that run, the
written file, and the `ckeri registry register --bundle` staging output are
kept as evidence under the owner's runtime root and summarised in the PR body.
Nothing is signed or submitted; no funding key is used.

## Slices

1. **oobi-kel**: reader, selector, command, fixtures, refusal tests, layout
   page, smoke line, live run.
