# Data

- **framed message**: the body's byte range (start, end), the parsed fields
  `t`, `i`, `s`, `d`, `p` where present, and the byte range of the
  attachment groups that follow it (possibly empty). Invariant: consecutive
  framed messages tile the stream with no gap and no overlap; the last ends
  at the stream's end.
- **attachment group**: one counter and the bytes it counts. Its length is
  derived from the counter's code and count, never from searching for the
  next message.
- **kept event**: a framed message whose `t` is `icp`, `rot` or `ixn` and
  whose `i` is the named identifier. The output file is the concatenation of
  each kept event's body bytes and attachment bytes, in stream order.
- **refusal reasons**: `no-inception`, `delegated`, `out-of-sequence`,
  `unframeable-stream`, `fetch-failed`, plus the CIP-45 ones (no OOBI URL,
  identifier mismatch). Each carries a one-line message for the person.
