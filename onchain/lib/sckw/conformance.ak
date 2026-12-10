//// The wallet's holding filter, run on the rows of the released corpus.
////
//// A row is judged by the same function the validator calls to find the checkpoint, with the row's own
//// interpretation tables in place of the concrete naming functions.

use aiken/collection/list
use cardano_keri/consumer_table_interpretation.{
  Query, eligible, table_code, table_decode, table_hash, table_key_of, verdict,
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

/// Rows the release refuses only because their waiting time is not the release's own; the wallet's waiting
/// time is its own parameter, so for these rows the wallet answers by the row's time.
pub const waiting_time_rows: List<ByteArray> = ["same_release_w_substitution"]

/// The wallet answers as the release's generic rule does for the row's own parameters, and as the published
/// verdict, except on the rows that differ only by the release's fixed waiting time.
pub fn conforms(name: ByteArray, q: Query) -> Bool {
  let wallet = wallet_verdict(q)
  and {
    wallet == eligible(q, q.params),
    wallet == verdict(q) || list.has(waiting_time_rows, name) && eligible(
      q,
      q.params,
    ) != verdict(q),
  }
}
