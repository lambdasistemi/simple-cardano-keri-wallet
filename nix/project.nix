{
  pkgs,
  self,
  cardano-keri,
  cardano-keri-release,
}:
let
  inherit (pkgs) lib;

  source =
    files:
    lib.fileset.toSource {
      root = ./..;
      fileset = lib.fileset.unions files;
    };

  # ---------------------------------------------------------------- the Aiken project

  # The modules of the pinned cardano-keri release that the script uses. They are taken from the
  # pinned source when the project is staged and are never part of this repository.
  pinnedModules = [
    "consumer"
    "consumer_checkpoint_datum"
    "consumer_identity_bytes"
    "base64url"
    # The consumer check of the attestation a signed spend reads, and the verdict rows of the release that run on it.
    "freshness"
    "freshness_vectors"
    # The release's published vectors and what they run on: the corpus of consumer rows, the identity vectors
    # and the datum vectors, each with the module that checks it.
    "consumer_table_interpretation"
    "consumer_corpus_vectors"
    "consumer_identity_check"
    "consumer_identity_vectors"
    "consumer_checkpoint_datum_check"
    "consumer_checkpoint_datum_vectors"
  ];

  stdlib = pkgs.fetchFromGitHub {
    owner = "aiken-lang";
    repo = "stdlib";
    rev = "v2.2.0";
    hash = "sha256-BDaM+JdswlPasHsI03rLl4OR7u5HsbAd3/VFaoiDTh4=";
  };

  # The published vectors and the recorded preprod fixtures, as one Aiken module the tests import. It is
  # written from the same files the Node tests read, and it is never committed.
  vectorsModule =
    pkgs.runCommand "vectors.ak"
      {
        nativeBuildInputs = [ pkgs.nodejs ];
        src = source [
          ../docs/vectors
          ../fixtures
        ];
      }
      ''
        node ${vectorsCli} aiken --vectors $src/docs/vectors --fixtures $src/fixtures/preprod > $out
      '';

  # The tables of the on-chain bech32 checksum, written by the layout code that defines it.
  bech32Tables = pkgs.runCommand "bech32_tables.ak" { nativeBuildInputs = [ pkgs.nodejs ]; } ''
    node ${vectorsCli} tables > $out
  '';

  # onchain/ with its dependencies where Aiken looks for downloaded packages, the pinned release
  # modules in its library and the generated vectors, so that nothing is fetched while a check runs.
  onchainStaged =
    pkgs.runCommand "onchain-staged"
      {
        src = source [ ../onchain ];
      }
      ''
        cp -r $src/onchain $out
        chmod -R u+w $out
        mkdir -p $out/build/packages $out/lib/cardano_keri
        cp -r ${stdlib} $out/build/packages/aiken-lang-stdlib
        ${lib.concatMapStringsSep "\n" (
          module:
          "cp ${cardano-keri}/onchain/lib/cardano_keri/${module}.ak $out/lib/cardano_keri/${module}.ak"
        ) pinnedModules}
        cp ${vectorsModule} $out/lib/sckw/vectors.ak
        cp ${bech32Tables} $out/lib/sckw/bech32_tables.ak

        # One conformance test per row of the release's corpus, the rows read out of the corpus module
        # itself: a row added by a later release is tested without anyone editing a list.
        corpus=$out/lib/cardano_keri/consumer_corpus_vectors.ak
        rows=$(sed -n 's/^pub fn row_\([a-z0-9_]*\)().*/\1/p' "$corpus")
        row_count=$(printf '%s\n' "$rows" | grep -c .)
        test_count=$(grep -c '^test ' "$corpus")
        if [ "$row_count" -lt 30 ] || [ "$row_count" -ne "$test_count" ]; then
          echo "the corpus module has $row_count rows and $test_count tests" >&2
          exit 1
        fi
        {
          echo '//// GENERATED from the rows of the pinned release corpus. DO NOT EDIT.'
          echo '//// Each row runs through the wallet filter; the rows whose tables are incomplete must fail as the release says.'
          echo
          echo 'use cardano_keri/consumer_corpus_vectors as corpus'
          echo 'use sckw/conformance.{conforms, wallet_verdict}'
          for row in $rows; do
            echo
            case "$row" in
              table_*)
                echo "test corpus_$row() fail {"
                echo "  expect _verdict: Bool = wallet_verdict(corpus.row_$row())"
                echo "  True"
                echo "}"
                ;;
              *)
                echo "test corpus_$row() {"
                echo "  conforms(\"$row\", corpus.row_$row())"
                echo "}"
                ;;
            esac
          done
        } > $out/lib/sckw/corpus_tests.ak

        # The verdict rows of the release's freshness vectors, the rows read out of the module itself: each runs
        # through the wallet's check when its recorded verdict stays the verdict under the wallet's requirement
        # (sckw/freshness_conformance says which), and the selection can never be empty or total.
        vectors_module=$out/lib/cardano_keri/freshness_vectors.ak
        fresh_rows=$(sed -n 's/^pub fn row_\([A-Za-z0-9_]*\)().*/\1/p' "$vectors_module")
        fresh_row_count=$(printf '%s\n' "$fresh_rows" | grep -c .)
        fresh_test_count=$(grep -c '^test row_' "$vectors_module")
        if [ "$fresh_row_count" -lt 30 ] || [ "$fresh_row_count" -ne "$fresh_test_count" ]; then
          echo "the freshness vectors module has $fresh_row_count rows and $fresh_test_count tests" >&2
          exit 1
        fi
        {
          echo '//// GENERATED from the verdict rows of the pinned release freshness vectors. DO NOT EDIT.'
          echo '//// Each row the wallet runs must give its recorded verdict through the wallet check.'
          echo
          echo 'use aiken/collection/list'
          echo 'use cardano_keri/freshness_vectors as vectors'
          echo 'use sckw/freshness_conformance.{applied, applies, conforms}'
          echo
          echo 'fn rows() -> List<vectors.VerdictRow> {'
          echo '  ['
          for row in $fresh_rows; do
            echo "    vectors.row_$row(),"
          done
          echo '  ]'
          echo '}'
          echo
          echo "test freshness_selection_reaches_the_rows_of_the_release() {"
          echo "  and {"
          echo "    list.length(rows()) == $fresh_row_count,"
          echo "    applied(rows()) >= 30,"
          echo "    list.any(rows(), fn(r) { !applies(r) }),"
          echo "  }"
          echo "}"
          for row in $fresh_rows; do
            echo
            echo "test freshness_$row() {"
            echo "  conforms(vectors.row_$row())"
            echo "}"
          done
        } > $out/lib/sckw/freshness_tests.ak
        cat > $out/build/packages/packages.toml <<'EOF'
        [[packages]]
        name = "aiken-lang/stdlib"
        version = "v2.2.0"
        requirements = []
        source = "github"
        EOF
        chmod -R u+w $out
      '';

  # The blueprint of the script: its compiled code, from which the wallet address layout is derived.
  blueprint = pkgs.runCommand "onchain-blueprint" { nativeBuildInputs = [ pkgs.aiken ]; } ''
    cp -r ${onchainStaged} work
    chmod -R u+w work
    cd work
    export HOME="$PWD/home" NO_COLOR=1
    mkdir -p "$HOME"
    # Building prints its result to a file, so it needs no terminal: the build runs on macOS too, which has no `script` here.
    aiken build </dev/null
    test -s plutus.json
    cp plutus.json $out
  '';

  # What `aiken check` reports for the cost tests of the script: exact memory and steps, as JSON.
  costReport =
    pkgs.runCommand "onchain-cost-report"
      {
        nativeBuildInputs = [
          pkgs.aiken
        ];
      }
      ''
        cp -r ${onchainStaged} work
        chmod -R u+w work
        cd work
        export HOME="$PWD/home" NO_COLOR=1
        mkdir -p "$HOME"
        aiken check --match-tests cost_ > $out
      '';

  # ---------------------------------------------------------------- the Node package

  offchainSource = source [
    ../offchain/package.json
    ../offchain/package-lock.json
    ../offchain/tsconfig.json
    ../offchain/src
    ../offchain/test
    ../docs/vectors
    ../docs/user-guide.md
    ../docs/evidence
    ../fixtures
  ];
  offchainRoot = "${offchainSource}/offchain";

  nodeModules = pkgs.importNpmLock.buildNodeModules {
    npmRoot = offchainRoot;
    inherit (pkgs) nodejs;
    # No dependency's install script runs: they fetch from the network. The tests do not need the native part of WebRTC.
    derivationArgs.npmRebuildFlags = [ "--ignore-scripts" ];
  };

  version = (builtins.fromJSON (builtins.readFile ../offchain/package.json)).version;

  # The source revision this build comes from, as `sckw --version` prints it.
  commit = self.shortRev or self.dirtyShortRev or "unknown";

  # The prebuilt native part of WebRTC (node-datachannel, version of the lock file), which its install script would fetch,
  # for the system the program is built on.
  dataChannelBinary =
    let
      release = "https://github.com/murat-dogan/node-datachannel/releases/download/v0.32.3";
    in
    if pkgs.stdenv.hostPlatform.system == "aarch64-darwin" then
      pkgs.fetchurl {
        url = "${release}/node-datachannel-v0.32.3-napi-v8-darwin-arm64.tar.gz";
        hash = "sha256-afv/2suavaKnaAlpNEMyi2qtca8llH4HM5EzQDZfTag=";
      }
    else
      pkgs.fetchurl {
        url = "${release}/node-datachannel-v0.32.3-napi-v8-linux-x64.tar.gz";
        hash = "sha256-QJKvyc1ZSjMm6xvYI9pFKyJ7dC6oIiaJss6m9zRM9no=";
      };

  sckwNode = pkgs.buildNpmPackage {
    pname = "sckw-node";
    inherit version;
    src = offchainRoot;
    npmDeps = pkgs.importNpmLock { npmRoot = offchainRoot; };
    npmConfigHook = pkgs.importNpmLock.npmConfigHook;
    # The dependencies' install scripts fetch what they need from the network; none may run here. The one native part the
    # program needs is put in place below.
    npmFlags = [ "--ignore-scripts" ];
    npmRebuildFlags = [ "--ignore-scripts" ];
    nativeBuildInputs = lib.optionals pkgs.stdenv.isLinux [ pkgs.autoPatchelfHook ];
    buildInputs = lib.optionals pkgs.stdenv.isLinux [ pkgs.stdenv.cc.cc.lib ];
    postInstall = ''
      tar -xzf ${dataChannelBinary} -C $out/lib/node_modules/simple-cardano-keri-wallet/node_modules/node-datachannel
    '';
    meta.mainProgram = "sckw";
  };

  # ckeri and singular as the release's demo shell carries them: the shell is a development shell, whose one package is the folder of the programs.
  releaseShell = cardano-keri-release.devShells.${pkgs.stdenv.hostPlatform.system}.demo;
  releasePrograms = builtins.head releaseShell.nativeBuildInputs;
  # The release the flake pins, as flake.lock records it for the release's source and for the programs of its shell.
  lock = builtins.fromJSON (builtins.readFile ../flake.lock);
  releaseTag = lock.nodes.cardano-keri.original.ref or lock.nodes.cardano-keri.original.rev;
  releaseRev = lock.nodes.cardano-keri.locked.rev;
  releaseShellTag =
    lock.nodes.cardano-keri-release.original.ref or lock.nodes.cardano-keri-release.original.rev;
  # the reference the page installs the tutorial package from
  tutorialRef = "main";

  # The program as a user runs it: the Node package with the compiled script and the revision it was built from.
  # The blueprint is built from this package's layouts, so it cannot be inside it.
  sckw =
    pkgs.runCommand "sckw-${version}"
      {
        nativeBuildInputs = [ pkgs.makeWrapper ];
        meta.mainProgram = "sckw";
      }
      ''
        makeWrapper ${lib.getExe sckwNode} $out/bin/sckw \
          --set-default SCKW_BLUEPRINT ${blueprint} \
          --set SCKW_COMMIT ${commit}
      '';

  # The programs of the tutorial as one package: `nix shell` puts exactly its links on the PATH. ckeri, demo-settings, singular and devnet are the
  # ones of the release's demo shell (singular and devnet are the Singular that release pins), sckw is this tree's, and the tools are the ones the
  # page calls. The ckeri of the release's own packages names the blueprint of the deployed generation unless told otherwise, which a registry
  # deployed by the demo is not of (cardano-keri #702); the demo shell names the blueprint of the release's own build, and so does this ckeri.
  releaseBlueprint =
    cardano-keri-release.packages.${pkgs.stdenv.hostPlatform.system}.plutus-blueprint;
  tutorialCkeri =
    pkgs.runCommand "sckw-tutorial-ckeri" { nativeBuildInputs = [ pkgs.makeWrapper ]; }
      ''
        makeWrapper ${releasePrograms}/bin/ckeri $out/bin/ckeri --set-default CKERI_BLUEPRINT ${releaseBlueprint}
      '';
  # The bash of nixpkgs reads /etc/bashrc, which sets the login PATH, when a `bash -c` finds a socket on its standard input, and an interactive one reads ~/.bashrc: --norc keeps both
  # from replacing the PATH of the shell. The wrapper is a binary, because a script would run under that same bash before it could pass the flag.
  tutorialBash = pkgs.runCommand "sckw-tutorial-bash" {
    nativeBuildInputs = [ pkgs.makeBinaryWrapper ];
  } "makeBinaryWrapper ${pkgs.bashInteractive}/bin/bash $out/bin/bash --add-flags --norc";
  tutorial = pkgs.runCommand "sckw-tutorial" { } ''
    mkdir -p $out/bin
    ln -s ${sckw}/bin/sckw $out/bin/sckw
    ln -s ${tutorialCkeri}/bin/ckeri $out/bin/ckeri
    for program in demo-settings singular devnet; do
      ln -s ${releasePrograms}/bin/$program $out/bin/$program
    done
    for tool in cat rm sleep; do
      ln -s ${pkgs.coreutils}/bin/$tool $out/bin/$tool
    done
    ln -s ${tutorialBash}/bin/bash $out/bin/bash
  '';

  # The generator and the layouts, as built into the package.
  vectorsCli = "${sckwNode}/lib/node_modules/simple-cardano-keri-wallet/dist/src/vectors/cli.js";

  # A writable copy of the Node package, with the vectors and fixtures beside it and its dependencies in place.
  inOffchainCopy = ''
    work=$(mktemp -d)
    cp -r ${offchainSource}/. "$work"
    chmod -R u+w "$work"
    ln -s ${nodeModules}/node_modules "$work/offchain/node_modules"
    cd "$work/offchain"
  '';

  # ---------------------------------------------------------------- the documentation

  docsSource = source [
    ../mkdocs.yml
    ../docs
    ../tools/check_presentation.py
  ];
  docsPython = pkgs.python3.withPackages (ps: [
    ps.mkdocs
    ps.mkdocs-material
    ps.pymdown-extensions
  ]);

  # ---------------------------------------------------------------- formatting

  formatTargets = {
    prettier = [
      "offchain/src"
      "offchain/test"
      "offchain/package.json"
      "offchain/tsconfig.json"
      ".github"
      "docs"
      "mkdocs.yml"
      "release-please-config.json"
      ".release-please-manifest.json"
    ];
    nix = [
      "flake.nix"
      "nix"
    ];
  };
  formatters = [
    pkgs.prettier
    pkgs.nixfmt
    pkgs.aiken
    pkgs.findutils
  ];
  formatScript =
    {
      prettier,
      nixfmt,
      aiken,
    }:
    ''
      prettier ${prettier} ${lib.escapeShellArgs formatTargets.prettier}
      find ${lib.escapeShellArgs formatTargets.nix} -name '*.nix' -print0 | xargs -0 nixfmt ${nixfmt}
      (cd onchain && aiken fmt ${aiken})
    '';

  # ---------------------------------------------------------------- scripts: one app and one check each

  scripts = {
    aiken-check = {
      runtimeInputs = [
        pkgs.aiken
        pkgs.coreutils
        pkgs.util-linux
      ];
      text = ''
        work=$(mktemp -d)
        cp -r ${onchainStaged}/. "$work"
        chmod -R u+w "$work"
        export HOME="$work/home" NO_COLOR=1 SHELL=${pkgs.runtimeShell}
        mkdir -p "$HOME"
        cd "$work"
        aiken --version
        # The compiler prints nothing without a terminal, so run it under a pseudo-terminal,
        # whose shell must not be the login shell of whichever account runs this.
        script -qec "aiken check" /dev/null </dev/null
        script -qec "aiken build" /dev/null </dev/null
        test -s plutus.json
      '';
    };

    # The signed branch costs at most half of preprod's per-transaction limits; the figures are published with the redeemer layout.
    cost-check = {
      runtimeInputs = [ pkgs.nodejs ];
      text = ''
        node ${vectorsCli} cost --costs ${costReport}
      '';
    };

    pin-check = {
      runtimeInputs = [
        pkgs.coreutils
        pkgs.diffutils
        pkgs.findutils
        pkgs.gnugrep
      ];
      text = ''
        cd ${self}
        pinned=${cardano-keri}/onchain/lib/cardano_keri
        status=0

        # No module of the release is committed here, under its own name or under any other.
        for module in ${lib.escapeShellArgs pinnedModules}; do
          while IFS= read -r found; do
            echo "committed copy of a pinned module: $found" >&2
            status=1
          done < <(find . -name .git -prune -o -type f -name "$module.ak" -print)
        done

        # No file anywhere in the repository has the content of a pinned module, whatever its name or place.
        pinned_sums=$(for module in ${lib.escapeShellArgs pinnedModules}; do sha256sum "$pinned/$module.ak"; done | cut -d" " -f1)
        while read -r sum found; do
          if grep -qx "$sum" <<< "$pinned_sums"; then
            echo "committed copy of a pinned module: $found" >&2
            status=1
          fi
        done < <(find . -name .git -prune -o -type f -print0 | xargs -0 sha256sum)

        # The release is named by its address in flake.nix and in the transcript of the run of the page, which records what was typed then; the tutorial check fails
        # when the page names another release tag than the flake pins.
        named=$(grep -rIl 'lambdasistemi/cardano-keri/(v|wallet-)[0-9]|lambdasistemi/cardano-keri/[0-9a-f]{40}' -E . --exclude-dir=.git | sort | paste -sd' ' || true)
        if [ "$named" != "./docs/evidence/tutorial-rehearsal-transcript.txt ./flake.nix" ]; then
          echo "the release must be named in flake.nix and the rehearsal transcript only; found in: $named" >&2
          status=1
        fi

        # Every pinned module is present in the pinned source.
        for module in ${lib.escapeShellArgs pinnedModules}; do
          [ -s "$pinned/$module.ak" ] || { echo "pinned release lacks $module" >&2; status=1; }
        done

        [ "$status" -eq 0 ] || exit 1
        echo "the release is pinned once and no module of it is committed"
      '';
    };

    # The packaged program says what it is, and each command has its own help.
    sckw-smoke = {
      runtimeInputs = [
        sckw
        pkgs.gnugrep
        pkgs.coreutils
      ];
      text = ''
        [ "$(sckw --version)" = "sckw ${version} (commit ${commit})" ]
        [ "$(sckw --help | head -n 1)" = "sckw ${version} (commit ${commit})" ]
        sckw balance --help | grep -q -- '--koios-url'
        sckw pay --help | grep -q -- '--passphrase-fd'
        sckw kel --help | grep -q -- '--oobi'
        echo "sckw ${version} (commit ${commit}): the overview and the help of each command answer"
      '';
    };

    # The tutorial page names only commands and flags that the built programs of its stated versions have, and no registry deployment command.
    # The same check proves, on copies of the page, that it refuses an invented flag, an invented command and a deployment command.
    tutorial-check = {
      runtimeInputs = [
        pkgs.coreutils
        pkgs.gawk
        pkgs.gnugrep
        pkgs.gnused
      ];
      text = ''
        committed=${
          source [
            ../docs/tutorial.md
            ../tools/check-tutorial.sh
          ]
        }
        bash "$committed/tools/check-tutorial.sh" --self-test "$committed/docs/tutorial.md" \
          ${tutorial}/bin/sckw ${tutorial}/bin/ckeri ${tutorial}/bin/singular \
          ${releaseTag} ${tutorialRef} ${releaseShellTag} ${releaseRev}
      '';
    };

    node-types = {
      runtimeInputs = [ pkgs.nodejs ];
      text = ''
        ${inOffchainCopy}
        npm run --silent typecheck
      '';
    };

    node-tests = {
      runtimeInputs = [
        pkgs.nodejs
        pkgs.aiken
      ];
      text = ''
        ${inOffchainCopy}
        export SCKW_PINNED_RELEASE=${cardano-keri} SCKW_BLUEPRINT=${blueprint} SCKW_COST_REPORT=${costReport} SCKW_AIKEN=${lib.getExe pkgs.aiken}
        npm test
      '';
    };

    # The published vectors are what the layout code writes, byte for byte; a vector edited by one byte is noticed.
    vectors-check = {
      runtimeInputs = [
        pkgs.nodejs
        pkgs.coreutils
        pkgs.findutils
        pkgs.gnused
      ];
      text = ''
        committed=${source [ ../docs/vectors ]}/docs/vectors
        node ${vectorsCli} check --blueprint ${blueprint} --costs ${costReport} --dir "$committed"

        # The check can fail: the same directory with one byte of one vector changed must be refused.
        edited=$(mktemp -d)
        cp "$committed"/*.json "$edited"
        chmod -R u+w "$edited"
        first=$(find "$edited" -name '*.json' | sort | head -n 1)
        sed -i '0,/[0-9a-f]/s//g/' "$first"
        if node ${vectorsCli} check --blueprint ${blueprint} --costs ${costReport} --dir "$edited" 2>/dev/null; then
          echo "vectors-check accepted a vector with an edited byte" >&2
          exit 1
        fi
        echo "an edited vector byte is refused"
      '';
    };

    format-check = {
      runtimeInputs = formatters;
      text = ''
        cd ${source [ ../. ]}
        ${formatScript {
          prettier = "--check";
          nixfmt = "--check";
          aiken = "--check";
        }}
      '';
    };

    docs-build = {
      runtimeInputs = [
        docsPython
        pkgs.coreutils
      ];
      text = ''
        out=''${1:-$(mktemp -d)}
        cd ${docsSource}
        python3 tools/check_presentation.py --no-speech --front docs/index.md docs
        mkdocs build --strict --site-dir "$out"
      '';
    };
  };

  # The apps that are not one of the scripts above.
  extraApps = {
    sckw = {
      type = "app";
      program = lib.getExe sckw;
    };
    # Rewrites docs/vectors in the working directory from the layout code; vectors-check is the check.
    vectors = {
      type = "app";
      program = lib.getExe (
        pkgs.writeShellApplication {
          name = "vectors";
          runtimeInputs = [ pkgs.nodejs ];
          text = ''
            node ${vectorsCli} generate --blueprint ${blueprint} --costs ${costReport} --out docs/vectors
          '';
        }
      );
    };
    # Rewrites files in the working directory; it verifies nothing.
    format = {
      type = "app";
      program = lib.getExe (
        pkgs.writeShellApplication {
          name = "format";
          runtimeInputs = formatters;
          text = formatScript {
            prettier = "--write";
            nixfmt = "";
            aiken = "";
          };
        }
      );
    };
  };

  mkApp = name: spec: pkgs.writeShellApplication (spec // { inherit name; });
  scriptApps = lib.mapAttrs mkApp scripts;

  # The check invokes the app, so it runs under the same strict PATH as `nix run`.
  mkCheck =
    name: app:
    pkgs.runCommand name
      {
        nativeBuildInputs = [ pkgs.glibcLocales ];
        LANG = "C.UTF-8";
        LC_ALL = "C.UTF-8";
      }
      ''
        ${lib.getExe app}
        touch $out
      '';

  # docs-build writes the site where it is told to; the package is that site.
  docs = pkgs.runCommand "docs" { } ''
    ${lib.getExe scriptApps.docs-build} $out
  '';

  # ---------------------------------------------------------------- the census

  # The tutorial package entered with `nix shell`, as the page enters it, from a process whose PATH holds nothing but nix: the PATH of the shell is the package and
  # nothing else, and the three programs answer. The control is a program the package does not hold, which must not be found.
  tutorialShell = pkgs.writeShellApplication {
    name = "tutorial-shell";
    runtimeInputs = [
      pkgs.nix
      pkgs.coreutils
    ];
    text = ''
      nixdir=$(dirname "$(command -v nix)")
      entered() {
        env -i HOME="''${HOME:-/tmp}" TERM="''${TERM:-dumb}" PATH="$nixdir" \
          nix --extra-experimental-features 'nix-command flakes' shell --ignore-env --keep-env-var HOME --keep-env-var TERM ${tutorial} --command "$@"
      }
      # shellcheck disable=SC2016
      [ "$(entered bash -c 'printf %s "$PATH"')" = "${tutorial}/bin" ]
      [ "$(entered ckeri --version | head -n 1 | tr -d ' ')" = "ckeri0.8.0" ]
      [ "$(entered singular --version)" = "singular 1.2.0 (commit e5562680587c098f6d3f82acfdde9f7078c5e05e)" ]
      [ "$(entered sckw --version)" = "sckw ${version} (commit ${commit})" ]
      if entered bash -c 'command -v ls' > /dev/null 2>&1; then
        echo "tutorial-shell: ls is on the PATH of the shell, which the package does not hold" >&2
        exit 1
      fi
      echo "tutorial-shell: the PATH of the shell is the package, and ckeri, singular and sckw answer"
    '';
  };

  # The accepted spend and each refusal, on a devnet node: the script of the wallet judges the attestation (a payment with none, with the one of
  # the state before an advance, and with one past its window is handed to the node and refused by the script), and the program's own refusal
  # before the signature is shown for the same three cases. The programs are those of the tutorial package: ckeri mints the attestations
  # from replies that witness keys the journey holds have signed. Slow, so it is an app of its own, run by one job, and no flake check.
  devnetJourney = pkgs.writeShellApplication {
    name = "devnet-journey";
    runtimeInputs = [
      pkgs.nodejs
      pkgs.coreutils
    ];
    text = ''
      ${inOffchainCopy}
      npm run --silent build
      export JOURNEY_CKERI=${tutorial}/bin/ckeri JOURNEY_SINGULAR=${tutorial}/bin/singular JOURNEY_DEVNET=${tutorial}/bin/devnet SCKW_BLUEPRINT=${blueprint}
      node dist/test/devnet/journey.js
    '';
  };

  # Run by a workflow step against the artifacts a release builds, which an app of the wallet itself cannot do.
  linuxApps = lib.optionalAttrs pkgs.stdenv.isLinux {
    devnet-journey = {
      type = "app";
      program = lib.getExe devnetJourney;
    };
    tutorial-shell = {
      type = "app";
      program = lib.getExe tutorialShell;
    };
    linux-artifact-smoke = {
      type = "app";
      program = lib.getExe (
        import ./linux-artifact-smoke.nix {
          inherit
            pkgs
            version
            commit
            ;
        }
      );
    };
  };

  baseApps =
    lib.mapAttrs (_: app: {
      type = "app";
      program = lib.getExe app;
    }) scriptApps
    // extraApps
    // linuxApps;
  baseChecks = lib.mapAttrs mkCheck scriptApps;

  census = pkgs.writeShellApplication {
    name = "census";
    runtimeInputs = [
      pkgs.coreutils
      pkgs.gawk
      pkgs.gnugrep
      pkgs.yq-go
    ];
    text = ''
      declared="${
        lib.concatStringsSep " " (
          lib.unique (builtins.attrNames baseApps ++ builtins.attrNames baseChecks ++ [ "census" ])
        )
      }"
      exceptions=${self}/census-exceptions.txt
      status=0

      # What the workflows run: the `run` of every step of every job, and nothing else in them.
      runs=$(yq -r '.jobs[].steps[]? | select(has("run")) | .run' ${self}/.github/workflows/*.yml)
      [ -n "$runs" ] || { echo "census: the workflows have no run step" >&2; status=1; }

      # An exception is: name, class (tool, retired, or pending with an issue), reason.
      declare -A excused=()
      while read -r name class reason; do
        case "$name" in ""|"#"*) continue ;; esac
        case "$class" in
          tool|retired) ;;
          pending)
            [[ "$reason" == *"#"[0-9]* ]] || { echo "census: exception $name is pending without an issue number" >&2; status=1; }
            ;;
          *) echo "census: exception $name has unknown class $class" >&2; status=1 ;;
        esac
        [ -n "$reason" ] || { echo "census: exception $name has no reason" >&2; status=1; }
        [[ " $declared " == *" $name "* ]] || { echo "census: exception $name names nothing the flake declares" >&2; status=1; }
        excused[$name]=$class
      done < "$exceptions"

      # A name is run when a command of some run step is a nix run of it, not a mention.
      ran=0
      for name in $declared; do
        if [ -n "''${excused[$name]:-}" ]; then
          echo "census: $name excused (''${excused[$name]})"
          continue
        fi
        if grep -vE '^[[:space:]]*#' <<< "$runs" \
          | grep -qE "(^|[;&|])[[:space:]]*nix[[:space:]]+(--[a-z-]+[[:space:]]+)*run[[:space:]]+(--[a-z-]+[[:space:]]+)*\.#$name([[:space:]]|\$)"; then
          ran=$((ran + 1))
        else
          echo "census: no workflow step runs $name" >&2
          status=1
        fi
      done

      [ "$ran" -gt 0 ] || { echo "census: no workflow step found for any declared name" >&2; status=1; }
      [ "$status" -eq 0 ] || exit 1
      echo "census: $ran declared names run by a workflow step"
    '';
  };
in
{
  # What the release builds are made from.
  parts = {
    inherit
      version
      commit
      sckwNode
      blueprint
      ;
  };

  packages = {
    inherit sckw docs tutorial;
    onchain-staged = onchainStaged;
    onchain-blueprint = blueprint;
    onchain-cost-report = costReport;
  };

  apps = baseApps // {
    census = {
      type = "app";
      program = lib.getExe census;
    };
  };

  checks = baseChecks // {
    census = mkCheck "census" census;
  };

  devShell = pkgs.mkShell {
    packages = [
      pkgs.aiken
      pkgs.nodejs
      pkgs.just
      pkgs.prettier
      pkgs.nixfmt
      docsPython
    ];
  };
}
