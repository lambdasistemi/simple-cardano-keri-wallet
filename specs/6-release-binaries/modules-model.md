# Modules model

| Module | Responsibility | Depends on |
| --- | --- | --- |
| `nix/project.nix` | the program package, unchanged in behaviour, buildable on both systems | nixpkgs, cardano-keri pin |
| Linux release module under `nix/` | the Linux artifact outputs and their checksum file | the program package, `NixOS/bundlers` |
| Darwin release module under `nix/` or the dev-assets bundle function | the Darwin tarball, the formula and its checksum | the program package, `paolino/dev-assets` |
| Linux smoke app | runs each extracted or installed Linux artifact and checks the version and help surfaces | the artifact directory only |
| `.github/workflows/release.yml` | release planning, and the hand-off of a created release or a pre-release tag to the artifact workflows | release-please |
| Linux and Darwin release workflows | mode selection, build, smoke on runners without Nix, publication | the flake outputs above |

Dependency direction: workflows depend on flake outputs; flake outputs never depend on workflow state.
