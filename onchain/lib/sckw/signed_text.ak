//// The one text a payment is signed over, written from the transaction.

use cardano/address.{Address}
use cardano/transaction.{OutputReference}

/// JSON, UTF-8, no spaces, keys in the fixed order of the published layout. A destination with a pointer stake
/// part has no text.
pub fn signed_text(
  _network: Int,
  _spent: OutputReference,
  _payment_address: Address,
  _payment_lovelace: Int,
  _change_lovelace: Option<Int>,
) -> Option<ByteArray> {
  None
}
