# Recorded preprod fixtures

Files copied unchanged from runs on preprod, kept so that tests read real producer output.

From the scripted run of the registry of release v0.8.0 (the transactions are listed in `docs/evidence/preprod-spend.json`, the answers of the chain for them in
`docs/evidence/preprod-spend-chain.json`):

- `checkpoint-c9c1730d-1.json`: the checkpoint output `c9c1730d9821eef1993309a7b6f41ed3da9b33178745b8134c3cd0f7be95a5f8#1` of the identifier
  `EP7tnzTofh931R8R3IWW5xjGbttHdbfCFdsn9Wpk1Dj7`, cut from the answer of the chain index in the recording below (address, value, asset, inline datum), by `offchain/test/preprod/install.ts`.
- `registry-seed.txt`: where the registry's seed and state token come from (see the file).
- `recordings/wallet-v1.json`: the answers a Koios provider gave on preprod to the requests the program makes (tip, protocol
  parameters, the outputs at the wallet address and at the vault's address, the holder of the representative asset, the status of
  the funding transaction `411d61ce9a8deea6c645db2c38caeb220312f9a532fd952261c15667da6f58f7`), taken after the wallet was funded and before it was spent from, written by
  the recording tool `offchain/src/tools/record.ts` during the run of `offchain/test/preprod/spend.ts`, and copied here byte for byte.
- `../vault/singular-alice.vault` and `singular-alice.passphrase`: a vault written by Singular for a throwaway key of its development
  demonstration, with the passphrase that opens it. The key holds test funds only; its two outputs in the recording are the ones it has held since the
  earlier run.

From the earlier run through a wallet app (the registry that run used was created under the naming of wallet 0.2.0, which this wallet does not read):

- `checkpoint-43515e75-0.json`: the checkpoint output `43515e75f5b670c95fb0b0f3d2d19c0a14bb4f405f6a2c382c895083614b55bd#0` of the identifier
  `EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y`, as the chain index returned it (address, value, asset, inline datum).
- `signed-payload.json`: the answer of `signKeri` for that identifier over a JSON payload; the signature verifies under the identifier's current key.
  The two files stay together: they are what the script's tests and the layout tests read to show a real wallet app's signature verified under a key read from a real datum.
