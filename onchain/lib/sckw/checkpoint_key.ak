//// The current key of the identity's checkpoint, read from the reference inputs.

use cardano/transaction.{Input, Output}
use cardano_keri/consumer.{
  CodeFn, Context, DecodeFn, Environment, HashFn, KeyFn,
}
use sckw/parameters.{Parameters}

/// The outputs that satisfy the consumer rule for the context at `now`.
pub fn consumable_checkpoints(
  _hash: HashFn,
  _code: CodeFn,
  _key_of: KeyFn,
  _decode: DecodeFn,
  _context: Context,
  _environment: Environment,
  _window: Int,
  _now: Int,
  _outputs: List<Output>,
) -> List<Output> {
  []
}

/// The 32 raw bytes of the one current key, when exactly one reference input is a consumable checkpoint
/// with exactly one current key under an unweighted threshold of one.
pub fn checkpoint_key(
  _parameters: Parameters,
  _reference_inputs: List<Input>,
  _now: Int,
) -> Option<ByteArray> {
  None
}
