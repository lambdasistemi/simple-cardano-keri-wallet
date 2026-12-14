{
  description = "The simple Cardano KERI wallet";

  nixConfig = {
    extra-substituters = [
      "https://paolino.cachix.org"
      "https://cache.iog.io"
    ];
    extra-trusted-public-keys = [
      "paolino.cachix.org-1:ecmgO3CXdgSWA2cHlm4srknd/cLFMLmK3i3NrzeDFaE="
      "hydra.iohk.io:f/Ea+s+dFdN+3Y/G+FDgSq+a5NEWhJGzdjvKNGv0/EQ="
    ];
  };

  inputs = {
    # The same nixpkgs revision cardano-keri builds with, so that Aiken is the same compiler (v1.1.23).
    nixpkgs.url = "github:NixOS/nixpkgs/753cc8a3a87467296ddd1fa93f0cc3e81120ee46";

    # The packaging of the release artifacts: the Linux bundlers, and the shared builders of the artifact set, the
    # install test and the Homebrew bundle.
    bundlers = {
      url = "github:NixOS/bundlers";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    dev-assets = {
      url = "github:paolino/dev-assets/03598aca12f569acb7c21556806b16887272634b";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.bundlers.follows = "bundlers";
    };

    # The cardano-keri release the wallet is built against. This is the only place that names it:
    # moving to another release is a change of this one line, followed by regenerating the vectors.
    cardano-keri = {
      url = "github:lambdasistemi/cardano-keri/46a03df447b1e090c6133e491b3601a626a3dbfe";
      flake = false;
    };

    # The programs of the tutorial package: ckeri and singular as the release publishes them, in the shell of its demo. The same release as above.
    cardano-keri-release.url = "github:lambdasistemi/cardano-keri/46a03df447b1e090c6133e491b3601a626a3dbfe?dir=offchain";
  };

  outputs =
    {
      self,
      nixpkgs,
      bundlers,
      dev-assets,
      cardano-keri,
      cardano-keri-release,
    }:
    let
      linux = "x86_64-linux";
      darwin = "aarch64-darwin";
      pkgsOf = system: import nixpkgs { inherit system; };
      projectOf =
        system:
        import ./nix/project.nix {
          pkgs = pkgsOf system;
          inherit
            self
            cardano-keri
            cardano-keri-release
            ;
        };

      # The checks, apps and documentation of the wallet exist for x86_64-linux only.
      project = projectOf linux;
      pkgs = pkgsOf linux;

      # The release artifacts. The release ones are named by the version of the package; the development ones carry
      # the revision too, so that two builds of one version are not mistaken for each other.
      inherit (project.parts) version commit;
      devVersion = "${version}-${commit}";
      linuxRelease =
        artifactVersion:
        import ./nix/linux-release.nix {
          inherit
            pkgs
            bundlers
            dev-assets
            version
            artifactVersion
            ;
          system = linux;
          package = project.packages.sckw;
        };

      # The tag a pre-release is published under, read as data from the environment of an impure build and accepted only
      # in full shape: its formula names the assets of that release.
      preReleaseTag =
        let
          tag = builtins.getEnv "SCKW_RELEASE_TAG";
          number = "(0|[1-9][0-9]*)";
        in
        if builtins.match "v${number}\\.${number}\\.${number}-rc\\.${number}" tag != null then
          tag
        else
          throw "build darwin-pre-release-artifacts with --impure and SCKW_RELEASE_TAG set to a tag v<X.Y.Z>-rc.<N>";

      darwinProject = projectOf darwin;
      darwinRelease =
        args:
        import ./nix/darwin-release.nix (
          {
            pkgs = pkgsOf darwin;
            inherit dev-assets;
            inherit (darwinProject.parts)
              version
              commit
              sckwNode
              blueprint
              ;
          }
          // args
        );
    in
    {
      packages.${linux} = project.packages // {
        default = project.packages.sckw;
        linux-release-artifacts = linuxRelease version;
        linux-dev-release-artifacts = linuxRelease devVersion;
      };
      apps.${linux} = project.apps;
      checks.${linux} = project.checks;
      devShells.${linux}.default = project.devShell;

      # The program and its release bundles for Apple Silicon, built by the hosted macOS workflow. None of the Linux
      # checks is mirrored here.
      # The development bundle of a pre-release, made for the tag it is published under: its formula names the assets of
      # that release.
      lib.darwinPreReleaseArtifacts =
        releaseTag:
        darwinRelease {
          development = true;
          inherit releaseTag;
        };

      packages.${darwin} = {
        inherit (darwinProject.packages) sckw;
        default = darwinProject.packages.sckw;
        darwin-release-artifacts = darwinRelease { };
        darwin-dev-homebrew-artifacts = darwinRelease { development = true; };
        darwin-pre-release-artifacts = darwinRelease {
          development = true;
          releaseTag = preReleaseTag;
        };
      };
    };
}
