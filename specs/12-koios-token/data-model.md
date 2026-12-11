# Data

- **TokenSetting** — flag `--koios-token-file`, metavar `FILE`, variable
  `SINGULAR_KOIOS_TOKEN_FILE`, key `koios-token-file`, commands `balance` and
  `pay`, optional.
- **ResolvedToken** — `Resolved.koiosToken?: string`: present only when the
  setting is given; the file content with surrounding white space removed;
  at least 32 characters of `[A-Za-z0-9-._~+/]` then optional `=` padding,
  with at least one character outside `[0-9a-fA-F]`.
