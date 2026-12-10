//// The bech32 text of an address, as the signed text names the destination.

use cardano/address.{Address}

/// The bech32 text of the payload under the prefix.
pub fn encode(_prefix: ByteArray, _payload: ByteArray) -> ByteArray {
  #""
}

/// The bytes of a Shelley address: the header byte (type and network), the payment hash and the stake hash
/// if any. A pointer stake part has no bytes here.
pub fn address_bytes(_network: Int, _address: Address) -> Option<ByteArray> {
  None
}

/// The text of an address on the network: `addr` on mainnet, `addr_test` elsewhere.
pub fn address_text(_network: Int, _address: Address) -> Option<ByteArray> {
  None
}
