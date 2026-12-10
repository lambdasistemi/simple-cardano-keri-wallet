//// The checkpoint's current key: the live preprod checkpoint, every state the lifecycle can be in, and every
//// shape of key material the script refuses.

use aiken/collection/list
use aiken/crypto.{verify_ed25519_signature}
use aiken/primitive/bytearray
use cardano/assets
use sckw/checkpoint_key.{checkpoint_key}
use sckw/fixture
use sckw/vectors

test the_live_preprod_checkpoint_gives_the_current_key_of_the_identity() {
  let live = vectors.live_checkpoint()
  let now = live.born_at + live.parameters.window
  checkpoint_key(live.parameters, [fixture.reference(0, live.output)], now) == Some(
    live.current_key,
  )
}

test the_live_checkpoint_holds_the_representative_asset_the_naming_derives() {
  let live = vectors.live_checkpoint()
  let token = fixture.representative(live.parameters)
  assets.quantity_of(live.output.value, token.policy, token.name) == 1
}

test the_live_checkpoint_is_too_young_one_millisecond_before_its_window_ends() {
  let live = vectors.live_checkpoint()
  let now = live.born_at + live.parameters.window
  let at = fixture.reference(0, live.output)
  and {
    checkpoint_key(live.parameters, [at], now) != None,
    checkpoint_key(live.parameters, [at], now - 1) == None,
  }
}

test the_real_signature_of_the_identity_verifies_under_the_extracted_key() {
  let live = vectors.live_checkpoint()
  let now = live.born_at + live.parameters.window
  expect Some(key) = checkpoint_key(
    live.parameters,
    [fixture.reference(0, live.output)],
    now,
  )
  and {
    verify_ed25519_signature(key, live.payload, live.signature),
    !verify_ed25519_signature(
      key,
      bytearray.concat(live.payload, " "),
      live.signature,
    ),
  }
}

test the_test_checkpoint_gives_the_key_the_vectors_name() {
  checkpoint_key(
    fixture.parameters(),
    [fixture.reference(0, fixture.good_checkpoint())],
    fixture.now(),
  ) == Some(vectors.signer())
}

test a_consumable_checkpoint_beside_unrelated_reference_inputs_still_counts() {
  let unrelated = fixture.reference(
    5,
    fixture.lovelace_output(fixture.fee_payer(), 3_000_000),
  )
  checkpoint_key(
    fixture.parameters(),
    [unrelated, fixture.reference(0, fixture.good_checkpoint())],
    fixture.now(),
  ) == Some(vectors.signer())
}

test every_refused_checkpoint_is_refused_and_the_good_one_is_not() {
  let refused = fixture.refused_references()
  and {
    checkpoint_key(
      fixture.parameters(),
      [fixture.reference(0, fixture.good_checkpoint())],
      fixture.now(),
    ) != None,
    list.length(refused) >= 20,
    list.all(
      refused,
      fn(case) {
        checkpoint_key(fixture.parameters(), case.2nd, fixture.now()) == None
      },
    ),
  }
}
