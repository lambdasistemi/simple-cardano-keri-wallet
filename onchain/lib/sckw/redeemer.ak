//// The redeemer of the wallet script: a signed spend or a merge.

/// A signed spend carries the 64 signature bytes and the positions, among the transaction's outputs, of the
/// payment and of the change. The positions only locate outputs: the signed text never depends on them.
/// A merge carries nothing: the script reads everything from the transaction.
pub type Redeemer {
  Signed { signature: ByteArray, payment_index: Int, change_index: Option<Int> }
  Merge
}
