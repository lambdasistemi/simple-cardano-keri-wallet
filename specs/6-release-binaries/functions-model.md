# Functions model

No program function changes. New flake outputs, per system where they apply:

| Output | System | Meaning |
| --- | --- | --- |
| `packages.linux-release-artifacts` | x86_64-linux | the release artifact directory with its checksum file |
| `packages.linux-dev-release-artifacts` | x86_64-linux | the same at the dev artifact version |
| `packages.darwin-release-artifacts` | aarch64-darwin | the release tarball, formula and checksum |
| `packages.darwin-dev-homebrew-artifacts` | aarch64-darwin | the same for `sckw-dev` |
| `apps.linux-artifact-smoke` | x86_64-linux | arguments: artifact directory, expected artifact version |
