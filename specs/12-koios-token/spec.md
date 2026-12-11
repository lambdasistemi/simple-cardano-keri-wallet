# sckw sends the Koios token

Issue: https://github.com/lambdasistemi/simple-cardano-keri-wallet/issues/12

## Story

A person whose `singular.json` names `koios-token-file` runs `sckw balance` or
`sckw pay` and the wallet reads the chain through the paid Koios tier, as
`ckeri` and `singular` already do with the same file. Without the setting,
nothing changes.

## Requirements

- **token-setting-sources** — the token file is given by `--koios-token-file FILE`,
  the variable `SINGULAR_KOIOS_TOKEN_FILE`, or the key `koios-token-file` of
  `singular.json`, in that order, like every other setting of `balance` and
  `pay`. A relative path is taken from the folder the command runs from.
- **token-sent-on-every-request** — with the setting, every request to Koios
  (reads, evaluation, submission; JSON and binary bodies) carries
  `Authorization: Bearer <token>`, where the token is the file's content with
  surrounding white space removed.
- **no-setting-no-header** — without the setting, no request carries an
  `Authorization` header, and every existing behaviour holds.
- **bad-token-file-refused-before-any-request** — a token file that is missing,
  unreadable, empty after removing white space, or whose token is not a single
  header value (white space or control characters inside it) is refused with a
  line that names the file and the reason, before any request is sent. The
  line never contains the file's content.
- **token-never-surfaced** — the token never appears in standard output,
  standard error, or a refusal, including when the provider echoes it back in
  an answer that `sckw` reports.
- **guide-lists-token-setting** — the user guide lists the setting, and its
  quoted help blocks match the program.

## Observable success

A local fake Koios that answers 401/429 to any request without the expected
bearer token: `sckw balance` against it succeeds with the setting and fails
without it. Each requirement above has a test in the node test suite that goes
red when the requirement is broken.

## Non-goals

- The developer tools under `offchain/src/tools/` (recording, refusal census)
  do not read `singular.json`; they keep their own arguments.
- No retry or back-off on 429.
- No validation of the token's alphabet beyond "one header value".
