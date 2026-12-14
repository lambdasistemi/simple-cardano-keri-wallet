//// The current key of the identity's checkpoint, read from the reference inputs.

use aiken/builtin
use aiken/collection/list
use aiken/primitive/bytearray
use cardano/transaction.{InlineDatum, Input, Output}
use cardano_keri/base64url
use cardano_keri/consumer.{
  CodeFn, Context, DecodeFn, Environment, HashFn, KeyFn, Params,
  consumable_holding,
}
use cardano_keri/consumer_checkpoint_datum.{KeyMaterial, Unweighted}
use cardano_keri/consumer_identity_bytes as identity
use sckw/parameters.{Parameters}
use sckw/parameters as registry

/// The outputs that satisfy the consumer rule for the context at `now`. The rule reads only the waiting time of
/// its checkpoint terms: the wallet's own window.
pub fn consumable_checkpoints(
  hash: HashFn,
  code: CodeFn,
  key_of: KeyFn,
  decode: DecodeFn,
  context: Context,
  environment: Environment,
  window: Int,
  now: Int,
  outputs: List<Output>,
) -> List<Output> {
  let terms = Params { d: 0, b: 0, p: 0, w: window }
  list.filter(
    outputs,
    fn(output) {
      consumable_holding(
        hash,
        code,
        key_of,
        decode,
        context,
        environment,
        terms,
        now,
        output,
      )
    },
  )
}

// The 32 raw bytes behind a qualified key text of code `D`: the text without its code, behind one more `A`, is
// base64url of a zero byte and the key. The zero byte is also what makes the text canonical.
fn raw_key(text: ByteArray) -> Option<ByteArray> {
  if bytearray.length(text) == 44 && bytearray.at(text, 0) == 68 {
    when base64url.decode(bytearray.concat("A", bytearray.drop(text, 1))) is {
      Some(bytes) ->
        if bytearray.at(bytes, 0) == 0 {
          Some(bytearray.drop(bytes, 1))
        } else {
          None
        }
      None -> None
    }
  } else {
    None
  }
}

// The key material of a checkpoint that already satisfied the consumer rule, so its datum is a live form whose
// last field is the key material.
fn current_key(output: Output) -> Option<ByteArray> {
  expect InlineDatum(raw) = output.datum
  expect Pair(1, [form]) = builtin.un_constr_data(raw)
  expect Pair(0, fields) = builtin.un_constr_data(form)
  expect [_, _, _, _, _, _, _, _, material] = fields
  when consumer_checkpoint_datum.key_material(material) is {
    Some(KeyMaterial { cur_keys: [text], cur_threshold: Unweighted(1), .. }) ->
      raw_key(text)
    _ -> None
  }
}

/// The 32 raw bytes of the one current key and the datum of the checkpoint they were read from, when exactly one
/// reference input is a consumable checkpoint with exactly one current key under an unweighted threshold of one.
/// The datum is the one the consumer rule authenticated, so whatever is judged against "the checkpoint" is this one.
pub fn checkpoint_key(
  parameters: Parameters,
  reference_inputs: List<Input>,
  now: Int,
) -> Option<(ByteArray, Data)> {
  when
    consumable_checkpoints(
      identity.hash,
      identity.code,
      identity.key_of,
      consumer_checkpoint_datum.decode,
      registry.context(parameters),
      registry.environment(parameters),
      parameters.window,
      now,
      list.map(reference_inputs, fn(input) { input.output }),
    )
  is {
    [checkpoint] ->
      when current_key(checkpoint) is {
        Some(key) -> {
          expect InlineDatum(datum) = checkpoint.datum
          Some((key, datum))
        }
        None -> None
      }
    _ -> None
  }
}
