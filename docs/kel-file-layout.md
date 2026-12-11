# Key event log file layout (version 1)

## Who this is for

The person who hands an identity to `ckeri`, and the programs that carry it. Veridian shares an OOBI address; the answer at that address
holds your identity's key events and a good deal else. `sckw kel` writes the file that `ckeri registry register --kli-export` and
`ckeri registry advance --rotation-export` take: your identity's own events, nothing more, exactly as the answer gave them.

## What the answer holds and what the file keeps

An OOBI answer is a stream of messages. Each message is a JSON body followed by its attachments. The answer of a KERIA agent holds the
identity's events, the events of the client's controller and of the delegated agent, and `rpy` records; the answer of a witness holds
the identity's events and the witness's `rpy` records.

```mermaid
flowchart LR
    A[OOBI answer] --> F[frame: bodies by their version string, groups by their counters]
    F --> K{own event?}
    K -- "icp, rot or ixn of the named identifier" --> W[file: body, then its attachments]
    K -- "anything else" --> X[dropped]
```

## The file

The file is the concatenation, in the order of the answer, of the messages whose type is `icp`, `rot` or `ixn` and whose `i` is the
identifier the OOBI address names. Each message is written whole: its JSON body byte for byte, then its attachment groups byte for byte.
Nothing is added, nothing is re-encoded, no separator is written.

| Part                  | Layout                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Body                  | JSON that starts `{"v":"KERI10JSON`, six hexadecimal digits of the length of the whole body in bytes, `_"`; exactly that length |
| Attachment group      | `-V` and two base64url characters, or `-0V` and five, giving a count of quadlets; then four characters for each quadlet         |
| Attachments of a body | zero or more groups, one after the other, up to the next body                                                                   |

The length of a body comes from its version string and the length of a group from its counter. Nothing in the stream is searched for.

## Rules of the file

- The first event is the inception, `icp` with `s` 0. Each later event is `rot` or `ixn`, its `s` is the next hexadecimal number, and its
  `p` is the `d` of the event before it. A gap, a repeat or a mismatch is refused.
- An identifier with a delegated inception or rotation (`dip`, `drt`) is refused: delegation is not read.
- Signatures, receipts and digests are not checked by `sckw`; `ckeri` checks them.
- Every byte of the answer belongs to one message or to one attachment group, kept or dropped. A byte that cannot be framed, from a cut
  body to a counter that is not `-V` or `-0V`, is refused with its offset; it is never skipped.
- Nothing is written when anything is refused. A file already at the place stays as it was.

## What was decided

| Decision      | Chosen                             | Rejected, and why                                                                                             |
| ------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Framing       | by version string and counters     | Searching the text for the next `{"v"` or `-V`: a signature or a field may contain either.                    |
| Content       | the bytes of the answer, unchanged | Re-encoding the events: the signatures cover the bytes, and `ckeri` takes the file as `kli export` writes it. |
| Other records | dropped                            | Keeping them: `ckeri` reads every message of the file and refuses one that is not an event of the identity.   |
| Delegation    | refused                            | Reading it: the registry does not handle a delegated identity.                                                |

## Recorded examples

Five answers recorded in a run on preprod, and the files cut from them, are in `fixtures/oobi/` of the repository with their hashes. `ckeri`
accepted four of the files on preprod. The fifth is the cut of a witness's answer: it holds the same event and signatures as the file cut from
the KERIA answer and differs from it only in the first-seen time, which each producer stamps itself.
For the identifier `EK6IVeXOKVpbGSO0O_Hjr_8081aFR7ywmC3PSxuMSU-y`, the KERIA answer is 3731 bytes in six messages; the file is its first
message: a body of 580 bytes and one group of 692 bytes, 1272 bytes in all. After one rotation the answer is 4773 bytes in seven
messages and the file holds two events, 2314 bytes.
