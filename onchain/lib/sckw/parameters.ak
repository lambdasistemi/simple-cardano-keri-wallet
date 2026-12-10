//// The wallet's parameters: everything the script is built around, applied
//// once when the wallet address is derived.

use cardano/assets.{PolicyId}
use cardano/transaction.{OutputReference}
use cardano_keri/consumer.{Context, Environment}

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
}

/// What the wallet fixes about the registry: the consumer rule's trusted context.
pub fn context(_parameters: Parameters) -> Context {
  fail @"not built yet"
}

/// What the wallet observes of the registry: the same by construction, because the script cannot look anywhere else.
pub fn environment(_parameters: Parameters) -> Environment {
  fail @"not built yet"
}
