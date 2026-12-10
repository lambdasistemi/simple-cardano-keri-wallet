{
  pkgs,
  self,
  cardano-keri,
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
  ];

  stdlib = pkgs.fetchFromGitHub {
    owner = "aiken-lang";
    repo = "stdlib";
    rev = "v2.2.0";
    hash = "sha256-BDaM+JdswlPasHsI03rLl4OR7u5HsbAd3/VFaoiDTh4=";
  };

  # onchain/ with its dependencies where Aiken looks for downloaded packages, and the pinned release
  # modules in its library, so that nothing is fetched while a check runs.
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
        cat > $out/build/packages/packages.toml <<'EOF'
        [[packages]]
        name = "aiken-lang/stdlib"
        version = "v2.2.0"
        requirements = []
        source = "github"
        EOF
        chmod -R u+w $out
      '';

  # ---------------------------------------------------------------- the Node package

  offchainSource = source [
    ../offchain/package.json
    ../offchain/package-lock.json
    ../offchain/tsconfig.json
    ../offchain/src
    ../offchain/test
  ];
  offchainRoot = "${offchainSource}/offchain";

  nodeModules = pkgs.importNpmLock.buildNodeModules {
    npmRoot = offchainRoot;
    inherit (pkgs) nodejs;
  };

  sckw = pkgs.buildNpmPackage {
    pname = "sckw";
    version = (builtins.fromJSON (builtins.readFile ../offchain/package.json)).version;
    src = offchainRoot;
    npmDeps = pkgs.importNpmLock { npmRoot = offchainRoot; };
    npmConfigHook = pkgs.importNpmLock.npmConfigHook;
    meta.mainProgram = "sckw";
  };

  # A writable copy of the Node package with its dependencies in place.
  inOffchainCopy = ''
    work=$(mktemp -d)
    cp -r ${offchainRoot}/. "$work"
    chmod -R u+w "$work"
    ln -s ${nodeModules}/node_modules "$work/node_modules"
    cd "$work"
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

        # The release is named in flake.nix and nowhere else.
        named=$(grep -rIl 'lambdasistemi/cardano-keri/v[0-9]' . --exclude-dir=.git || true)
        if [ "$named" != "./flake.nix" ]; then
          echo "the release must be named in flake.nix only; found in: $named" >&2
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

    node-types = {
      runtimeInputs = [ pkgs.nodejs ];
      text = ''
        ${inOffchainCopy}
        npm run --silent typecheck
      '';
    };

    node-tests = {
      runtimeInputs = [ pkgs.nodejs ];
      text = ''
        ${inOffchainCopy}
        npm test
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

  baseApps =
    lib.mapAttrs (_: app: {
      type = "app";
      program = lib.getExe app;
    }) scriptApps
    // extraApps;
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
  packages = {
    inherit sckw docs;
    onchain-staged = onchainStaged;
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
