//// The checkpoint's current key: the recorded preprod checkpoint, every state the lifecycle can be in, and every
//// shape of key material the script refuses.

use aiken/collection/list
use aiken/crypto.{verify_ed25519_signature}
use aiken/primitive/bytearray
use cardano/assets
use cardano/transaction.{InlineDatum, Input, Output}
use cardano_keri/consumer.{Token}
use sckw/checkpoint_key
use sckw/fixture
use sckw/parameters.{Parameters}
use sckw/vector_types.{LiveCheckpoint}
use sckw/vectors

// The key of the checkpoint the script authenticated, without the datum it comes with.
fn key_read(
  parameters: Parameters,
  reference_inputs: List<Input>,
  now: Int,
) -> Option<ByteArray> {
  when checkpoint_key.checkpoint_key(parameters, reference_inputs, now) is {
    Some((key, _)) -> Some(key)
    None -> None
  }
}

// The recorded output was created by the registry of the release before the pinned one, whose name did not include the
// application policy, so the pinned naming derives another representative asset for it. These tests keep the recorded
// datum, key and signature, which are real producer output, and give the output the asset the pinned naming derives:
// they test the key extraction and the signature on a real datum, not that the recorded output is consumable today.
fn live_under_the_pinned_naming(live: LiveCheckpoint) -> Output {
  let Token { policy, name } = fixture.representative(live.parameters)
  Output {
    ..live.output,
    value: assets.from_lovelace(assets.lovelace_of(live.output.value))
      |> assets.add(policy, name, 1),
  }
}

// The recorded checkpoint of the registry the wallet fixtures belong to is under the pinned naming as the chain returned it: nothing
// is given to the output, and the key read is the datum's current key.
test the_recorded_checkpoint_holds_the_asset_the_pinned_naming_derives_and_gives_the_current_key_of_the_identity() {
  let recorded = vectors.recorded_checkpoint()
  let token = fixture.representative(recorded.parameters)
  let now = recorded.born_at + recorded.parameters.window
  and {
    assets.quantity_of(recorded.output.value, token.policy, token.name) == 1,
    key_read(recorded.parameters, [fixture.reference(0, recorded.output)], now) == Some(
      recorded.current_key,
    ),
    key_read(
      recorded.parameters,
      [fixture.reference(0, recorded.output)],
      now - 1,
    ) == None,
  }
}

// The control of the one above: the output of the earlier registry, as recorded, is not this registry's checkpoint.
test the_checkpoint_of_the_earlier_registry_is_not_the_checkpoint_of_the_recorded_registry() {
  let recorded = vectors.recorded_checkpoint()
  let earlier = vectors.live_checkpoint()
  let now = recorded.born_at + recorded.parameters.window
  key_read(recorded.parameters, [fixture.reference(0, earlier.output)], now) == None
}

test the_recorded_datum_under_the_pinned_naming_gives_the_current_key_of_the_identity() {
  let live = vectors.live_checkpoint()
  let now = live.born_at + live.parameters.window
  key_read(
    live.parameters,
    [fixture.reference(0, live_under_the_pinned_naming(live))],
    now,
  ) == Some(live.current_key)
}

test the_recorded_preprod_asset_is_under_the_previous_generations_name_and_the_pinned_naming_refuses_it() {
  let live = vectors.live_checkpoint()
  let token = fixture.representative(live.parameters)
  let now = live.born_at + live.parameters.window
  // the recorded output holds exactly one asset of the registry's state policy, under a name the pinned naming does not derive
  expect [(policy, name, quantity)] = list.filter(
    assets.flatten(live.output.value),
    fn(asset) { asset.1st == live.parameters.state_policy },
  )
  and {
    policy == token.policy,
    quantity == 1,
    name != token.name,
    assets.quantity_of(live.output.value, token.policy, token.name) == 0,
    key_read(live.parameters, [fixture.reference(0, live.output)], now) == None,
  }
}

test the_recorded_datum_is_too_young_one_millisecond_before_its_window_ends() {
  let live = vectors.live_checkpoint()
  let now = live.born_at + live.parameters.window
  let at = fixture.reference(0, live_under_the_pinned_naming(live))
  and {
    key_read(live.parameters, [at], now) != None,
    key_read(live.parameters, [at], now - 1) == None,
  }
}

test the_real_signature_of_the_identity_verifies_under_the_key_extracted_from_the_recorded_datum() {
  let live = vectors.live_checkpoint()
  let now = live.born_at + live.parameters.window
  expect Some(key) = key_read(
    live.parameters,
    [fixture.reference(0, live_under_the_pinned_naming(live))],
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
  key_read(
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
  key_read(
    fixture.parameters(),
    [unrelated, fixture.reference(0, fixture.good_checkpoint())],
    fixture.now(),
  ) == Some(vectors.signer())
}

test every_refused_checkpoint_is_refused_and_the_good_one_is_not() {
  let refused = fixture.refused_references()
  and {
    key_read(
      fixture.parameters(),
      [fixture.reference(0, fixture.good_checkpoint())],
      fixture.now(),
    ) != None,
    list.length(refused) >= 20,
    list.all(
      refused,
      fn(case) {
        key_read(fixture.parameters(), case.2nd, fixture.now()) == None
      },
    ),
  }
}

test the_datum_read_is_the_datum_of_the_one_authenticated_checkpoint() {
  let p = fixture.parameters()
  let advanced = fixture.live_datum_at(
    p.identifier,
    2,
    fixture.born_at,
    False,
    False,
    fixture.signer_keys(),
  )
  let lookalike = Output {
    ..fixture.checkpoint_with(fixture.good_datum(), 0),
    address: fixture.wallet(),
  }
  expect Some((key, datum)) = checkpoint_key.checkpoint_key(
    p,
    [
      fixture.reference(1, lookalike),
      fixture.reference(0, fixture.checkpoint_with(advanced, 1)),
    ],
    fixture.now(),
  )
  and {
    key == vectors.signer(),
    datum == advanced,
    datum != fixture.good_datum(),
    InlineDatum(datum) == fixture.checkpoint_with(advanced, 1).datum,
  }
}
