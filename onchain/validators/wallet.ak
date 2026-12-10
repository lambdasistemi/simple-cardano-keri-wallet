//// Placeholder spending validator of the simple Cardano KERI wallet.
////
//// It refuses every spend. It imports the four modules of the pinned
//// cardano-keri release that the wallet's rules will be built on, and the
//// tests below call each of them, so that building this project proves the
//// pin resolves and exposes what the wallet needs.

use cardano/transaction.{OutputReference, Transaction}
use cardano_keri/base64url
use cardano_keri/consumer
use cardano_keri/consumer_checkpoint_datum
use cardano_keri/consumer_identity_bytes

validator wallet {
  spend(
    _datum: Option<Data>,
    _redeemer: Data,
    _own_reference: OutputReference,
    _transaction: Transaction,
  ) {
    False
  }

  else(_) {
    fail
  }
}

test pinned_base64url_decodes_one_group() {
  base64url.decode("AAAA") == Some(#"000000")
}

test pinned_identity_bytes_round_trip() {
  consumer_identity_bytes.unpack(consumer_identity_bytes.pack(#"0102")) == #"0102"
}

test pinned_checkpoint_decoder_refuses_a_number() {
  let decoded: Option<consumer.DecodedDatum> = consumer_checkpoint_datum.decode_data(
    42,
  )
  decoded == None
}
