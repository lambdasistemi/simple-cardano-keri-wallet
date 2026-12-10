//// The redeemer and the parameters, as the off-chain layouts write them and the script reads them.

use aiken/cbor
use aiken/collection/list
use sckw/redeemer.{Redeemer}
use sckw/vectors

test the_published_redeemers_are_what_the_script_type_serialises_to() {
  let all = vectors.redeemer_vectors()
  and {
    list.length(all) >= 4,
    list.all(all, fn(v) { cbor.serialise(v.redeemer) == v.cbor }),
  }
}

test the_published_redeemer_bytes_read_back_as_the_script_type() {
  list.all(
    vectors.redeemer_vectors(),
    fn(v) {
      expect Some(data) = cbor.deserialise(v.cbor)
      expect read: Redeemer = data
      read == v.redeemer
    },
  )
}

test the_published_parameters_are_what_the_script_type_serialises_to() {
  let all = vectors.address_vectors()
  and {
    list.length(all) >= 5,
    list.all(all, fn(v) { cbor.serialise(v.parameters) == v.parameters_cbor }),
  }
}
