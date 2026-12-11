# sckw kel: an identity's key event log from its OOBI address

Issue: https://github.com/lambdasistemi/simple-cardano-keri-wallet/issues/5

## Story

A person whose identity lives in the Veridian wallet hands it to `ckeri`,
for registration and for every later rotation, without cutting files by
hand. Veridian shares an OOBI URL, through its CIP-45 connection
(`getKeriIdentifier` returns the identifier and its OOBI URL) or as a link.
The answer at that URL mixes the identifier's events with the agent's own
identifiers and `rpy` records. `sckw kel` keeps only the identifier's own key
events and writes the file `ckeri registry register --kli-export` and
`ckeri registry advance --rotation-export` take.

## Requirements

- **kel-from-url**: `sckw kel --oobi <URL> --out <FILE>` fetches the URL with
  an HTTP GET, following redirects, and writes the file. The identifier is
  always the one the given URL names, wherever a redirect leads.
- **kel-from-wallet-app**: `sckw kel --out <FILE>` without `--oobi` opens the
  CIP-45 link the wallet already uses, takes the OOBI URL from
  `getKeriIdentifier`, and proceeds as **kel-from-url**. A wallet app that
  gives no OOBI URL is a named refusal.
- **named-identifier**: the identifier is the one the OOBI URL names (the
  path segment after `/oobi/`). Over CIP-45 it must equal the `id` the wallet
  app reports; a difference is a named refusal.
- **own-events-only**: the file holds, in stream order, exactly the `icp`,
  `rot` and `ixn` messages whose `i` is the named identifier, each followed by
  its own attachment bytes, all byte for byte as in the answer. Every other
  message is dropped.
- **cesr-framing**: messages are framed by the size in their version string;
  attachments are framed by their counters (count codes give the length of
  each group). No regular expression or text search over the stream decides
  framing.
- **whole-stream-accounted**: every byte of the answer belongs to exactly one
  framed message or attachment group, kept or dropped. A byte that cannot be
  framed (truncation, unknown counter, trailing bytes) is a named refusal, not
  a skip.

## Refusals

Each refusal exits 1 with one line naming the reason, and writes no file at
`--out` (a pre-existing file there is left untouched).

- **no-inception**: the answer holds no `icp` for the named identifier.
- **delegated**: the answer holds a `dip` or `drt` whose `i` is the named
  identifier. Delegation is out of scope.
- **out-of-sequence**: the kept events do not run `s` = 0, 1, 2, … without gap
  or repeat, or a later event's prior digest `p` is not the `d` of the event
  before it.
- **unframeable-stream**: see **whole-stream-accounted**.
- **fetch-failed**: the URL cannot be fetched, or the final answer (after
  redirects) has a status other than 200.

## Observable success

- Byte-identical output against the files `ckeri` accepted on preprod on
  2026-12-10, each from its recorded OOBI answer:

  | recorded answer | expected file |
  |---|---|
  | `agent-oobi.cesr` (KERIA agent) | `EK6IVe…-kel.cesr` |
  | `wit-5642.cesr` (witness) | its own cut, sha256 `3ad2df7b…` (below) |
  | `agent-oobi-sn1.cesr` (after one rotation) | `EK6IVe…-rot1-kel.cesr` |
  | `group/wit-oobi.cesr` (2-of-2 group, witness) | `EBE1qufN…-kel.cesr` |
  | `group/wit-oobi-sn1.cesr` (group after one rotation) | `EBE1qufN…-rot1-kel.cesr` |

- The witness answer `wit-5642.cesr` carries the same inception event and
  signatures as the KERIA answer, but its `-EAB` group holds the witness's own
  first-seen time, so its cut differs from `EK6IVe…-kel.cesr` in exactly those
  6 bytes and nowhere else. A faithful cut keeps them. The test asserts the
  cut's own hash and that it differs from the KERIA file only inside the
  first-seen time. `ckeri registry register --bundle` staging that cut with
  no refusal is part of the live-run evidence.
- A refusal test for each named refusal.
- One run against a live KERIA or witness started for this ticket, then
  `ckeri registry register --bundle` staging the output with no refusal.
  Nothing is signed or sent.
- The file's format documented as a page beside the published layouts.

## Out of scope

Delegated identifiers; verifying signatures or receipts (ckeri does that);
changes to `ckeri`.
