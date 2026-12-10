//// The signed text the script rebuilds, against the published vectors of the layout.

use aiken/collection/list
use aiken/primitive/bytearray
use cardano/address.{Address, Pointer, Script}
use cardano/transaction.{OutputReference}
use sckw/bech32
use sckw/signed_text.{signed_text}
use sckw/vector_types.{TextVector}
use sckw/vectors

fn text_of(v: TextVector) -> Option<ByteArray> {
  signed_text(
    v.network,
    v.spent,
    v.payment_address,
    v.payment_lovelace,
    v.change,
  )
}

test the_text_of_every_published_vector_is_the_published_text() {
  let all = vectors.text_vectors()
  and {
    list.length(all) >= 6,
    list.all(all, fn(v) { text_of(v) == Some(v.text) }),
  }
}

test the_change_field_is_there_exactly_when_change_returns() {
  let all = vectors.text_vectors()
  and {
    list.any(all, fn(v) { v.change == None }),
    list.any(all, fn(v) { v.change != None }),
    list.all(
      all,
      fn(v) {
        expect Some(text) = text_of(v)
        let named = bytearray.index_of(text, "\"change\":") != None
        named == ( v.change != None )
      },
    ),
  }
}

test every_input_of_the_text_changes_the_text() {
  expect [v, other, ..] = vectors.text_vectors()
  expect Some(change) = v.change
  let base = text_of(v)
  let variants = [
    signed_text(
      v.network,
      OutputReference { ..v.spent, output_index: v.spent.output_index + 1 },
      v.payment_address,
      v.payment_lovelace,
      v.change,
    ),
    signed_text(
      v.network,
      OutputReference { ..v.spent, transaction_id: other.spent.transaction_id },
      v.payment_address,
      v.payment_lovelace,
      v.change,
    ),
    signed_text(
      v.network,
      v.spent,
      other.payment_address,
      v.payment_lovelace,
      v.change,
    ),
    signed_text(
      v.network,
      v.spent,
      v.payment_address,
      v.payment_lovelace + 1,
      v.change,
    ),
    signed_text(
      v.network,
      v.spent,
      v.payment_address,
      v.payment_lovelace,
      Some(change + 1),
    ),
    signed_text(v.network, v.spent, v.payment_address, v.payment_lovelace, None),
  ]
  and {
    base == Some(v.text),
    list.all(variants, fn(variant) { variant != None && variant != base }),
  }
}

test a_destination_with_a_pointer_stake_part_has_no_text() {
  expect [v, ..] = vectors.text_vectors()
  let pointer = Address {
    payment_credential: Script(
      #"11111111111111111111111111111111111111111111111111111111",
    ),
    stake_credential: Some(
      Pointer { slot_number: 1, transaction_index: 2, certificate_index: 3 },
    ),
  }
  and {
    text_of(v) == Some(v.text),
    signed_text(v.network, v.spent, pointer, v.payment_lovelace, v.change) == None,
  }
}

test every_destination_the_layout_refuses_has_no_text_here_either() {
  let refused = vectors.refused_destinations()
  expect [v, ..] = vectors.text_vectors()
  and {
    list.length(refused) >= 3,
    text_of(v) == Some(v.text),
    list.all(
      refused,
      fn(r) {
        and {
          signed_text(r.network, v.spent, r.address, 1, None) == None,
          bech32.address_text(r.network, r.address) == None,
        }
      },
    ),
  }
}
