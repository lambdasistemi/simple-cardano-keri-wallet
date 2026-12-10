# simple-cardano-keri-wallet

The simple Cardano KERI wallet (`sckw`): funds held at a Cardano script
address that only a KERI identity can unlock. A payment is approved with a
signature from the Veridian wallet, and the script checks that signature
against the current key of the identity's checkpoint, registered on Cardano
with `ckeri` (https://github.com/lambdasistemi/cardano-keri).

Work in progress; the design is recorded in
https://github.com/lambdasistemi/cardano-keri/issues/708.
