//// The text of an address, against the published vectors of the signed text layout.

use aiken/collection/list
use aiken/primitive/bytearray
use cardano/address.{Address, Pointer, Script}
use sckw/bech32
use sckw/vectors

test the_bytes_of_every_published_destination_are_header_and_hashes() {
  let all = vectors.text_vectors()
  and {
    list.length(all) >= 6,
    list.all(
      all,
      fn(v) {
        bech32.address_bytes(v.network, v.payment_address) == Some(
          v.payment_bytes,
        )
      },
    ),
  }
}

test the_text_of_every_published_destination_is_its_bech32() {
  let all = vectors.text_vectors()
  and {
    list.length(all) >= 6,
    list.all(
      all,
      fn(v) {
        bech32.address_text(v.network, v.payment_address) == Some(
          v.payment_text,
        )
      },
    ),
  }
}

test the_published_destinations_cover_every_address_type_and_both_networks() {
  let all = vectors.text_vectors()
  let types = list.map(all, fn(v) { bytearray.at(v.payment_bytes, 0) / 16 })
  and {
    list.has(types, 0),
    list.has(types, 1),
    list.has(types, 2),
    list.has(types, 3),
    list.has(types, 6),
    list.has(types, 7),
    list.any(all, fn(v) { v.network == 0 }),
    list.any(all, fn(v) { v.network == 1 }),
  }
}

test a_pointer_stake_part_has_no_text() {
  let pointer = Address {
    payment_credential: Script(
      #"11111111111111111111111111111111111111111111111111111111",
    ),
    stake_credential: Some(
      Pointer { slot_number: 1, transaction_index: 2, certificate_index: 3 },
    ),
  }
  expect [first, ..] = vectors.text_vectors()
  and {
    bech32.address_text(first.network, first.payment_address) != None,
    bech32.address_text(0, pointer) == None,
    bech32.address_bytes(0, pointer) == None,
  }
}
