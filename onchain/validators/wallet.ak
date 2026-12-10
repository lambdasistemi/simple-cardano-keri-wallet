//// The spending script of the simple Cardano KERI wallet.
////
//// An output at the wallet address is spent in one of two ways. A signed spend pays someone: the owner's
//// signature over a text the script rebuilds from the transaction is checked against the current key of the
//// identity's checkpoint. A merge folds ADA-only outputs into one without any signature, so that a stranger can
//// neither take value nor leave the wallet with more outputs than before.

use aiken/collection/list
use aiken/crypto.{verify_ed25519_signature}
use aiken/interval.{Finite}
use aiken/primitive/bytearray
use cardano/address.{Address, Script}
use cardano/assets.{Value}
use cardano/transaction.{Input, NoDatum, Output, OutputReference, Transaction}
use sckw/checkpoint_key.{checkpoint_key}
use sckw/parameters.{Parameters}
use sckw/redeemer.{Merge, Redeemer, Signed}
use sckw/signed_text.{signed_text}

fn ada_only(value: Value) -> Bool {
  assets.without_lovelace(value) == assets.zero
}

fn at_script(script: ByteArray) -> fn(Output) -> Bool {
  fn(output: Output) { output.address.payment_credential == Script(script) }
}

fn plain(output: Output) -> Bool {
  output.datum == NoDatum && output.reference_script == None
}

// The payment: exactly the named lovelace and nothing else, at the address the text names.
fn payment_lovelace(payment: Output) -> Option<Int> {
  let lovelace = assets.lovelace_of(payment.value)
  if lovelace > 0 && ada_only(payment.value) && plain(payment) {
    Some(lovelace)
  } else {
    None
  }
}

// The change: the spent value minus the payment, back to the full address of the spent output.
fn change_is_exact(spent: Output, change: Output, change_lovelace: Int) -> Bool {
  and {
    change.address == spent.address,
    plain(change),
    assets.lovelace_of(change.value) == change_lovelace,
    assets.without_lovelace(change.value) == assets.without_lovelace(
      spent.value,
    ),
  }
}

// Nothing else the transaction spends may sit at the payment's address. An output the destination spends in the
// same transaction, a merge of its own outputs included, could be the very output that is counted as this
// payment, and whoever builds the transaction would keep what the payment was meant to deliver.
fn spends_from_destination(
  inputs: List<Input>,
  spent_reference: OutputReference,
  destination: Address,
) -> Bool {
  list.any(
    inputs,
    fn(input) {
      input.output_reference != spent_reference && input.output.address.payment_credential == destination.payment_credential
    },
  )
}

fn signed_spend(
  parameters: Parameters,
  spent: Output,
  spent_reference: OutputReference,
  signature: ByteArray,
  payment_index: Int,
  change_index: Option<Int>,
  transaction: Transaction,
) -> Bool {
  when transaction.validity_range.lower_bound.bound_type is {
    Finite(now) ->
      signed_with_time(
        parameters,
        spent,
        spent_reference,
        signature,
        payment_index,
        change_index,
        transaction,
        now,
      )
    _ -> False
  }
}

fn signed_with_time(
  parameters: Parameters,
  spent: Output,
  spent_reference: OutputReference,
  signature: ByteArray,
  payment_index: Int,
  change_index: Option<Int>,
  transaction: Transaction,
  now: Int,
) -> Bool {
  when list.at(transaction.outputs, payment_index) is {
    None -> False
    Some(payment) ->
      when payment_lovelace(payment) is {
        None -> False
        Some(paid) -> {
          let rest = assets.lovelace_of(spent.value) - paid
          let change_lovelace = when change_index is {
            None -> Some(None)
            Some(index) ->
              if index == payment_index {
                None
              } else {
                when list.at(transaction.outputs, index) is {
                  Some(change) ->
                    if change_is_exact(spent, change, rest) {
                      Some(Some(rest))
                    } else {
                      None
                    }
                  None -> None
                }
              }
          }
          when change_lovelace is {
            None -> False
            Some(named) -> {
              let nothing_returns = rest == 0 && ada_only(spent.value)
              let consistent = when named is {
                None -> nothing_returns
                Some(_) -> rest > 0
              }
              and {
                consistent,
                !spends_from_destination(
                  transaction.inputs,
                  spent_reference,
                  payment.address,
                ),
                bytearray.length(signature) == 64,
                when
                  signed_text(
                    parameters.network,
                    spent_reference,
                    payment.address,
                    paid,
                    named,
                  )
                is {
                  None -> False
                  Some(text) ->
                    when
                      checkpoint_key(
                        parameters,
                        transaction.reference_inputs,
                        now,
                      )
                    is {
                      None -> False
                      Some(key) ->
                        verify_ed25519_signature(key, text, signature)
                    }
                },
              }
            }
          }
        }
      }
  }
}

fn merge(spent: Output, script: ByteArray, transaction: Transaction) -> Bool {
  let inputs = list.filter(
    list.map(transaction.inputs, fn(input) { input.output }),
    at_script(script),
  )
  when list.filter(transaction.outputs, at_script(script)) is {
    [back] -> and {
        list.length(inputs) >= 2,
        list.all(
          inputs,
          fn(input) { input.address == spent.address && ada_only(input.value) },
        ),
        back.address == spent.address,
        ada_only(back.value),
        plain(back),
        assets.lovelace_of(back.value) >= list.foldr(
          inputs,
          0,
          fn(input, total) { assets.lovelace_of(input.value) + total },
        ),
      }
    _ -> False
  }
}

validator wallet(parameters: Parameters) {
  spend(
    _datum: Option<Data>,
    redeemer: Redeemer,
    own_reference: OutputReference,
    transaction: Transaction,
  ) {
    when
      list.find(
        transaction.inputs,
        fn(input) { input.output_reference == own_reference },
      )
    is {
      None -> False
      Some(Input { output: spent, .. }) ->
        when spent.address.payment_credential is {
          Script(script) ->
            when redeemer is {
              Signed { signature, payment_index, change_index } ->
                // Exactly one output of this script is spent: a second one could share the payment.
                list.length(
                  list.filter(
                    list.map(transaction.inputs, fn(input) { input.output }),
                    at_script(script),
                  ),
                ) == 1 && signed_spend(
                  parameters,
                  spent,
                  own_reference,
                  signature,
                  payment_index,
                  change_index,
                  transaction,
                )
              Merge -> merge(spent, script, transaction)
            }
          _ -> False
        }
    }
  }

  else(_) {
    fail
  }
}
