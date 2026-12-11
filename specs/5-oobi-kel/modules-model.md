# Modules

Changes only. Dependencies point downward.

## Off-chain (`offchain/`, Node)

- **command line** (changed): a third command, `kel`. Depends on the kel
  command module.
- **kel command** (new): fetches the OOBI answer (HTTP, or the URL from the
  CIP-45 link), runs the selector, writes the file only on success. Depends
  on link, key event log, and the transport for HTTP.
- **link** (changed): `getKeriIdentifier` is typed to also return the
  optional OOBI URL the wallet app gives (`functions-model.md`).
- **key event log** (new, `layouts/`): selects one identifier's own key
  events from framed messages and applies the refusals of `spec.md`.
  Depends on the CESR stream reader.
- **CESR stream reader** (new, `layouts/`): frames a byte stream into
  messages and attachment groups (`data-model.md`). Depends on nothing but
  the base64url alphabet already in `layouts/cesr.ts`.
