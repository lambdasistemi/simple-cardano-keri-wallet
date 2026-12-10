//// The consumer rule's context and environment, built from the wallet's parameters.

use cardano/address.{Script}
use cardano_keri/consumer.{authenticated_context}
use cardano_keri/consumer_identity_bytes as identity
use sckw/fixture
use sckw/parameters.{Parameters, context, environment}

test the_context_is_what_the_parameters_say() {
  let p = fixture.parameters()
  let c = context(p)
  and {
    c.network == p.network,
    c.release.state_policy == p.state_policy,
    c.seed == p.seed,
    c.aid == identity.aid_of_cesr(p.identifier),
    c.checkpoint_credential == Script(p.checkpoint_credential),
  }
}

test the_environment_is_the_observation_the_context_trusts() {
  let p = fixture.parameters()
  let e = environment(p)
  and {
    authenticated_context(context(p), e),
    e.network == p.network,
    e.checkpoint_credential == Some(Script(p.checkpoint_credential)),
  }
}

test another_registry_is_another_context() {
  let p = fixture.parameters()
  let other = Parameters { ..p, state_policy: p.checkpoint_credential }
  and {
    context(p) != context(other),
    authenticated_context(context(other), environment(other)),
    !authenticated_context(context(p), environment(other)),
  }
}
