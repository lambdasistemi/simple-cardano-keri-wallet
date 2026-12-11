# The macOS release of the program for Apple Silicon: a tarball that Homebrew unpacks, the formula that installs it, and
# the checksum files. The tarball holds the program, its dependencies, the Node runtime and the compiled script, and
# nothing that is read from a Nix store: Homebrew has none. The program the Linux artifacts carry is a store path; this
# one is a folder that can be moved.
{
  pkgs,
  dev-assets,
  version,
  commit,
  sckwNode,
  blueprint,
  # false: the release of `version`; true: a development build of the same version, for the `sckw-dev` formula.
  development ? false,
  # The release whose assets the formula names. A development build that is not published names none, and the
  # pre-release is built with the tag it is published under.
  releaseTag ? "v${version}-dev",
}:
let
  inherit (pkgs) lib;
  system = pkgs.stdenv.hostPlatform.system;
  artifactVersion = if development then "${version}-${commit}" else version;

  # The Node runtime is the one the Node project publishes for this system, because a Node taken from the Nix store
  # links libraries of the store. It is the version nixpkgs builds the Linux program with.
  nodeVersion = "24.18.0";
  nodeSystem = "darwin-arm64";
  nodeTarball =
    assert lib.assertMsg (pkgs.nodejs.version == nodeVersion)
      "the Node runtime of the macOS release is ${nodeVersion} but nixpkgs builds the program with ${pkgs.nodejs.version}: update nodeVersion and its hash in nix/darwin-release.nix";
    pkgs.fetchurl {
      url = "https://nodejs.org/dist/v${nodeVersion}/node-v${nodeVersion}-${nodeSystem}.tar.gz";
      hash = "sha256-4al+FMmcgD6WxzOUAyguoFpJnDL42D3v6e9exm+XntE=";
    };

  package = "${sckwNode}/lib/node_modules/simple-cardano-keri-wallet";

  # Homebrew links bin/sckw into its own bin, so the program finds its folder through the links.
  launcher = pkgs.writeText "sckw" ''
    #!/bin/sh
    self="$0"
    while [ -h "$self" ]; do
      folder=$(cd "$(dirname "$self")" && pwd)
      self=$(readlink "$self")
      case "$self" in
        /*) ;;
        *) self="$folder/$self" ;;
      esac
    done
    root=$(cd "$(dirname "$self")/.." && pwd)
    : "''${SCKW_BLUEPRINT:=$root/share/sckw/plutus.json}"
    export SCKW_BLUEPRINT
    export SCKW_COMMIT=${commit}
    exec "$root/runtime/node" "$root/app/dist/src/cli.js" "$@"
  '';

  folder = "sckw-${artifactVersion}";

  bundle =
    pkgs.runCommand "${folder}-${system}-bundle.tar.gz"
      {
        nativeBuildInputs = [
          pkgs.coreutils
          pkgs.findutils
          pkgs.gnugrep
          pkgs.gnused
          pkgs.gnutar
          pkgs.gzip
        ];
      }
      ''
        mkdir -p ${folder}/bin ${folder}/runtime ${folder}/share/sckw
        tar -xzf ${nodeTarball} --strip-components=2 -C ${folder}/runtime node-v${nodeVersion}-${nodeSystem}/bin/node

        # The package with its dependencies, the links of the store followed.
        cp -rL ${package} ${folder}/app
        chmod -R u+w ${folder}
        rm -rf ${folder}/app/node_modules/.bin

        cp ${blueprint} ${folder}/share/sckw/plutus.json
        cp ${launcher} ${folder}/bin/sckw
        chmod +x ${folder}/bin/sckw

        # A dependency's command line script names the Node of the store in its first line; nothing runs it.
        grep -rlI '^#!/nix/store/' ${folder}/app | while read -r script; do
          sed -i '1s|^#!/nix/store/[^ ]*/bin/node|#!/usr/bin/env node|' "$script"
        done

        # Nothing in the bundle may need a store path.
        if grep -rlF /nix/store ${folder}; then
          echo "the bundle still mentions the Nix store" >&2
          exit 1
        fi

        tar --sort=name --mtime=@1 --owner=0 --group=0 --numeric-owner -cf - ${folder} | gzip -n > $out
      '';

  mkBundle = dev-assets.lib.mkDarwinHomebrewBundle { inherit pkgs; };

  artifacts = mkBundle (
    {
      pname = "sckw";
      inherit version artifactVersion;
      owner = "lambdasistemi";
      repo = "simple-cardano-keri-wallet";
      desc = "The simple Cardano KERI wallet command line";
      formulaClass = "Sckw";
      executableNames = [ "sckw" ];
      bundleTarball = bundle;
      smokeCommands = [
        ''output="$(sckw --version)"; test "$output" = "sckw ${version} (commit ${commit})"''
        "sckw --help >/dev/null"
        "sckw balance --help >/dev/null"
        "sckw pay --help >/dev/null"
        "sckw kel --help >/dev/null"
      ];
      formulaTest = ''
        assert_match "sckw ${version} (commit ${commit})", shell_output("#{bin}/sckw --version")
        system "#{bin}/sckw", "--help"
        system "#{bin}/sckw", "balance", "--help"
        system "#{bin}/sckw", "pay", "--help"
        system "#{bin}/sckw", "kel", "--help"
      '';
    }
    // lib.optionalAttrs development {
      inherit releaseTag;
      formulaName = "sckw-dev";
      formulaClass = "SckwDev";
      formulaExtraLines = "\n  conflicts_with \"sckw\", because: \"both install the command sckw\"";
    }
  );
in
# One checksum file per platform, named by what it lists, so that the files of two platforms attached to one release do
# not collide; the helper's own SHA256SUMS stays for the tools that read that name.
pkgs.runCommand "sckw-${artifactVersion}-${system}-artifacts" { passthru = artifacts.passthru; } ''
  cp -r ${artifacts} $out
  chmod -R u+w $out
  cp $out/SHA256SUMS $out/sckw-${artifactVersion}-${system}.SHA256SUMS
''
