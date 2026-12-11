# Data model

| Item | Fields | Invariant |
| --- | --- | --- |
| release mode | `release`, `pre-release`, `pull-request`, `dev` | only `release` touches the `sckw` formula; `pull-request` publishes nothing |
| artifact version | release: `<X.Y.Z>` from `offchain/package.json`; other modes: `<X.Y.Z>-<shortrev>` | in release mode it equals the tag without `v` |
| artifact set | AppImage, DEB, RPM for `x86_64-linux`; tarball for `aarch64-darwin`; one checksum file per platform | each asset name carries the artifact version and the system; checksum file names do not collide on one release |
| formula | `sckw` (release), `sckw-dev` (pre-release and dev) | the two never update each other |
