{
  description = "The simple Cardano KERI wallet";

  inputs = {
    # The same nixpkgs revision cardano-keri builds with, so that Aiken is the same compiler (v1.1.23).
    nixpkgs.url = "github:NixOS/nixpkgs/753cc8a3a87467296ddd1fa93f0cc3e81120ee46";

    # The cardano-keri release the wallet is built against. This is the only place that names it:
    # moving to another release is a change of this one line, followed by regenerating the vectors.
    cardano-keri = {
      url = "github:lambdasistemi/cardano-keri/v0.6.0";
      flake = false;
    };

    # The programs the tutorial page runs: ckeri and singular as the release publishes them, in the shell of its demo. The same release as above.
    cardano-keri-release.url = "github:lambdasistemi/cardano-keri/v0.6.0?dir=offchain";

    # The sckw the tutorial page installs, at the exact commit it states: the check builds this one, so the page and the check name the same program.
    sckw-released.url = "github:lambdasistemi/simple-cardano-keri-wallet/01ed88c0af6090efcfb3e6425c62c939347b5be3";
  };

  outputs =
    {
      self,
      nixpkgs,
      cardano-keri,
      cardano-keri-release,
      sckw-released,
    }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
      project = import ./nix/project.nix {
        inherit
          pkgs
          self
          cardano-keri
          cardano-keri-release
          sckw-released
          ;
      };
    in
    {
      packages.${system} = project.packages // {
        default = project.packages.sckw;
      };
      apps.${system} = project.apps;
      checks.${system} = project.checks;
      devShells.${system}.default = project.devShell;
    };
}
