# Plan

One slice, `koios-token`, behaviour-changing, OWNER topology.

- The setting joins the settings table, so help, the guide's quoted help and
  the "where it comes from" order come from the existing mechanism.
- Settings resolution reads and checks the token file and carries the token
  in the resolved settings; reading happens before the vault, the passphrase
  and any request.
- The HTTP transport takes the optional token and sets the header on every
  request it sends, whatever the body kind.
- Any provider text `sckw` reports has the token replaced before it leaves
  the process.
- Tests use a fake token and a local fake Koios that refuses requests without
  it. The real token at `~/.secrets/koios` is used only by path, for one live
  read, and never enters a test, fixture or log.

Gate: the node tests, node types, format and docs jobs of CI.
