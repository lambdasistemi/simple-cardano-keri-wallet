//// The freshness attestation a signed spend reads: found among the reference inputs, judged by the release's
//// `wallet_fresh` against the checkpoint the script has already authenticated.
////
//// The attestation is read, never spent or burnt: it is a reference input, and one attestation serves every spend
//// that is young enough for it. Its facts are the inline datum of the output that holds its token; the datum carries
//// no authority of its own, because the facts, as they were read, must hash to the name of a token of the
//// attestation policy that the same output holds.

use aiken/builtin
use aiken/collection/dict
use aiken/collection/list
use aiken/interval.{Finite}
use cardano/assets.{PolicyId, quantity_of, tokens}
use cardano/transaction.{InlineDatum, Input, Output, Transaction, ValidityRange}
use cardano_keri/consumer.{registry_asset}
use cardano_keri/consumer_identity_bytes as identity
use cardano_keri/freshness.{
  Accepted, Attestation, Keys, PresentedAttestation, Verdict, attestation_domain,
  wallet_fresh,
}
use sckw/parameters.{Parameters}
use sckw/parameters as registry

/// The record of the facts the token name hashes, which is the datum of the output that holds the token: the domain
/// tag of the name, the registry, the identifier and the attestation, in the order the name is hashed.
type FactsRecord {
  domain: ByteArray,
  registry: ByteArray,
  aid: ByteArray,
  s: Int,
  d: ByteArray,
  ee: Int,
  k: Keys,
  n: Keys,
  attested_at: Int,
  count: Int,
}

/// The attestation presented among the reference inputs: the inline datum of the first output that holds a token of the
/// policy, when that datum, as it was read, hashes to the name of a token of the policy that the same output holds.
/// Nothing is parsed and then replaced before the hash. The record must carry the release's domain tag: the release's
/// check names the token from the facts with its own tag, so without this check a datum with another tag, beside a
/// token named for it and one named by the release, would be read as the facts.
pub fn presented(
  policy: PolicyId,
  reference_inputs: List<Input>,
) -> Option<PresentedAttestation> {
  when
    list.find(
      reference_inputs,
      fn(input) { !dict.is_empty(tokens(input.output.value, policy)) },
    )
  is {
    None -> None
    Some(input) ->
      when input.output.datum is {
        InlineDatum(facts) -> {
          expect record: FactsRecord = facts
          let name = builtin.blake2b_256(builtin.serialise_data(facts))
          if quantity_of(input.output.value, policy, name) > 0 && record.domain == attestation_domain {
            Some(
              PresentedAttestation {
                registry: record.registry,
                aid: record.aid,
                attestation: Attestation {
                  s: record.s,
                  d: record.d,
                  ee: record.ee,
                  k: record.k,
                  n: record.n,
                  attested_at: record.attested_at,
                  count: record.count,
                },
              },
            )
          } else {
            None
          }
        }
        _ -> None
      }
  }
}

/// The last instant the transaction is valid at, when its upper bound is finite.
pub fn upper_of(range: ValidityRange) -> Option<Int> {
  when range.upper_bound.bound_type is {
    Finite(upper) ->
      if range.upper_bound.is_inclusive {
        Some(upper)
      } else {
        Some(upper - 1)
      }
    _ -> None
  }
}

/// The wallet's verdict on one attestation: the release's `wallet_fresh`, for a window in minutes.
pub fn judge(
  policy: PolicyId,
  registry: ByteArray,
  window_minutes: Int,
  upper: Int,
  presented: Option<PresentedAttestation>,
  checkpoint: Data,
  held: List<Output>,
) -> Verdict {
  wallet_fresh(
    policy,
    registry,
    window_minutes,
    upper,
    presented,
    checkpoint,
    held,
  )
}

/// Whether the transaction carries a fresh attestation of `checkpoint`, the datum of the authenticated checkpoint. A
/// transaction without a finite upper bound cannot be judged and is refused.
pub fn attestation_accepts(
  parameters: Parameters,
  checkpoint: Data,
  transaction: Transaction,
) -> Bool {
  when upper_of(transaction.validity_range) is {
    None -> False
    Some(upper) ->
      judge(
        parameters.attestation_policy,
        registry_asset(
          identity.hash,
          identity.code,
          registry.context(parameters),
        ).name,
        parameters.attestation_window,
        upper,
        presented(parameters.attestation_policy, transaction.reference_inputs),
        checkpoint,
        list.map(transaction.reference_inputs, fn(input) { input.output }),
      ) == Accepted
  }
}
