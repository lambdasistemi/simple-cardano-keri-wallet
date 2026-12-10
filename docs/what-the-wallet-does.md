# What the wallet does

## Who this is for

The people these stories are about hold a KERI identity in Veridian, have
registered it on Cardano with `ckeri`, and want a wallet whose spending
authority is that identity rather than a Cardano key.

## See my funds

You run `sckw balance`. You see the wallet address, every output sitting at
it (ADA and tokens), and whether the identity's checkpoint currently allows
a payment: live, frozen, poisoned, too young, awaiting termination, or
absent.

## Pay someone

You run `sckw pay --to <address> --amount <lovelace>`. If the wallet address
holds more than one ADA-only output, the program first merges them into one.
It then prints a QR code in the terminal. Veridian shows the payment field by
field, you approve it, and the payment goes out. The fee and the collateral
are paid from your Singular vault.

## Nobody else can pay

Without a signature by the identity's current key, nothing leaves the wallet
address except back to it.

## A compromised or disputed identity stops payments

While the checkpoint is frozen or poisoned, no payment goes through until a
rotation lands. After a conviction the checkpoint is gone and the funds stay
locked.

## What is not in version 1

Identities with several current keys or a threshold above one, a deadline in
the signed text, recovery of funds after a conviction, a phone scanning the
QR code (Veridian's web build is used), and tokens in the payment.
