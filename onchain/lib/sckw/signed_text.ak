//// The one text a payment is signed over, written from the transaction.

use aiken/primitive/bytearray
use aiken/primitive/int
use aiken/primitive/string
use cardano/address.{Address}
use cardano/transaction.{OutputReference}
use sckw/bech32

fn decimal(n: Int) -> ByteArray {
  string.to_bytearray(int.to_string(n))
}

const digits: ByteArray = "0123456789abcdef"

// Lowercase hexadecimal: the standard library writes capitals.
fn lowercase_hex(bytes: ByteArray) -> ByteArray {
  bytearray.foldr(
    bytes,
    #"",
    fn(byte, rest) {
      bytearray.push(
        bytearray.push(rest, bytearray.at(digits, byte % 16)),
        bytearray.at(digits, byte / 16),
      )
    },
  )
}

/// JSON, UTF-8, no spaces, keys in the fixed order of the published layout. A destination with a pointer stake
/// part has no text.
pub fn signed_text(
  network: Int,
  spent: OutputReference,
  payment_address: Address,
  payment_lovelace: Int,
  change_lovelace: Option<Int>,
) -> Option<ByteArray> {
  when bech32.address_text(network, payment_address) is {
    None -> None
    Some(destination) -> {
      let head = bytearray.concat(
        "{\"domain\":\"simple-cardano-keri-wallet/unlock/1\",\"spend\":\"",
        bytearray.concat(
          lowercase_hex(spent.transaction_id),
          bytearray.concat(
            "#",
            bytearray.concat(
              decimal(spent.output_index),
              bytearray.concat(
                "\",\"payment\":",
                bytearray.concat(
                  decimal(payment_lovelace),
                  bytearray.concat(
                    ",\"to\":\"",
                    bytearray.concat(destination, "\""),
                  ),
                ),
              ),
            ),
          ),
        ),
      )
      when change_lovelace is {
        None -> Some(bytearray.concat(head, "}"))
        Some(change) ->
          Some(
            bytearray.concat(
              head,
              bytearray.concat(
                ",\"change\":",
                bytearray.concat(decimal(change), "}"),
              ),
            ),
          )
      }
    }
  }
}
