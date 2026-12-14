//// The wallet's parameters: everything the script is built around, applied
//// once when the wallet address is derived.

use cardano/address.{Script}
use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference}
use cardano_keri/consumer.{Context, Environment, PublishedRelease}
use cardano_keri/consumer_identity_bytes

pub type Parameters {
  /// 0 for a test network, 1 for mainnet: the network nibble of every address and the prefix of the signed text.
  network: Int,
  /// The registry's state policy, which is also the policy of every representative asset.
  state_policy: PolicyId,
  /// The output the registry's creation consumed.
  seed: OutputReference,
  /// The identifier's qualified CESR text.
  identifier: ByteArray,
  /// The script hash of the checkpoint validator.
  checkpoint_credential: ByteArray,
  /// Milliseconds a checkpoint must have lived before it counts.
  window: Int,
  /// The release's application policy, which is part of the preimage of the registry's name: the name `ckeri` prints for
  /// the registry is the hash of the seed together with this policy.
  application_policy: PolicyId,
  /// The policy of the freshness attestations the wallet reads: the one `ckeri attestation` prints as `policy-id`.
  attestation_policy: PolicyId,
  /// Minutes an attestation counts after the instant it states, at least 1.
  attestation_window: Int,
}

// The registry's name is the hash of its seed and the release's application policy, so the policy is a parameter: it
// must give the name the registry has. The consumer rule reads the application credential and the state program
// only to compare the trusted context with the observed one. Both are this script's own, so they are left empty:
// they would add bytes and no check.
fn release(parameters: Parameters) -> PublishedRelease {
  PublishedRelease {
    application_policy: parameters.application_policy,
    application_credential: Script(#""),
    state_program: #"",
    state_policy: parameters.state_policy,
  }
}

/// What the wallet fixes about the registry: the consumer rule's trusted context.
pub fn context(parameters: Parameters) -> Context {
  Context {
    network: parameters.network,
    release: release(parameters),
    seed: parameters.seed,
    aid: consumer_identity_bytes.aid_of_cesr(parameters.identifier),
    checkpoint_credential: Script(parameters.checkpoint_credential),
  }
}

/// What the wallet observes of the registry: the same by construction, because the script cannot look anywhere else.
pub fn environment(parameters: Parameters) -> Environment {
  Environment {
    network: parameters.network,
    release: Some(release(parameters)),
    checkpoint_credential: Some(Script(parameters.checkpoint_credential)),
  }
}
