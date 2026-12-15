//// Builders of the transactions and checkpoints the tests run the script on.
////
//// Everything an identity or a binding is compared against comes from a producer: the key from the
//// vectors, the representative asset from the released naming functions, the text from the vectors.

use aiken/builtin.{b_data, constr_data, i_data, list_data}
use aiken/collection/list
use aiken/interval.{
  Finite, Interval, IntervalBound, NegativeInfinity, PositiveInfinity,
}
use aiken/primitive/bytearray
use cardano/address.{Address, Inline, Script, VerificationKey}
use cardano/assets.{Value}
use cardano/transaction.{
  Datum, InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
  placeholder,
}
use cardano_keri/consumer.{Token, registry_asset}
use cardano_keri/consumer_identity_bytes as identity
use cardano_keri/freshness.{
  Attestation, PresentedAttestation, attestation_data, attestation_name,
  live_position,
}
use sckw/parameters.{Parameters}
use sckw/redeemer.{Merge, Redeemer, Signed}
use sckw/vector_types.{TextVector}
use sckw/vectors

pub const wallet_hash: ByteArray =
  #"77777777777777777777777777777777777777777777777777777777"

pub const other_stake: ByteArray =
  #"99999999999999999999999999999999999999999999999999999999"

pub fn wallet() -> Address {
  Address { payment_credential: Script(wallet_hash), stake_credential: None }
}

pub fn wallet_with_stake(stake: ByteArray) -> Address {
  Address {
    payment_credential: Script(wallet_hash),
    stake_credential: Some(Inline(VerificationKey(stake))),
  }
}

/// The preprod wallet's parameters, as the vectors record them.
pub fn parameters() -> Parameters {
  expect [first, ..] = vectors.address_vectors()
  first.parameters
}

/// The parameters of a text vector's network; the registry is the preprod one.
pub fn parameters_for(v: TextVector) -> Parameters {
  Parameters { ..parameters(), network: v.network }
}

pub const born_at: Int = 1_700_000_000_000

/// The first instant a checkpoint born at `born_at` counts: its birth plus the wallet's window.
pub fn now() -> Int {
  born_at + parameters().window
}

// ------------------------------------------------------------------ checkpoints

fn constr(index: Int, fields: List<Data>) -> Data {
  constr_data(index, fields)
}

pub fn flag(value: Bool) -> Data {
  if value {
    constr(1, [])
  } else {
    constr(0, [])
  }
}

pub fn threshold(unweighted: Int) -> Data {
  constr(0, [i_data(unweighted)])
}

/// The key material of a checkpoint: current keys and threshold, one next key digest, no witnesses.
pub fn key_material(keys: List<ByteArray>, current_threshold: Data) -> Data {
  constr(
    0,
    [
      list_data(list.map(keys, b_data)),
      current_threshold,
      list_data(
        [
          b_data(
            #"8080808080808080808080808080808080808080808080808080808080808080",
          ),
        ],
      ),
      threshold(1),
      list_data([]),
      i_data(0),
    ],
  )
}

pub fn live_datum(
  identifier: ByteArray,
  born: Int,
  poisoned: Bool,
  frozen: Bool,
  keys: Data,
) -> Data {
  live_datum_at(identifier, 1, born, poisoned, frozen, keys)
}

/// A live checkpoint datum whose establishment event is at position `sn`.
pub fn live_datum_at(
  identifier: ByteArray,
  sn: Int,
  born: Int,
  poisoned: Bool,
  frozen: Bool,
  keys: Data,
) -> Data {
  constr(
    1,
    [
      constr(
        0,
        [
          b_data(identifier),
          i_data(sn),
          i_data(1),
          flag(poisoned),
          flag(frozen),
          i_data(born),
          b_data(#"60"),
          flag(False),
          keys,
        ],
      ),
    ],
  )
}

pub fn pending_datum(identifier: ByteArray) -> Data {
  constr(1, [constr(1, [b_data(identifier), i_data(1), i_data(1)])])
}

pub fn signer_keys() -> Data {
  key_material([vectors.signer_text()], threshold(1))
}

pub fn good_datum() -> Data {
  live_datum(parameters().identifier, born_at, False, False, signer_keys())
}

/// The representative asset of the wallet's identity, from the released naming functions.
pub fn representative(p: Parameters) -> Token {
  consumer.representative_asset(
    identity.hash,
    identity.code,
    identity.key_of,
    parameters.context(p),
  )
}

/// Another identifier, well formed and unlike the wallet's: same length, other code and other characters.
pub fn other_identifier() -> ByteArray {
  bytearray.concat("F", bytearray.drop(parameters().identifier, 1))
}

pub fn checkpoint_with(datum: Data, quantity: Int) -> Output {
  checkpoint_of(parameters(), datum, quantity)
}

/// A checkpoint output for the registry and credential of the parameters, holding `quantity` of the
/// representative asset the parameters' identifier has.
pub fn checkpoint_of(p: Parameters, datum: Data, quantity: Int) -> Output {
  let Token { policy, name } = representative(p)
  let value = if quantity == 0 {
    assets.from_lovelace(2_000_000)
  } else {
    assets.from_lovelace(2_000_000) |> assets.add(policy, name, quantity)
  }
  Output {
    address: Address {
      payment_credential: Script(p.checkpoint_credential),
      stake_credential: None,
    },
    value,
    datum: InlineDatum(datum),
    reference_script: None,
  }
}

pub fn good_checkpoint() -> Output {
  checkpoint_with(good_datum(), 1)
}

pub fn reference(index: Int, output: Output) -> Input {
  Input {
    output_reference: OutputReference {
      transaction_id: #"c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0",
      output_index: index,
    },
    output,
  }
}

// ------------------------------------------------------------------ spends

/// A transaction under test: what the ledger would hand the script, before it is assembled.
pub type Scenario {
  parameters: Parameters,
  own: OutputReference,
  inputs: List<Input>,
  references: List<Input>,
  outputs: List<Output>,
  lower_bound: Option<Int>,
  /// The last instant the transaction is valid at, when it has one.
  upper_bound: Option<Int>,
  redeemer: Redeemer,
}

pub fn lovelace_output(address: Address, lovelace: Int) -> Output {
  Output {
    address,
    value: assets.from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

pub fn input_of(reference: OutputReference, output: Output) -> Input {
  Input { output_reference: reference, output }
}

pub fn with_value(output: Output, value: Value) -> Output {
  Output { ..output, value }
}

pub fn token(name: ByteArray, quantity: Int) -> Value {
  assets.from_asset(
    #"ee000000000000000000000000000000000000000000000000000000",
    name,
    quantity,
  )
}

/// The signed spend a text vector describes, on a transaction every rule accepts: the spent output alone
/// at the wallet address, the payment, the change when the text names one, and the fee payer's change.
pub fn signed(v: TextVector) -> Scenario {
  let change = when v.change is {
    Some(c) -> c
    None -> 0
  }
  let spent = lovelace_output(wallet(), v.payment_lovelace + change)
  let payment = lovelace_output(v.payment_address, v.payment_lovelace)
  let outputs = when v.change is {
    Some(c) -> [payment, lovelace_output(wallet(), c)]
    None -> [payment]
  }
  Scenario {
    parameters: parameters_for(v),
    own: v.spent,
    inputs: [input_of(v.spent, spent)],
    references: [
      reference(0, good_checkpoint()),
      reference(
        1,
        attestation_output(parameters_for(v), good_facts(parameters_for(v))),
      ),
    ],
    outputs: list.concat(outputs, [lovelace_output(fee_payer(), 1_700_000)]),
    lower_bound: Some(now()),
    upper_bound: Some(upper()),
    redeemer: Signed {
      signature: v.signature,
      payment_index: 0,
      change_index: when v.change is {
        Some(_) -> Some(1)
        None -> None
      },
    },
  }
}

pub fn fee_payer() -> Address {
  Address {
    payment_credential: VerificationKey(
      #"55555555555555555555555555555555555555555555555555555555",
    ),
    stake_credential: None,
  }
}

pub fn transaction(s: Scenario) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: s.inputs,
    reference_inputs: s.references,
    outputs: s.outputs,
    validity_range: validity(s.lower_bound, s.upper_bound),
  }
}

// ------------------------------------------------------------------ merges and variants

pub fn wallet_input(index: Int, output: Output) -> Input {
  input_of(
    OutputReference {
      transaction_id: #"d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0",
      output_index: index,
    },
    output,
  )
}

/// A merge of `count` outputs of `each` lovelace at the wallet address into one output back.
pub fn merge(count: Int, each: Int) -> Scenario {
  let inputs = list.map(
    list.range(0, count - 1),
    fn(i) { wallet_input(i, lovelace_output(wallet(), each)) },
  )
  expect [first, ..] = inputs
  Scenario {
    parameters: parameters(),
    own: first.output_reference,
    inputs,
    references: [],
    outputs: [lovelace_output(wallet(), count * each)],
    lower_bound: None,
    upper_bound: None,
    redeemer: Merge,
  }
}

fn other_credential() -> ByteArray {
  #"12121212121212121212121212121212121212121212121212121212"
}

fn key_text_with_code(code: ByteArray) -> ByteArray {
  bytearray.concat(code, bytearray.drop(vectors.signer_text(), 1))
}

fn checkpoint_with_keys(keys: Data) -> Output {
  checkpoint_with(
    live_datum(parameters().identifier, born_at, False, False, keys),
    1,
  )
}

/// Reference inputs that must each be refused, however the rest of the transaction is signed.
pub fn refused_references() -> List<(ByteArray, List<Input>)> {
  let p = parameters()
  let good = good_checkpoint()
  let signer = vectors.signer_text()
  let weighted = constr(
    1,
    [list_data([list_data([constr(0, [i_data(1), i_data(1)])])])],
  )
  [
    ("no checkpoint", []),
    (
      "frozen",
      [
        reference(
          0,
          checkpoint_with(
            live_datum(p.identifier, born_at, False, True, signer_keys()),
            1,
          ),
        ),
      ],
    ),
    (
      "poisoned",
      [
        reference(
          0,
          checkpoint_with(
            live_datum(p.identifier, born_at, True, False, signer_keys()),
            1,
          ),
        ),
      ],
    ),
    (
      "one millisecond too young",
      [
        reference(
          0,
          checkpoint_with(
            live_datum(p.identifier, born_at + 1, False, False, signer_keys()),
            1,
          ),
        ),
      ],
    ),
    (
      "termination pending",
      [reference(0, checkpoint_with(pending_datum(p.identifier), 1))],
    ),
    (
      "another identifier in the datum of the wallet's checkpoint",
      [
        reference(
          0,
          checkpoint_with(
            live_datum(other_identifier(), born_at, False, False, signer_keys()),
            1,
          ),
        ),
      ],
    ),
    (
      "the checkpoint of another identifier",
      [
        reference(
          0,
          checkpoint_of(
            Parameters { ..p, identifier: other_identifier() },
            live_datum(other_identifier(), born_at, False, False, signer_keys()),
            1,
          ),
        ),
      ],
    ),
    (
      "no representative asset",
      [reference(0, checkpoint_with(good_datum(), 0))],
    ),
    (
      "two representative assets",
      [reference(0, checkpoint_with(good_datum(), 2))],
    ),
    (
      "another checkpoint credential",
      [
        reference(
          0,
          Output {
            ..good,
            address: Address {
              payment_credential: Script(other_credential()),
              stake_credential: None,
            },
          },
        ),
      ],
    ),
    (
      "a stake part on the checkpoint address",
      [
        reference(
          0,
          Output {
            ..good,
            address: Address {
              payment_credential: Script(p.checkpoint_credential),
              stake_credential: Some(Inline(VerificationKey(other_stake))),
            },
          },
        ),
      ],
    ),
    ("no datum", [reference(0, Output { ..good, datum: NoDatum })]),
    ("two consumable checkpoints", [reference(0, good), reference(1, good)]),
    (
      "several current keys",
      [
        reference(
          0,
          checkpoint_with_keys(
            key_material([signer, vectors.other_signer_text()], threshold(1)),
          ),
        ),
      ],
    ),
    (
      "a threshold of two",
      [reference(0, checkpoint_with_keys(key_material([signer], threshold(2))))],
    ),
    (
      "a weighted threshold",
      [reference(0, checkpoint_with_keys(key_material([signer], weighted)))],
    ),
    (
      "no current key",
      [reference(0, checkpoint_with_keys(key_material([], threshold(1))))],
    ),
    (
      "a key of another code",
      [
        reference(
          0,
          checkpoint_with_keys(
            key_material([key_text_with_code("E")], threshold(1)),
          ),
        ),
      ],
    ),
    (
      "a key one character short",
      [
        reference(
          0,
          checkpoint_with_keys(
            key_material([bytearray.take(signer, 43)], threshold(1)),
          ),
        ),
      ],
    ),
    (
      "a key one character long",
      [
        reference(
          0,
          checkpoint_with_keys(
            key_material([bytearray.concat(signer, "A")], threshold(1)),
          ),
        ),
      ],
    ),
    (
      "a key of forty-eight characters",
      [
        reference(
          0,
          checkpoint_with_keys(
            key_material([bytearray.concat(signer, "AAAA")], threshold(1)),
          ),
        ),
      ],
    ),
    (
      "a key with a foreign character",
      [
        reference(
          0,
          checkpoint_with_keys(
            key_material(
              [
                bytearray.concat(
                  bytearray.take(signer, 10),
                  bytearray.concat("+", bytearray.drop(signer, 11)),
                ),
              ],
              threshold(1),
            ),
          ),
        ),
      ],
    ),
    (
      "a key with non-zero padding bits",
      [
        reference(
          0,
          checkpoint_with_keys(
            key_material(
              [
                bytearray.concat(
                  "D",
                  bytearray.concat("Q", bytearray.drop(signer, 2)),
                ),
              ],
              threshold(1),
            ),
          ),
        ),
      ],
    ),
  ]
}

// ------------------------------------------------------------------ attestations

/// The validity range of a transaction: both bounds inclusive, an absent one unbounded.
pub fn validity(lower: Option<Int>, upper: Option<Int>) -> Interval<Int> {
  Interval {
    lower_bound: when lower is {
      Some(t) -> IntervalBound { bound_type: Finite(t), is_inclusive: True }
      None -> IntervalBound { bound_type: NegativeInfinity, is_inclusive: True }
    },
    upper_bound: when upper is {
      Some(t) -> IntervalBound { bound_type: Finite(t), is_inclusive: True }
      None -> IntervalBound { bound_type: PositiveInfinity, is_inclusive: True }
    },
  }
}

pub const milliseconds_per_minute: Int = 60_000

/// The instant the good attestation states: the first instant the good checkpoint counts.
pub fn attested_at() -> Int {
  now()
}

/// Where the good spends stop being valid: well inside the attestation's window, whatever window the vectors fix.
pub fn upper() -> Int {
  attested_at() + milliseconds_per_minute
}

/// The last instant the attestation counts for the window of the parameters.
pub fn deadline(p: Parameters) -> Int {
  attested_at() + p.attestation_window * milliseconds_per_minute
}

/// The registry's name, from the released derivation the consumer rule itself uses.
pub fn registry_name(p: Parameters) -> ByteArray {
  registry_asset(identity.hash, identity.code, parameters.context(p)).name
}

/// What an attestation of the checkpoint datum states, the checkpoint read by the release's own decoder: the
/// registry's name, the identifier, the establishment event with its keys, and `attested_at`.
pub fn facts_of(
  p: Parameters,
  checkpoint: Data,
  at: Int,
) -> PresentedAttestation {
  expect Some(position) = live_position(checkpoint)
  PresentedAttestation {
    registry: registry_name(p),
    aid: position.aid,
    attestation: Attestation {
      s: position.sn,
      d: #"d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1d1",
      ee: position.sn,
      k: position.k,
      n: position.n,
      attested_at: at,
      count: 1,
    },
  }
}

/// The attestation of the good checkpoint, stated at `attested_at()`.
pub fn good_facts(p: Parameters) -> PresentedAttestation {
  facts_of(p, good_datum(), attested_at())
}

/// The output that holds the token named by `name` under the attestation policy of the parameters, with `datum`.
pub fn token_output(p: Parameters, name: ByteArray, datum: Datum) -> Output {
  Output {
    address: Address {
      payment_credential: VerificationKey(
        #"66666666666666666666666666666666666666666666666666666666",
      ),
      stake_credential: None,
    },
    value: assets.from_lovelace(2_000_000)
      |> assets.add(p.attestation_policy, name, 1),
    datum,
    reference_script: None,
  }
}

/// The attestation of the facts as the release's minting makes it: the token named by the hash of the facts, held by
/// an output whose inline datum is the facts.
pub fn attestation_output(p: Parameters, facts: PresentedAttestation) -> Output {
  token_output(p, attestation_name(facts), InlineDatum(attestation_data(facts)))
}

/// The same, as a reference input at position 1.
pub fn attestation_reference(
  p: Parameters,
  facts: PresentedAttestation,
) -> Input {
  reference(1, attestation_output(p, facts))
}

/// The attestation of the checkpoint a case carries, built from the datum of its first reference, so that a refused
/// checkpoint is refused by its own rule and not by a mismatch with an attestation of another state. A checkpoint whose
/// datum has no position is beside the attestation of the wallet's good one.
pub fn attestation_beside(p: Parameters, references: List<Input>) -> Input {
  when list.head(references) is {
    Some(first) ->
      when first.output.datum is {
        InlineDatum(datum) ->
          when live_position(datum) is {
            Some(_) ->
              attestation_reference(p, facts_of(p, datum, attested_at()))
            None -> attestation_reference(p, good_facts(p))
          }
        _ -> attestation_reference(p, good_facts(p))
      }
    None -> attestation_reference(p, good_facts(p))
  }
}

/// The facts record with the field at `position` replaced: the datum of an output whose token is named for other facts.
pub fn facts_with_field(
  facts: PresentedAttestation,
  position: Int,
  replacement: Data,
) -> Data {
  let Pair(index, fields) = builtin.un_constr_data(attestation_data(facts))
  constr_data(
    index,
    list.indexed_map(
      fields,
      fn(i, field) {
        if i == position {
          replacement
        } else {
          field
        }
      },
    ),
  )
}

/// The fields of the facts record, in the order the token name hashes them.
pub const facts_fields: Int = 10

/// The scenario with `extra` references after the checkpoint's, and no attestation beside them.
pub fn without_attestation(s: Scenario) -> Scenario {
  Scenario { ..s, references: [reference(0, good_checkpoint())] }
}

/// The scenario with the attestation output given as the second reference input.
pub fn with_attestation_output(s: Scenario, output: Output) -> Scenario {
  Scenario {
    ..s,
    references: [reference(0, good_checkpoint()), reference(1, output)],
  }
}
