# Modules

| module | change |
|---|---|
| `offchain/src/options.ts` | one new setting row, `--koios-token-file` (data-model: TokenSetting) |
| `offchain/src/settings.ts` | resolves and checks the token file; `Resolved` gains the token (data-model: ResolvedToken) |
| `offchain/src/chain/transport.ts` | `httpTransport` takes the optional token (functions-model: httpTransport) |
| `offchain/src/cli.ts` | passes the resolved token to the transport; reported provider text has the token removed |
| `docs/user-guide.md` | lists the setting; quoted help regenerated |

Dependency direction unchanged: cli → settings → options; cli → chain.
