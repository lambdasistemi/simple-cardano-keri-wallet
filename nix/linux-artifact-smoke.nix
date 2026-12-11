# The smoke of the Linux release artifacts: it unpacks the AppImage, the DEB and the RPM of one artifact directory and
# runs the program of each, requiring what the program says of itself and what each command's help lists.
{
  pkgs,
  dev-assets,
  version,
  commit,
}:
let
  inherit (pkgs) lib;
  harness = dev-assets.lib.mkLinuxArtifactSmoke {
    inherit pkgs;
    system = pkgs.stdenv.hostPlatform.system;
    artifacts = [
      "appimage"
      "deb"
      "rpm"
    ];
  };
in
pkgs.writeShellApplication {
  name = "linux-artifact-smoke";
  text = ''
    if [ "$#" -ne 4 ] || [ "$1" != --artifacts-dir ] || [ "$3" != --artifact-version ]; then
      echo "usage: linux-artifact-smoke --artifacts-dir DIR --artifact-version VERSION" >&2
      exit 2
    fi
    banner="sckw ${version} (commit ${commit})"
    smoke() {
      ${lib.getExe harness} --artifacts-dir "$2" --artifact-version "$4" --executable-name sckw --smoke-args "$5" --usage-grep "$6"
    }
    smoke "$@" --version "$banner"
    smoke "$@" --help "$banner"
    smoke "$@" "balance --help" --koios-url
    smoke "$@" "pay --help" --passphrase-fd
  '';
}
