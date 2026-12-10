//// The wallet's holding filter, run on the rows of the released corpus.
////
//// A row is judged by the same function the validator calls to find the checkpoint, with the row's own
//// interpretation tables in place of the concrete naming functions.

use aiken/collection/list
use cardano_keri/consumer_table_interpretation.{
  Query, table_code, table_decode, table_hash, table_key_of, verdict,
}
use sckw/checkpoint_key

pub fn wallet_verdict(q: Query) -> Bool {
  !list.is_empty(
    checkpoint_key.consumable_checkpoints(
      table_hash(q.tables),
      table_code(q.tables),
      table_key_of(q.tables),
      table_decode(q.tables),
      q.context,
      q.environment,
      q.params.w,
      q.now,
      [q.output],
    ),
  )
}

/// The wallet's judgement of the one row the release refuses only because of its fixed waiting time.
///
/// The row's checkpoint was born at 1 and the row's own waiting time is 0, at 1. The release refuses it because
/// its waiting time is 5, not 0. The waiting time of the wallet is a parameter of the wallet, as the Lean
/// consumer rule makes it a parameter of the consumer, so a wallet whose window is 0 accepts a checkpoint born
/// at 1 when it is 1. The expected outcome is written here, not computed.
pub const waiting_time_row: ByteArray = "same_release_w_substitution"

/// What the wallet must answer for a row: the published verdict, except on the waiting time row.
pub fn expected(name: ByteArray, published: Bool) -> Bool {
  if name == waiting_time_row {
    True
  } else {
    published
  }
}

pub fn conforms(name: ByteArray, q: Query) -> Bool {
  wallet_verdict(q) == expected(name, verdict(q))
}
