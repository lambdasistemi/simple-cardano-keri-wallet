# Recorded preprod fixtures

Files copied unchanged from a run on preprod, kept so that tests read real producer output:

- `checkpoint-43515e75-0.json`: the checkpoint output `43515e75f5b670c95fb0b0f3d2d19c0a14bb4f405f6a2c382c895083614b55bd#0` of the identifier
  `EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y`, as the chain index returned it (address, value, asset, inline datum).
- `signed-payload.json`: the answer of `signKeri` for that identifier over a JSON payload; the signature verifies under the identifier's current key.
- `registry-seed.txt`: where the registry's creation seed comes from (see the file).
- `recordings/wallet-v1.json`: the answers a Koios provider gave on preprod to the requests the program makes (tip, protocol
  parameters, the outputs at the wallet address and at the vault's address, the holder of the representative asset, the status of
  the funding transaction `7f15300963d1923b747045965ad8b3ead72b574e9c73fc0741f7404f8cfeb4e6`), written by the recording tool
  `offchain/src/tools/record.ts`.
- `../vault/singular-alice.vault` and `singular-alice.passphrase`: a vault written by Singular for a throwaway key of its development
  demonstration, with the passphrase that opens it. The key holds test funds only.
