# Functions (new public surface only)

## On-chain

- `wallet.spend(parameters, datum, redeemer, own_reference, transaction) -> Bool`
- `signed_text(spent: OutputReference, payment_address: Address, payment_lovelace: Int, change_lovelace: Option<Int>) -> ByteArray`
- `checkpoint_key(parameters, reference_inputs, now: Int) -> Option<ByteArray>`

## Off-chain

- `walletAddress(parameters, stakePart?) -> { scriptHash, address }`
- `signedText({ spent, paymentAddress, paymentLovelace, changeLovelace? }) -> Uint8Array`
- `redeemer(form) -> PlutusData`
- `balance(settings, chain) -> Report`
- `pay(settings, chain, link, vault, { to, amount }) -> SubmittedTransaction | Refusal`

Names may follow each language's conventions; the arguments and results are
the contract.
