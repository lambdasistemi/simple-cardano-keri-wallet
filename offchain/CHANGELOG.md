# Changelog

## [0.3.0](https://github.com/lambdasistemi/simple-cardano-keri-wallet/compare/v0.2.0...v0.3.0) (2026-12-15)


### Features

* a signed spend requires a fresh attestation of the checkpoint ([9da4ef0](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/9da4ef04b969b94d29113110a2b4c89f121400a1))
* a spend requires a fresh attestation of the checkpoint ([3c7aa58](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/3c7aa5805cb57920b6d255b4985c3160829ba324))
* sckw pays with a fresh attestation, and a devnet journey shows each verdict ([8be2c2e](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/8be2c2e596d0b596b28998b90993d3d888dd11f4))

## [0.2.0](https://github.com/lambdasistemi/simple-cardano-keri-wallet/compare/v0.1.0...v0.2.0) (2026-12-11)


### Features

* a tool that evaluates a confirmed payment and its three refusals through a provider ([8023901](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/802390157b41d458ae086f640f28f9b7a2a0b3e9))
* frame a CESR stream by version string and counters ([caefdf7](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/caefdf797392f924d354140cadf63845fa95cfaf))
* layouts of the wallet address, the signed text and the redeemer, with generated vectors ([bc747f5](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/bc747f530566a91f27317fae8e99e1be88439b21))
* merge, signed payment and the CIP-45 approval ([1308349](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/1308349849c305cc9fc0bcaef864726475b5e821))
* publish the cost of the script and the three layouts ([568ce34](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/568ce345683842cea8069a74524842c72f5a674e))
* sckw balance prints the chain tip it read, and the guide's rule for approving again names the two conditions ([8f2d9dc](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/8f2d9dcb760d06fc079dfb2a74d83b145fdfcdaf))
* sckw kel writes an identifier's key event log from its OOBI address ([56e4f3a](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/56e4f3a84d155e2147a022f58f8a7534f0709d4f))
* sckw kel, an identity's key event log from its OOBI address ([01ed88c](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/01ed88c0af6090efcfb3e6425c62c939347b5be3))
* select one identifier's own key events from a framed stream ([9b6ad08](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/9b6ad080170e2b941d9ce6c4accd29e2f0ac5488))
* settings, the vault, the balance and the state of the checkpoint ([40a993f](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/40a993f57c49cd5b3cbadb5007079502e31f3b7b))
* the wallet script, its address text and its checkpoint reader ([0122a36](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/0122a36b6c0caaf1b645416dd9debaa60975e529))


### Bug Fixes

* a transaction's id is printed before it is handed over, and nothing is submitted until the reply names that id ([9cb3924](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/9cb39240be0f67799af3548ca7df0dee46c092d3))
* each refusal says exactly what already happened, per transaction ([92256ee](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/92256ee44ecab3b3345b982f08f23710a469e93a))
* every transaction is valid for twenty minutes, and its bound is printed beside its id ([32a3d80](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/32a3d807103880b2ce4ba82c9e048e3b837ca4fc))
* outputs that cannot be spent are never selected, the plan is checked again after a merge, and refusals say what already happened ([4d68c61](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/4d68c61d2312320865af0e35961a190734ba1011))
* refusals stay on one line, and a staging file this run did not make is left alone ([777141e](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/777141e56dd195092337c628ea9613892dff8372))
* sckw sends the Koios token from koios-token-file ([a669730](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/a669730884c35dec69614bc28f93fdd3dda16862))
* sckw sends the Koios token on every request and never prints it ([3aa4dda](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/3aa4dda56d6724d0c5a7704fe18d5e9e5e95791e)), closes [#12](https://github.com/lambdasistemi/simple-cardano-keri-wallet/issues/12)
* the passphrase descriptor is read to its first line, and no refusal prints its value ([a6d514b](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/a6d514bfcf98d6c4b6d71b5622b4ce65fbded429))
* the text of a destination is the same set on both sides, and the cost covers the costliest shape ([c8f4327](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/c8f4327d327553c31eac06ccfb922b2884777d79))
* the token has the shape singular accepts, and is taken out of the text sckw writes ([20d122a](https://github.com/lambdasistemi/simple-cardano-keri-wallet/commit/20d122afff3e7fccb9f8e134f14414fd07f34223)), closes [#12](https://github.com/lambdasistemi/simple-cardano-keri-wallet/issues/12)
