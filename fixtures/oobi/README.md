# Recorded OOBI answers and the key event logs ckeri accepted

Files copied unchanged from the Veridian preprod run of 2026-12-10, in which an identifier created through Veridian's KERIA and a
two-member group identifier were registered on preprod with `ckeri`. `SHA256SUMS` holds the hash of every file here; the tests
check each file against it.

## What the producers answered

An OOBI answer is a CESR stream: the identifier's events mixed with the agent's own identifiers and `rpy` records.

| File                      | Where it came from                                                                                   | sha256                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `agent-oobi.cesr`         | KERIA agent OOBI of `EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y`, before any rotation (6 messages) | `11f0fbf57dbc5d76edbfd05cca86c1f291b2ca0024d6d0f7ec94d9d9d67ebc24` |
| `wit-5642.cesr`           | the same identifier's OOBI at a witness (1 event, 12 `rpy`)                                          | `0066872e92394d3b039a8c6441820408675e8e6bd2188d28657b571d60741bc8` |
| `agent-oobi-sn1.cesr`     | KERIA agent OOBI after one rotation (7 messages)                                                     | `0d727d0e9e503e9fbde177c0c8a437241cbb16e370aa97cda9b3bd1e84415c46` |
| `group-wit-oobi.cesr`     | witness OOBI of the 2-of-2 group `EBE1qufNz9jSMWfxwOBcA8i9VIbEsaZp6kSybwEEpedU` (1 event, 2 `rpy`)   | `ad5856071365f20e673f9b5515271006b966d297973fb56a61e9eede25aa6750` |
| `group-wit-oobi-sn1.cesr` | the same witness OOBI after one rotation (2 events, 2 `rpy`)                                         | `9022e109a20c30a2d8df6eecface097ce85a17f56bc7c7627dd10790cb7041de` |

## What ckeri accepted

Each file below is the one `ckeri registry register --kli-export` or `ckeri registry advance --rotation-export` took on preprod,
cut from the answer named beside it by a one-off script.

| Accepted file                                                | Cut from                           | sha256                                                             |
| ------------------------------------------------------------ | ---------------------------------- | ------------------------------------------------------------------ |
| `EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y-kel.cesr`      | `agent-oobi.cesr`, `wit-5642.cesr` | `23106e4eb8c3eb06cf74d582b755eb0e65e113017acc9c0b0b738263a4af5e72` |
| `EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y-rot1-kel.cesr` | `agent-oobi-sn1.cesr`              | `df0683c51f135d756766101d556e9e3ef31e717d4bc41dba71f28411d93cb10e` |
| `EBE1qufNz9jSMWfxwOBcA8i9VIbEsaZp6kSybwEEpedU-kel.cesr`      | `group-wit-oobi.cesr`              | `2bf6fb40d02cf16c44bd5d24ea70b1b98add59fa6864aeb7760ed92b2c431c43` |
| `EBE1qufNz9jSMWfxwOBcA8i9VIbEsaZp6kSybwEEpedU-rot1-kel.cesr` | `group-wit-oobi-sn1.cesr`          | `64bc1ba335d3ee81d7d94fdb18978931d856ab1b2ff5155a9f10b0e4c5e41f8c` |

## What a witness gives

`EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y-kel-from-witness.cesr` is the first message of `wit-5642.cesr` with its attachment group, 1272 bytes. It holds the same event and
the same signatures as the file cut from the KERIA answer; the two differ only in the first-seen time inside the last attachment, which
each producer stamps itself. The uncut witness answer was refused by `ckeri`; this cut was never one of the files it took on preprod.

| File | Cut from | sha256 |
| --- | --- | --- |
| `EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y-kel-from-witness.cesr` | `wit-5642.cesr` | `3ad2df7be1073f42cbfa0faa543a3f429fd78e82c2d9214e4889fdc4d00be2a6` |
