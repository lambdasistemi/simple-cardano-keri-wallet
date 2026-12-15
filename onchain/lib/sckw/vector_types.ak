//// The shapes of the published vectors, as the generated module `sckw/vectors` builds them.

use cardano/address.{Address}
use cardano/transaction.{Output, OutputReference}
use sckw/parameters.{Parameters}
use sckw/redeemer.{Redeemer}

/// One signed text vector: the transaction pieces the text is written from, the text, and signatures of a test key.
pub type TextVector {
  id: ByteArray,
  network: Int,
  spent: OutputReference,
  payment_address: Address,
  payment_bytes: ByteArray,
  payment_text: ByteArray,
  payment_lovelace: Int,
  change: Option<Int>,
  text: ByteArray,
  signature: ByteArray,
  altered_text: ByteArray,
  altered_signature: ByteArray,
  other_signature: ByteArray,
}

pub type RedeemerVector {
  id: ByteArray,
  cbor: ByteArray,
  redeemer: Redeemer,
}

pub type AddressVector {
  id: ByteArray,
  parameters: Parameters,
  parameters_cbor: ByteArray,
}

/// The recorded live checkpoint of a preprod identifier and a real signature of that identifier.
pub type LiveCheckpoint {
  parameters: Parameters,
  output: Output,
  born_at: Int,
  current_key: ByteArray,
  payload: ByteArray,
  signature: ByteArray,
  datum_cbor: ByteArray,
}

/// The checkpoint recorded from the registry the wallet fixtures belong to, exactly as the chain index returned it.
pub type RecordedCheckpoint {
  parameters: Parameters,
  output: Output,
  born_at: Int,
  current_key: ByteArray,
}

/// A destination no signed text can name: a valid address whose stake part is a pointer.
pub type RefusedDestination {
  id: ByteArray,
  network: Int,
  address: Address,
}
