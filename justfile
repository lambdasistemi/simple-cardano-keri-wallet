default:
    @just --list

# Every check, run the way the flake defines them
ci:
    nix flake check --no-eval-cache

# Rewrite the sources into their formatted shape
format:
    nix run --quiet .#format
