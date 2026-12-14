# Functions (new or changed signatures)

On-chain (`sckw/attestation`):

- `presented(policy: PolicyId, reference_inputs: List<Input>) -> Option<PresentedAttestation>`
- `upper_of(range: ValidityRange) -> Option<Int>` — the last valid instant.
- `attestation_accepts(parameters: Parameters, checkpoint: Data, transaction: Transaction) -> Bool` — `False` without a finite upper bound, otherwise `wallet_fresh(...) == Accepted`.

On-chain (`sckw/checkpoint_key`):

- `checkpoint_key(parameters, reference_inputs, now) -> Option<(ByteArray, Data)>` — the key and the checkpoint datum it came from (shape of the pair the commit owner's choice).

Off-chain (`attestation.ts`):

- `findAttestations(chain, policy, registry, aid) -> Promise<Found[]>`
- `judgeAttestation(found, checkpoint, windowMinutes, upperMilliseconds) -> Verdict` — `Accepted` or a refusal named by the model's clause.
- `chooseAttestation(found[], checkpoint, windowMinutes, nowMilliseconds) -> Chosen | Refusal` — the attestation and the upper bound the transaction takes.
