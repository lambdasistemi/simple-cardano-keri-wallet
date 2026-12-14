//// The wallet script, run as the ledger runs it: a signed spend, a merge, and every refusal the
//// specification names. Each refusal sits beside the accepting case it is a mutation of.

use aiken/builtin
use aiken/collection/list
use aiken/interval.{Finite, Interval, IntervalBound}
use aiken/primitive/bytearray
use cardano/address.{Address, Script}
use cardano/assets
use cardano/transaction.{
  DatumHash, InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
  ValidityRange,
}
use cardano_keri/freshness.{
  Attestation, Keys, PresentedAttestation, attestation_domain, attestation_name,
}
use sckw/fixture.{Scenario}
use sckw/parameters.{Parameters}
use sckw/redeemer.{Merge, Redeemer, Signed}
use sckw/vector_types.{TextVector}
use sckw/vectors
use wallet

/// One run of the script, for the input the scenario spends.
fn accepts(s: Scenario) -> Bool {
  wallet.wallet.spend(
    s.parameters,
    None,
    s.redeemer,
    s.own,
    fixture.transaction(s),
  )
}

/// A transaction is valid only when the script accepts for every input it guards.
fn accepted_by_every_input(s: Scenario) -> Bool {
  list.all(
    s.inputs,
    fn(i) {
      i.output.address.payment_credential == Script(fixture.wallet_hash) && accepts(
        Scenario { ..s, own: i.output_reference },
      ) || i.output.address.payment_credential != Script(fixture.wallet_hash)
    },
  )
}

fn published() -> List<TextVector> {
  vectors.text_vectors()
}

/// Every published spend: the base case accepted, the mutation refused.
fn every_vector_refuses(mutate: fn(TextVector, Scenario) -> Scenario) -> Bool {
  let all = published()
  and {
    list.length(all) >= 6,
    list.all(
      all,
      fn(v) {
        let base = fixture.signed(v)
        accepts(base) && !accepts(mutate(v, base))
      },
    ),
  }
}

fn every_vector_with_change_refuses(
  mutate: fn(TextVector, Scenario) -> Scenario,
) -> Bool {
  let all = list.filter(published(), fn(v) { v.change != None })
  and {
    list.length(all) >= 4,
    list.all(
      all,
      fn(v) {
        let base = fixture.signed(v)
        accepts(base) && !accepts(mutate(v, base))
      },
    ),
  }
}

fn replace_output(
  s: Scenario,
  index: Int,
  change: fn(Output) -> Output,
) -> Scenario {
  Scenario {
    ..s,
    outputs: list.indexed_map(
      s.outputs,
      fn(i, o) {
        if i == index {
          change(o)
        } else {
          o
        }
      },
    ),
  }
}

fn tokens() -> assets.Value {
  fixture.token("aa", 3)
}

// ====================================================== the signed spend: the text and the key

test every_published_spend_is_accepted() {
  let all = published()
  and {
    list.length(all) >= 6,
    list.all(all, fn(v) { accepts(fixture.signed(v)) }),
  }
}

test a_signature_over_a_text_with_one_byte_changed_is_refused() {
  every_vector_refuses(
    fn(v, s) {
      Scenario { ..s, redeemer: with_signature(s, v.altered_signature) }
    },
  )
}

test a_signature_by_another_key_is_refused() {
  every_vector_refuses(
    fn(v, s) {
      Scenario { ..s, redeemer: with_signature(s, v.other_signature) }
    },
  )
}

test a_signature_that_is_not_64_bytes_is_refused() {
  every_vector_refuses(
    fn(v, s) {
      Scenario {
        ..s,
        redeemer: with_signature(s, bytearray.take(v.signature, 63)),
      }
    },
  )
}

fn with_signature(s: Scenario, signature: ByteArray) -> Redeemer {
  when s.redeemer is {
    Signed { payment_index, change_index, .. } ->
      Signed { signature, payment_index, change_index }
    Merge -> Merge
  }
}

test a_text_naming_another_output_is_refused() {
  every_vector_refuses(
    fn(v, s) {
      let other = OutputReference {
        ..v.spent,
        output_index: v.spent.output_index + 1,
      }
      Scenario {
        ..s,
        own: other,
        inputs: list.map(
          s.inputs,
          fn(i) { Input { ..i, output_reference: other } },
        ),
      }
    },
  )
}

test a_payment_of_another_amount_is_refused() {
  every_vector_refuses(
    fn(v, s) {
      replace_output(
        s,
        0,
        fn(o) {
          fixture.with_value(o, assets.from_lovelace(v.payment_lovelace + 1))
        },
      )
    },
  )
}

test a_payment_to_another_address_is_refused() {
  every_vector_refuses(
    fn(_v, s) {
      replace_output(
        s,
        0,
        fn(o) { Output { ..o, address: fixture.fee_payer() } },
      )
    },
  )
}

/// The payment moved by `delta` lovelace and the change by the opposite amount: the value of the outputs is the
/// same, so the exact-change rule has nothing to refuse and only the signed text can.
fn value_moved(v: TextVector, delta: Int) -> Scenario {
  let s = fixture.signed(v)
  let change = when v.change is {
    Some(c) -> c
    None -> 0
  }
  let moved_payment = v.payment_lovelace + delta
  let moved_change = change - delta
  let outputs = [
    fixture.lovelace_output(v.payment_address, moved_payment),
    fixture.lovelace_output(fixture.wallet(), moved_change),
    fixture.lovelace_output(fixture.fee_payer(), 1_700_000),
  ]
  Scenario {
    ..s,
    outputs,
    redeemer: Signed {
      signature: v.signature,
      payment_index: 0,
      change_index: Some(1),
    },
  }
}

test value_moved_from_the_change_to_the_payment_is_refused() {
  let all = list.filter(
    published(),
    fn(v) {
      when v.change is {
        Some(c) -> c >= 2
        None -> False
      }
    },
  )
  and {
    list.length(all) >= 4,
    list.all(
      all,
      fn(v) { accepts(fixture.signed(v)) && !accepts(value_moved(v, 1)) },
    ),
  }
}

test value_moved_from_the_payment_to_the_change_is_refused() {
  let all = list.filter(published(), fn(v) { v.payment_lovelace >= 2 })
  and {
    list.length(all) >= 6,
    list.all(
      all,
      fn(v) { accepts(fixture.signed(v)) && !accepts(value_moved(v, -1)) },
    ),
  }
}

test a_change_of_another_amount_is_refused() {
  every_vector_with_change_refuses(
    fn(v, s) {
      expect Some(change) = v.change
      replace_output(
        s,
        1,
        fn(o) { fixture.with_value(o, assets.from_lovelace(change + 1)) },
      )
    },
  )
}

// ====================================================== the signed spend: one output

test a_second_input_from_the_wallet_address_refuses_the_signed_spend() {
  every_vector_refuses(
    fn(_v, s) {
      Scenario {
        ..s,
        inputs: list.concat(
          s.inputs,
          [
            fixture.wallet_input(
              7,
              fixture.lovelace_output(fixture.wallet(), 5_000_000),
            ),
          ],
        ),
      }
    },
  )
}

test a_second_input_at_the_same_script_with_another_stake_part_refuses_the_signed_spend() {
  every_vector_refuses(
    fn(_v, s) {
      Scenario {
        ..s,
        inputs: list.concat(
          s.inputs,
          [
            fixture.wallet_input(
              7,
              fixture.lovelace_output(
                fixture.wallet_with_stake(fixture.other_stake),
                5_000_000,
              ),
            ),
          ],
        ),
      }
    },
  )
}

test an_input_of_another_script_does_not_count_as_a_second_output() {
  let all = published()
  list.all(
    all,
    fn(v) {
      let s = fixture.signed(v)
      accepts(s) && accepts(
        Scenario {
          ..s,
          inputs: list.concat(
            s.inputs,
            [
              fixture.wallet_input(
                7,
                fixture.lovelace_output(fixture.fee_payer(), 5_000_000),
              ),
            ],
          ),
        },
      )
    },
  )
}

// ====================================================== the signed spend: payment and change are exact

test a_payment_holding_a_token_is_refused() {
  every_vector_refuses(
    fn(v, s) {
      replace_output(
        s,
        0,
        fn(o) {
          fixture.with_value(
            o,
            assets.from_lovelace(v.payment_lovelace) |> assets.merge(tokens()),
          )
        },
      )
    },
  )
}

test a_payment_with_a_datum_is_refused() {
  and {
    every_vector_refuses(
      fn(_v, s) {
        replace_output(s, 0, fn(o) { Output { ..o, datum: InlineDatum(1) } })
      },
    ),
    every_vector_refuses(
      fn(_v, s) {
        replace_output(
          s,
          0,
          fn(o) {
            Output {
              ..o,
              datum: DatumHash(
                #"0101010101010101010101010101010101010101010101010101010101010101",
              ),
            }
          },
        )
      },
    ),
  }
}

test a_payment_with_a_reference_script_is_refused() {
  every_vector_refuses(
    fn(_v, s) {
      replace_output(
        s,
        0,
        fn(o) {
          Output {
            ..o,
            reference_script: Some(
              #"02020202020202020202020202020202020202020202020202020202",
            ),
          }
        },
      )
    },
  )
}

/// The spend of an output that also holds tokens: the change must carry them back.
fn with_tokens_in_the_spent_output(v: TextVector) -> Scenario {
  let s = fixture.signed(v)
  expect Some(change) = v.change
  Scenario {
    ..s,
    inputs: list.map(
      s.inputs,
      fn(i) {
        Input {
          ..i,
          output: fixture.with_value(
            i.output,
            assets.from_lovelace(v.payment_lovelace + change)
              |> assets.merge(tokens()),
          ),
        }
      },
    ),
    outputs: list.indexed_map(
      s.outputs,
      fn(index, o) {
        if index == 1 {
          fixture.with_value(
            o,
            assets.from_lovelace(change) |> assets.merge(tokens()),
          )
        } else {
          o
        }
      },
    ),
  }
}

test a_change_that_carries_every_token_back_is_accepted() {
  let all = list.filter(published(), fn(v) { v.change != None })
  and {
    list.length(all) >= 4,
    list.all(all, fn(v) { accepts(with_tokens_in_the_spent_output(v)) }),
  }
}

test a_change_that_drops_a_token_is_refused() {
  let all = list.filter(published(), fn(v) { v.change != None })
  list.all(
    all,
    fn(v) {
      let s = with_tokens_in_the_spent_output(v)
      expect Some(change) = v.change
      accepts(s) && !accepts(
        replace_output(
          s,
          1,
          fn(o) { fixture.with_value(o, assets.from_lovelace(change)) },
        ),
      )
    },
  )
}

test a_change_with_an_extra_token_is_refused() {
  every_vector_with_change_refuses(
    fn(v, s) {
      expect Some(change) = v.change
      replace_output(
        s,
        1,
        fn(o) {
          fixture.with_value(
            o,
            assets.from_lovelace(change) |> assets.merge(tokens()),
          )
        },
      )
    },
  )
}

test a_change_at_another_stake_part_is_refused() {
  every_vector_with_change_refuses(
    fn(_v, s) {
      replace_output(
        s,
        1,
        fn(o) {
          Output {
            ..o,
            address: fixture.wallet_with_stake(fixture.other_stake),
          }
        },
      )
    },
  )
}

test a_change_with_a_datum_or_a_reference_script_is_refused() {
  and {
    every_vector_with_change_refuses(
      fn(_v, s) {
        replace_output(s, 1, fn(o) { Output { ..o, datum: InlineDatum(1) } })
      },
    ),
    every_vector_with_change_refuses(
      fn(_v, s) {
        replace_output(
          s,
          1,
          fn(o) {
            Output {
              ..o,
              reference_script: Some(
                #"02020202020202020202020202020202020202020202020202020202",
              ),
            }
          },
        )
      },
    ),
  }
}

test a_change_goes_back_to_the_full_address_of_the_spent_output() {
  let all = list.filter(published(), fn(v) { v.change != None })
  list.all(
    all,
    fn(v) {
      let base = fixture.signed(v)
      let staked = fixture.wallet_with_stake(fixture.other_stake)
      let at_staked = Scenario {
        ..base,
        inputs: list.map(
          base.inputs,
          fn(i) {
            Input { ..i, output: Output { ..i.output, address: staked } }
          },
        ),
      }
      let back_to_it = replace_output(
        at_staked,
        1,
        fn(o) { Output { ..o, address: staked } },
      )
      accepts(back_to_it) && !accepts(at_staked)
    },
  )
}

/// A signed payment to another instance of the wallet that also merges that instance's outputs into the
/// payment output: the merge rule of the destination is satisfied by an output that is also the payment, so the
/// builder would keep what the payment was meant to deliver.
/// Two wallet instances sign the same payment to the same destination. One transaction that spends both outputs and
/// has a single payment output would be accepted by both scripts, and its builder would keep the payment.
test two_wallets_cannot_share_one_payment_output() {
  expect [v, ..] = list.filter(published(), fn(v) { v.change == None })
  let alice = fixture.signed(v)
  let carol_wallet = Address {
    payment_credential: Script(
      #"4444444444444444444444444444444444444444444444444444444444",
    ),
    stake_credential: None,
  }
  let carol_input = fixture.wallet_input(
    9,
    fixture.lovelace_output(carol_wallet, v.payment_lovelace),
  )
  let together = Scenario {
    ..alice,
    inputs: list.concat(alice.inputs, [carol_input]),
  }
  and {
    accepts(alice),
    // Carol's script would accept the same shared output: the refusal is Alice's script's alone.
    !accepts(together),
  }
}

test an_input_of_an_unrelated_script_refuses_the_signed_spend() {
  every_vector_refuses(
    fn(_v, s) {
      Scenario {
        ..s,
        inputs: list.concat(
          s.inputs,
          [
            fixture.wallet_input(
              9,
              fixture.lovelace_output(
                Address {
                  payment_credential: Script(
                    #"4444444444444444444444444444444444444444444444444444444444",
                  ),
                  stake_credential: None,
                },
                1_000_000,
              ),
            ),
          ],
        ),
      }
    },
  )
}

test a_payment_to_a_wallet_is_refused_when_the_transaction_also_spends_that_wallets_outputs() {
  let all = list.filter(
    published(),
    fn(v) {
      v.change == None && v.payment_address.payment_credential == Script(
        #"22222222222222222222222222222222222222222222222222222222",
      )
    },
  )
  and {
    list.length(all) == 1,
    list.all(
      all,
      fn(v) {
        let alice = fixture.signed(v)
        let bob_inputs = [
          fixture.wallet_input(
            3,
            fixture.lovelace_output(v.payment_address, 1_000_000),
          ),
          fixture.wallet_input(
            4,
            fixture.lovelace_output(v.payment_address, 1_500_000),
          ),
        ]
        // Bob's two outputs merged into one output of exactly the payment: the payment output is the merge output.
        let together = Scenario {
          ..alice,
          inputs: list.concat(alice.inputs, bob_inputs),
        }
        expect Some(first_of_bob) = list.head(bob_inputs)
        let bobs_run = Scenario {
          ..together,
          own: first_of_bob.output_reference,
          redeemer: Merge,
        }
        and {
          accepts(alice),
          accepts(bobs_run),
          !accepts(together),
        }
      },
    ),
  }
}

test a_payment_larger_than_the_spent_output_is_refused() {
  let all = list.filter(published(), fn(v) { v.change == None })
  and {
    list.length(all) >= 2,
    list.all(
      all,
      fn(v) {
        let s = fixture.signed(v)
        accepts(s) && !accepts(
          replace_output(
            s,
            0,
            fn(o) {
              fixture.with_value(
                o,
                assets.from_lovelace(v.payment_lovelace + 1),
              )
            },
          ),
        )
      },
    ),
  }
}

/// The owner signed a text without a change field, so nothing may be left in the spent output: value left
/// behind, as lovelace or as a token, would be paid to whoever builds the transaction.
test a_spend_that_leaves_value_behind_is_refused_when_the_text_names_no_change() {
  let all = list.filter(published(), fn(v) { v.change == None })
  and {
    list.length(all) >= 2,
    list.all(
      all,
      fn(v) {
        let s = fixture.signed(v)
        let richer = fn(value) {
          Scenario {
            ..s,
            inputs: list.map(
              s.inputs,
              fn(i) {
                Input { ..i, output: fixture.with_value(i.output, value) }
              },
            ),
          }
        }
        and {
          accepts(s),
          !accepts(richer(assets.from_lovelace(v.payment_lovelace + 1_000_000))),
          !accepts(
            richer(
              assets.from_lovelace(v.payment_lovelace) |> assets.merge(tokens()),
            ),
          ),
        }
      },
    ),
  }
}

/// A payment to the wallet's own address of exactly the change: one output could answer for both.
test one_output_cannot_be_the_payment_and_the_change() {
  let own = list.filter(
    published(),
    fn(v) { v.payment_address == fixture.wallet() },
  )
  and {
    list.length(own) == 1,
    list.all(
      own,
      fn(v) {
        let s = fixture.signed(v)
        expect Some(payment) = list.head(s.outputs)
        accepts(s) && !accepts(
          Scenario {
            ..s,
            outputs: [
              payment,
              fixture.lovelace_output(fixture.fee_payer(), 1_700_000),
            ],
            redeemer: Signed {
              signature: v.signature,
              payment_index: 0,
              change_index: Some(0),
            },
          },
        )
      },
    ),
  }
}

test a_change_output_is_refused_when_nothing_returns() {
  let all = list.filter(published(), fn(v) { v.change == None })
  and {
    list.length(all) >= 2,
    list.all(
      all,
      fn(v) {
        let s = fixture.signed(v)
        accepts(s) && !accepts(
          Scenario {
            ..s,
            outputs: list.concat(
              s.outputs,
              [fixture.lovelace_output(fixture.wallet(), 1_000_000)],
            ),
            redeemer: Signed {
              signature: v.signature,
              payment_index: 0,
              change_index: Some(list.length(s.outputs)),
            },
          },
        )
      },
    ),
  }
}

test a_missing_change_output_is_refused_when_change_returns() {
  every_vector_with_change_refuses(
    fn(v, s) {
      Scenario {
        ..s,
        redeemer: Signed {
          signature: v.signature,
          payment_index: 0,
          change_index: None,
        },
      }
    },
  )
}

test the_payment_and_the_change_cannot_be_one_output() {
  every_vector_with_change_refuses(
    fn(v, s) {
      Scenario {
        ..s,
        redeemer: Signed {
          signature: v.signature,
          payment_index: 0,
          change_index: Some(0),
        },
      }
    },
  )
}

test an_output_position_outside_the_transaction_is_refused() {
  and {
    every_vector_refuses(
      fn(v, s) {
        Scenario {
          ..s,
          redeemer: Signed {
            signature: v.signature,
            payment_index: 9,
            change_index: None,
          },
        }
      },
    ),
    every_vector_refuses(
      fn(v, s) {
        Scenario {
          ..s,
          redeemer: Signed {
            signature: v.signature,
            payment_index: -1,
            change_index: None,
          },
        }
      },
    ),
  }
}

// ====================================================== the signed spend: the checkpoint and its lifecycle

test every_refused_checkpoint_refuses_the_signed_spend() {
  let refused = fixture.refused_references()
  expect [v, ..] = published()
  let base = fixture.signed(v)
  and {
    accepts(base),
    list.length(refused) >= 20,
    list.all(
      refused,
      fn(case) {
        // beside each is a fresh attestation of that checkpoint's own state, so that the checkpoint rule it breaks is what refuses
        !accepts(
          Scenario {
            ..base,
            references: list.concat(
              case.2nd,
              [fixture.attestation_beside(base.parameters, case.2nd)],
            ),
          },
        )
      },
    ),
  }
}

test a_checkpoint_born_exactly_one_window_before_the_first_valid_instant_is_accepted() {
  expect [v, ..] = published()
  let base = fixture.signed(v)
  and {
    accepts(Scenario { ..base, lower_bound: Some(fixture.now()) }),
    !accepts(Scenario { ..base, lower_bound: Some(fixture.now() - 1) }),
    accepts(Scenario { ..base, lower_bound: Some(fixture.now() + 1) }),
  }
}

test an_unbounded_lower_validity_bound_refuses_the_signed_spend() {
  every_vector_refuses(fn(_v, s) { Scenario { ..s, lower_bound: None } })
}

test the_other_registries_checkpoint_does_not_authorise_the_payment() {
  // A checkpoint of the same identifier under another state policy has another representative asset.
  expect [v, ..] = published()
  let base = fixture.signed(v)
  let p = fixture.parameters_for(v)
  and {
    accepts(base),
    !accepts(
      Scenario {
        ..base,
        parameters: Parameters { ..p, state_policy: p.checkpoint_credential },
      },
    ),
  }
}

// ====================================================== the signed spend: the freshness attestation

fn first_vector() -> TextVector {
  expect [v, ..] = published()
  v
}

fn base() -> Scenario {
  fixture.signed(first_vector())
}

fn has_token(input: Input, policy: ByteArray, name: ByteArray) -> Bool {
  assets.quantity_of(input.output.value, policy, name) > 0
}

test a_fresh_attestation_is_read_as_a_reference_input_and_never_spent_or_burnt() {
  let s = base()
  let p = s.parameters
  let name = attestation_name(fixture.good_facts(p))
  let transaction = fixture.transaction(s)
  and {
    accepts(s),
    list.any(
      transaction.reference_inputs,
      fn(input) { has_token(input, p.attestation_policy, name) },
    ),
    !list.any(
      transaction.inputs,
      fn(input) { has_token(input, p.attestation_policy, name) },
    ),
    transaction.mint == assets.zero,
  }
}

test one_attestation_serves_every_published_spend() {
  let base_references = base().references
  let all = published()
  and {
    list.length(all) >= 6,
    list.all(
      all,
      fn(v) {
        accepts(Scenario { ..fixture.signed(v), references: base_references })
      },
    ),
  }
}

test an_attestation_spent_as_an_input_is_not_read() {
  let s = base()
  let p = s.parameters
  let at = fixture.attestation_reference(p, fixture.good_facts(p))
  and {
    accepts(s),
    !accepts(
      Scenario {
        ..fixture.without_attestation(s),
        inputs: list.concat(s.inputs, [at]),
      },
    ),
  }
}

test a_signed_spend_without_an_attestation_is_refused() {
  every_vector_refuses(fn(_v, s) { fixture.without_attestation(s) })
}

test a_token_of_another_policy_is_no_attestation() {
  every_vector_refuses(
    fn(_v, s) {
      let p = s.parameters
      let elsewhere = Parameters { ..p, attestation_policy: p.state_policy }
      fixture.with_attestation_output(
        s,
        fixture.attestation_output(elsewhere, fixture.good_facts(p)),
      )
    },
  )
}

fn replacement(position: Int) -> Data {
  if position == 0 {
    builtin.b_data("cardano-keri/freshness-attestation/v2")
  } else if position == 1 || position == 2 || position == 4 {
    builtin.b_data(#"00")
  } else if position == 6 || position == 7 {
    builtin.constr_data(
      0,
      [builtin.list_data([builtin.b_data(#"01")]), fixture.threshold(1)],
    )
  } else {
    builtin.i_data(7777)
  }
}

test every_field_of_the_datum_is_bound_to_the_name_of_the_token() {
  let s = base()
  let p = s.parameters
  let facts = fixture.good_facts(p)
  let name = attestation_name(facts)
  // the control: a field replaced by its own value is the same datum, and is accepted
  let same = fixture.facts_with_field(
    facts,
    3,
    builtin.i_data(facts.attestation.s),
  )
  and {
    fixture.facts_fields == 10,
    accepts(
      fixture.with_attestation_output(
        s,
        fixture.token_output(p, name, InlineDatum(same)),
      ),
    ),
    list.all(
      list.range(0, fixture.facts_fields - 1),
      fn(position) {
        let datum = fixture.facts_with_field(
          facts,
          position,
          replacement(position),
        )
        !accepts(
          fixture.with_attestation_output(
            s,
            fixture.token_output(p, name, InlineDatum(datum)),
          ),
        )
      },
    ),
  }
}

test a_datum_with_another_domain_tag_is_refused_though_both_its_own_token_and_the_released_one_are_held() {
  let s = base()
  let p = s.parameters
  let datum = fixture.facts_with_field(
    fixture.good_facts(p),
    0,
    builtin.b_data("cardano-keri/freshness-attestation/v2"),
  )
  let own_name = builtin.blake2b_256(builtin.serialise_data(datum))
  let released = attestation_name(fixture.good_facts(p))
  let right_tag = fixture.facts_with_field(
    fixture.good_facts(p),
    0,
    builtin.b_data(attestation_domain),
  )
  let holding_both = Output {
    ..fixture.token_output(p, own_name, InlineDatum(datum)),
    value: fixture.token_output(p, own_name, InlineDatum(datum)).value
      |> assets.add(p.attestation_policy, released, 1),
  }
  and {
    // the control: the same minting with the right tag is accepted
    accepts(
      fixture.with_attestation_output(
        s,
        fixture.token_output(p, released, InlineDatum(right_tag)),
      ),
    ),
    attestation_domain == "cardano-keri/freshness-attestation/v1",
    // both names held by the one output: the released name is there, so only the tag of the datum refuses
    !accepts(fixture.with_attestation_output(s, holding_both)),
  }
}

test the_token_and_the_datum_must_be_in_the_same_output() {
  let s = base()
  let p = s.parameters
  let facts = fixture.good_facts(p)
  let name = attestation_name(facts)
  // one output holds another token of the policy and the right datum, another holds the right token with no datum
  let datum_holder = fixture.token_output(
    p,
    #"01",
    InlineDatum(builtin.i_data(0)),
  )
  let datum_holder = Output {
    ..datum_holder,
    datum: InlineDatum(
      fixture.facts_with_field(facts, 3, builtin.i_data(facts.attestation.s)),
    ),
  }
  let token_holder = fixture.token_output(p, name, NoDatum)
  let checkpoint = fixture.reference(0, fixture.good_checkpoint())
  and {
    accepts(s),
    !accepts(
      Scenario {
        ..s,
        references: [
          checkpoint,
          fixture.reference(1, datum_holder),
          fixture.reference(2, token_holder),
        ],
      },
    ),
  }
}

test an_attestation_whose_datum_is_not_inline_is_refused() {
  let s = base()
  let p = s.parameters
  let name = attestation_name(fixture.good_facts(p))
  and {
    accepts(s),
    !accepts(
      fixture.with_attestation_output(s, fixture.token_output(p, name, NoDatum)),
    ),
    !accepts(
      fixture.with_attestation_output(
        s,
        fixture.token_output(p, name, DatumHash(name)),
      ),
    ),
  }
}

fn other_state(
  position: Int,
  facts: PresentedAttestation,
) -> PresentedAttestation {
  let a = facts.attestation
  when position is {
    0 -> PresentedAttestation { ..facts, registry: #"00" }
    1 -> PresentedAttestation { ..facts, aid: fixture.other_identifier() }
    2 ->
      PresentedAttestation {
        ..facts,
        attestation: Attestation { ..a, ee: a.ee + 1 },
      }
    3 ->
      PresentedAttestation {
        ..facts,
        attestation: Attestation { ..a, k: Keys { ..a.k, digests: [#"01"] } },
      }
    4 ->
      PresentedAttestation {
        ..facts,
        attestation: Attestation {
          ..a,
          k: Keys { ..a.k, threshold: fixture.threshold(2) },
        },
      }
    5 ->
      PresentedAttestation {
        ..facts,
        attestation: Attestation { ..a, n: Keys { ..a.n, digests: [#"01"] } },
      }
    _ ->
      PresentedAttestation {
        ..facts,
        attestation: Attestation {
          ..a,
          n: Keys { ..a.n, threshold: fixture.threshold(2) },
        },
      }
  }
}

test an_attestation_minted_for_another_state_is_refused_for_each_part_of_the_state() {
  let s = base()
  let p = s.parameters
  let facts = fixture.good_facts(p)
  and {
    // the control: the same facts, minted the same way, are accepted
    accepts(
      fixture.with_attestation_output(s, fixture.attestation_output(p, facts)),
    ),
    list.all(
      list.range(0, 6),
      fn(position) {
        let other = other_state(position, facts)
        other != facts && !accepts(
          fixture.with_attestation_output(
            s,
            fixture.attestation_output(p, other),
          ),
        )
      },
    ),
  }
}

test an_attestation_made_before_the_checkpoint_advanced_is_refused() {
  let s = base()
  let p = s.parameters
  let advanced = fixture.live_datum_at(
    p.identifier,
    2,
    fixture.born_at,
    False,
    False,
    fixture.signer_keys(),
  )
  let moved = Scenario {
    ..s,
    references: [
      fixture.reference(0, fixture.checkpoint_with(advanced, 1)),
      fixture.attestation_reference(p, fixture.good_facts(p)),
    ],
  }
  let current = Scenario {
    ..s,
    references: [
      fixture.reference(0, fixture.checkpoint_with(advanced, 1)),
      fixture.attestation_reference(
        p,
        fixture.facts_of(p, advanced, fixture.attested_at()),
      ),
    ],
  }
  and {
    accepts(current),
    !accepts(moved),
  }
}

test the_attestation_is_judged_against_the_authenticated_checkpoint_and_not_a_lookalike() {
  let s = base()
  let p = s.parameters
  let advanced = fixture.live_datum_at(
    p.identifier,
    2,
    fixture.born_at,
    False,
    False,
    fixture.signer_keys(),
  )
  // the authenticated checkpoint is the advanced one; a lookalike with the datum the attestation names sits beside it,
  // at no checkpoint address and holding no representative asset
  let lookalike = Output {
    ..fixture.checkpoint_with(fixture.good_datum(), 0),
    address: fixture.wallet(),
  }
  let beside = fn(facts) {
    Scenario {
      ..s,
      references: [
        fixture.reference(0, fixture.checkpoint_with(advanced, 1)),
        fixture.reference(2, lookalike),
        fixture.attestation_reference(p, facts),
      ],
    }
  }
  and {
    // the control: an attestation of the advanced state is accepted with the same lookalike beside it
    accepts(beside(fixture.facts_of(p, advanced, fixture.attested_at()))),
    !accepts(beside(fixture.good_facts(p))),
  }
}

test an_attestation_is_accepted_until_its_window_ends_and_refused_after() {
  let all = published()
  and {
    list.length(all) >= 6,
    list.all(
      all,
      fn(v) {
        let s = fixture.signed(v)
        let deadline = fixture.deadline(s.parameters)
        and {
          accepts(Scenario { ..s, upper_bound: Some(deadline - 1) }),
          accepts(Scenario { ..s, upper_bound: Some(deadline) }),
          !accepts(Scenario { ..s, upper_bound: Some(deadline + 1) }),
          !accepts(Scenario { ..s, upper_bound: Some(deadline + 600_000) }),
        }
      },
    ),
  }
}

fn accepts_in(s: Scenario, range: ValidityRange) -> Bool {
  wallet.wallet.spend(
    s.parameters,
    None,
    s.redeemer,
    s.own,
    Transaction { ..fixture.transaction(s), validity_range: range },
  )
}

fn up_to(upper: Int, inclusive: Bool) -> ValidityRange {
  Interval {
    lower_bound: IntervalBound {
      bound_type: Finite(fixture.now()),
      is_inclusive: True,
    },
    upper_bound: IntervalBound {
      bound_type: Finite(upper),
      is_inclusive: inclusive,
    },
  }
}

test an_exclusive_upper_bound_counts_one_instant_earlier() {
  let s = base()
  let deadline = fixture.deadline(s.parameters)
  and {
    accepts_in(s, up_to(deadline, True)),
    !accepts_in(s, up_to(deadline + 1, True)),
    accepts_in(s, up_to(deadline + 1, False)),
    !accepts_in(s, up_to(deadline + 2, False)),
  }
}

test a_transaction_without_a_finite_upper_bound_is_refused() {
  every_vector_refuses(fn(_v, s) { Scenario { ..s, upper_bound: None } })
}

test the_window_is_counted_in_minutes_of_the_parameters() {
  let s = base()
  let p = s.parameters
  list.all(
    [1, 2, 15, 60],
    fn(minutes) {
      let narrow = Scenario {
        ..s,
        parameters: Parameters { ..p, attestation_window: minutes },
      }
      let edge = fixture.attested_at() + minutes * 60_000
      and {
        accepts(Scenario { ..narrow, upper_bound: Some(edge) }),
        !accepts(Scenario { ..narrow, upper_bound: Some(edge + 1) }),
      }
    },
  )
}

test an_attestation_of_no_witnesses_is_accepted_the_wallet_asks_for_no_minimum() {
  let s = base()
  let p = s.parameters
  let facts = fixture.good_facts(p)
  let none = PresentedAttestation {
    ..facts,
    attestation: Attestation { ..facts.attestation, count: 0 },
  }
  accepts(
    fixture.with_attestation_output(s, fixture.attestation_output(p, none)),
  )
}

test a_merge_needs_no_attestation_and_no_upper_bound() {
  let m = fixture.merge(3, 5_000_000)
  and {
    m.references == [],
    m.upper_bound == None,
    accepted_by_every_input(m),
  }
}

test a_merge_does_not_read_a_stale_attestation() {
  let m = fixture.merge(2, 5_000_000)
  let p = m.parameters
  let stale = Scenario {
    ..m,
    references: [fixture.attestation_reference(p, fixture.good_facts(p))],
    upper_bound: Some(fixture.deadline(p) + 1),
  }
  accepted_by_every_input(stale)
}

// ====================================================== the merge

test a_merge_of_two_three_and_ten_outputs_is_accepted_for_every_input() {
  and {
    accepted_by_every_input(fixture.merge(2, 5_000_000)),
    accepted_by_every_input(fixture.merge(3, 2_000_000)),
    accepted_by_every_input(fixture.merge(10, 1_500_000)),
  }
}

test a_merge_with_the_fee_payers_input_and_change_is_accepted() {
  let s = fixture.merge(2, 5_000_000)
  accepts(
    Scenario {
      ..s,
      inputs: list.concat(
        s.inputs,
        [
          fixture.input_of(
            OutputReference {
              transaction_id: #"e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0",
              output_index: 0,
            },
            fixture.lovelace_output(fixture.fee_payer(), 9_000_000),
          ),
        ],
      ),
      outputs: list.concat(
        s.outputs,
        [fixture.lovelace_output(fixture.fee_payer(), 8_000_000)],
      ),
    },
  )
}

fn merge_refuses(mutate: fn(Scenario) -> Scenario) -> Bool {
  let s = fixture.merge(3, 4_000_000)
  accepted_by_every_input(s) && !accepted_by_every_input(mutate(s))
}

test a_merge_of_one_output_is_refused() {
  and {
    accepted_by_every_input(fixture.merge(2, 5_000_000)),
    !accepts(fixture.merge(1, 5_000_000)),
  }
}

test a_merge_that_takes_an_output_holding_a_token_is_refused() {
  merge_refuses(
    fn(s) {
      Scenario {
        ..s,
        inputs: list.indexed_map(
          s.inputs,
          fn(index, i) {
            if index == 1 {
              Input {
                ..i,
                output: fixture.with_value(
                  i.output,
                  assets.from_lovelace(4_000_000) |> assets.merge(tokens()),
                ),
              }
            } else {
              i
            }
          },
        ),
      }
    },
  )
}

test a_merge_whose_output_holds_a_token_a_datum_or_a_reference_script_is_refused() {
  and {
    merge_refuses(
      fn(s) {
        replace_output(
          s,
          0,
          fn(o) {
            fixture.with_value(
              o,
              assets.from_lovelace(12_000_000) |> assets.merge(tokens()),
            )
          },
        )
      },
    ),
    merge_refuses(
      fn(s) {
        replace_output(s, 0, fn(o) { Output { ..o, datum: InlineDatum(1) } })
      },
    ),
    merge_refuses(
      fn(s) {
        replace_output(
          s,
          0,
          fn(o) {
            Output {
              ..o,
              datum: DatumHash(
                #"0101010101010101010101010101010101010101010101010101010101010101",
              ),
            }
          },
        )
      },
    ),
    merge_refuses(
      fn(s) {
        replace_output(
          s,
          0,
          fn(o) {
            Output {
              ..o,
              reference_script: Some(
                #"02020202020202020202020202020202020202020202020202020202",
              ),
            }
          },
        )
      },
    ),
  }
}

test a_merge_whose_output_is_below_the_sum_is_refused() {
  and {
    merge_refuses(
      fn(s) {
        replace_output(
          s,
          0,
          fn(o) { fixture.with_value(o, assets.from_lovelace(11_999_999)) },
        )
      },
    ),
    accepted_by_every_input(
      replace_output(
        fixture.merge(3, 4_000_000),
        0,
        fn(o) { fixture.with_value(o, assets.from_lovelace(12_000_001)) },
      ),
    ),
  }
}

test a_merge_that_sends_two_outputs_back_is_refused() {
  merge_refuses(
    fn(s) {
      Scenario {
        ..s,
        outputs: [
          fixture.lovelace_output(fixture.wallet(), 6_000_000),
          fixture.lovelace_output(fixture.wallet(), 6_000_000),
        ],
      }
    },
  )
}

test a_merge_whose_output_is_at_another_stake_part_is_refused() {
  merge_refuses(
    fn(s) {
      replace_output(
        s,
        0,
        fn(o) {
          Output {
            ..o,
            address: fixture.wallet_with_stake(fixture.other_stake),
          }
        },
      )
    },
  )
}

test a_merge_without_the_output_back_is_refused() {
  merge_refuses(
    fn(s) {
      Scenario {
        ..s,
        outputs: [fixture.lovelace_output(fixture.fee_payer(), 12_000_000)],
      }
    },
  )
}

test a_merge_of_outputs_at_two_stake_parts_is_refused() {
  merge_refuses(
    fn(s) {
      Scenario {
        ..s,
        inputs: list.indexed_map(
          s.inputs,
          fn(index, i) {
            if index == 2 {
              Input {
                ..i,
                output: Output {
                  ..i.output,
                  address: fixture.wallet_with_stake(fixture.other_stake),
                },
              }
            } else {
              i
            }
          },
        ),
      }
    },
  )
}

/// Every run checks every input of the wallet: the run of a plain input refuses a merge that also takes an
/// output at another stake part, without help from the run of that other input.
test a_run_refuses_a_merge_that_also_takes_an_output_at_another_stake_part() {
  let s = fixture.merge(3, 4_000_000)
  let mixed = Scenario {
    ..s,
    inputs: list.indexed_map(
      s.inputs,
      fn(index, i) {
        if index == 2 {
          Input {
            ..i,
            output: Output {
              ..i.output,
              address: fixture.wallet_with_stake(fixture.other_stake),
            },
          }
        } else {
          i
        }
      },
    ),
  }
  accepts(s) && !accepts(mixed)
}

test a_transaction_that_mixes_a_signed_input_and_merge_inputs_fails() {
  expect [v, ..] = published()
  let signed = fixture.signed(v)
  let merge = fixture.merge(2, 5_000_000)
  let merge_input = list.at(merge.inputs, 0)
  expect Some(extra) = merge_input
  // The signed run alone is accepted. With a merge input beside it, the signed input's run is refused, and
  // the merge input's own run, which is a merge of one signed and one plain output, is refused too.
  let mixed = Scenario { ..signed, inputs: list.concat(signed.inputs, [extra]) }
  let merge_run = Scenario {
    ..mixed,
    own: extra.output_reference,
    redeemer: Merge,
  }
  and {
    accepts(signed),
    !accepts(mixed),
    !accepts(merge_run),
  }
}

// ====================================================== merges never raise the number of ADA-only outputs

type MergeSpec {
  amounts: List<Int>,
  token_at: Int,
  extra_back: Bool,
  surplus: Int,
  back_token: Bool,
  back_datum: Bool,
  back_staked: Bool,
}

/// Every shape of merge up to four inputs: which input holds a token, whether a second output goes back, how the
/// output back compares with the sum, and whether it holds a token, a datum or another stake part.
fn merge_specs(count: Int) -> List<MergeSpec> {
  let amounts = list.map(
    list.range(1, count),
    fn(i) { i * 1_000_000 + 500_000 },
  )
  let flags = [False, True]
  list.flat_map(
    list.range(-1, count - 1),
    fn(token_at) {
      list.flat_map(
        flags,
        fn(extra_back) {
          list.flat_map(
            [-1, 0, 1],
            fn(surplus) {
              list.flat_map(
                flags,
                fn(back_token) {
                  list.flat_map(
                    flags,
                    fn(back_datum) {
                      list.map(
                        flags,
                        fn(back_staked) {
                          MergeSpec {
                            amounts,
                            token_at,
                            extra_back,
                            surplus,
                            back_token,
                            back_datum,
                            back_staked,
                          }
                        },
                      )
                    },
                  )
                },
              )
            },
          )
        },
      )
    },
  )
}

fn merge_of(spec: MergeSpec) -> Scenario {
  let inputs = list.indexed_map(
    spec.amounts,
    fn(index, amount) {
      let value = if index == spec.token_at {
        assets.from_lovelace(amount) |> assets.merge(tokens())
      } else {
        assets.from_lovelace(amount)
      }
      fixture.wallet_input(
        index,
        fixture.with_value(
          fixture.lovelace_output(fixture.wallet(), amount),
          value,
        ),
      )
    },
  )
  expect [first, ..] = inputs
  let sum = list.foldr(spec.amounts, 0, fn(a, total) { a + total })
  let back = Output {
    address: if spec.back_staked {
      fixture.wallet_with_stake(fixture.other_stake)
    } else {
      fixture.wallet()
    },
    value: if spec.back_token {
      assets.from_lovelace(sum + spec.surplus) |> assets.merge(tokens())
    } else {
      assets.from_lovelace(sum + spec.surplus)
    },
    datum: if spec.back_datum {
      InlineDatum(1)
    } else {
      NoDatum
    },
    reference_script: None,
  }
  Scenario {
    parameters: fixture.parameters(),
    own: first.output_reference,
    inputs,
    references: [],
    outputs: if spec.extra_back {
      [back, fixture.lovelace_output(fixture.wallet(), 1_000_000)]
    } else {
      [back]
    },
    lower_bound: None,
    upper_bound: None,
    redeemer: Merge,
  }
}

fn ada_only(o: Output) -> Bool {
  assets.without_lovelace(o.value) == assets.zero
}

fn at_wallet(o: Output) -> Bool {
  o.address.payment_credential == Script(fixture.wallet_hash)
}

fn lovelace_at_wallet(outputs: List<Output>) -> Int {
  list.foldr(
    list.filter(outputs, at_wallet),
    0,
    fn(o, total) { assets.lovelace_of(o.value) + total },
  )
}

/// What an accepted merge may do to the outputs at the wallet.
fn never_raises(spec: MergeSpec) -> Bool {
  let s = merge_of(spec)
  if accepted_by_every_input(s) {
    let before = list.length(
      list.filter(list.map(s.inputs, fn(i) { i.output }), ada_only),
    )
    let after = list.length(
      list.filter(list.filter(s.outputs, at_wallet), ada_only),
    )
    and {
      after < before,
      lovelace_at_wallet(s.outputs) >= lovelace_at_wallet(
        list.map(s.inputs, fn(i) { i.output }),
      ),
    }
  } else {
    True
  }
}

test an_accepted_merge_of_one_or_two_inputs_never_raises_the_number_of_ada_only_outputs() {
  list.all(list.concat(merge_specs(1), merge_specs(2)), never_raises)
}

test an_accepted_merge_of_three_inputs_never_raises_the_number_of_ada_only_outputs() {
  list.all(merge_specs(3), never_raises)
}

test an_accepted_merge_of_four_inputs_never_raises_the_number_of_ada_only_outputs() {
  list.all(merge_specs(4), never_raises)
}

test the_enumerated_merges_reach_both_accepted_and_refused_cases() {
  let all = merge_specs(3)
  let accepted = list.filter(
    all,
    fn(spec) { accepted_by_every_input(merge_of(spec)) },
  )
  and {
    list.length(all) == 4 * 2 * 3 * 2 * 2 * 2,
    // Only the shapes with no token anywhere, one output back, no datum, the plain address and a surplus of
    // zero or one lovelace pass: two of the 192.
    list.length(accepted) == 2,
  }
}

// ====================================================== cost of the branches

// The same transactions built and not run: what a cost test costs before the script runs.
test cost_baseline_signed() {
  expect [v, ..] = published()
  expect Some(_) = list.head(fixture.transaction(fixture.signed(v)).inputs)
  True
}

test cost_baseline_merge_two() {
  expect Some(_) = list.head(
    fixture.transaction(fixture.merge(2, 5_000_000)).inputs,
  )
  True
}

test cost_baseline_merge_ten() {
  expect Some(_) = list.head(
    fixture.transaction(fixture.merge(10, 5_000_000)).inputs,
  )
  True
}

/// The costliest supported shape: a base address with a stake part for the destination, whose text is the
/// longest, and a change that carries tokens back.
fn costliest() -> Scenario {
  expect Some(v) = list.find(
    published(),
    fn(v) { v.id == "base-script-script-payment" },
  )
  with_tokens_in_the_spent_output(v)
}

test cost_baseline_signed_base_address_with_tokens() {
  expect Some(_) = list.head(fixture.transaction(costliest()).inputs)
  True
}

test cost_signed_branch_base_address_with_tokens() {
  accepts(costliest())
}

test cost_signed_branch() {
  expect [v, ..] = published()
  accepts(fixture.signed(v))
}

test cost_merge_two_inputs() {
  accepts(fixture.merge(2, 5_000_000))
}

test cost_merge_ten_inputs() {
  accepts(fixture.merge(10, 5_000_000))
}
