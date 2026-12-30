#!/bin/sh
# Sets ARGUS up on Linux. Run it once after extracting the ZIP, and again after an update:
#   ./setup.sh
# Options: --yes  --no-shortcut  --dev  --force  --uninstall   (explained in README.md)
# Everything is kept inside this folder. Missing system packages are installed only after asking.
set -eu
CDPATH= cd -- "$(dirname -- "$0")"
ROOT=$(pwd)
RT="$ROOT/.runtime" # private copy of Node.js; the only folder this script deletes from

say() { printf '%s\n' "$*"; }
die() {
  printf '\nERROR: %s\n' "$1" >&2
  shift
  for line in "$@"; do printf '       %s\n' "$line" >&2; done
  exit 1
}
# Deletes one entry of .runtime. ":?" stops the script if a name is ever empty.
clean() { rm -rf -- "${RT:?}/${1:?}"; }
download() { # address, file
  if command -v curl >/dev/null 2>&1; then curl -fL --retry 3 --connect-timeout 20 --speed-limit 1000 --speed-time 60 --progress-bar -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then wget -T 60 -O "$2" "$1"
  else die "Neither curl nor wget is installed." "Install one of them with your package manager, then run ./setup.sh again."
  fi
}

[ "$(uname -s)" = Linux ] || die "This script is for Linux. On Windows, double-click setup.bat."
if [ ! -f scripts/setup.js ] || [ ! -f scripts/node-runtime.txt ]; then
  die "Files are missing next to setup.sh." "Extract the whole ZIP file and run setup.sh in the extracted folder."
fi
if [ "$(id -u)" = 0 ] && [ -n "${SUDO_USER:-}" ]; then
  die "Please run setup without sudo:  ./setup.sh" "It asks for your password itself if a system package is needed."
fi
case "$(uname -m)" in
  x86_64 | amd64) ARCH=linux-x64 ;;
  aarch64 | arm64) ARCH=linux-arm64 ;;
  *) die "ARGUS needs a 64-bit computer (x86_64 or arm64), not $(uname -m)." ;;
esac
VERSION=$(sed -n 's/^version //p' scripts/node-runtime.txt | tr -d '\r')

if [ "${ARGUS_USE_SYSTEM_NODE:-}" = 1 ]; then
  NODE=$(command -v node) || die "ARGUS_USE_SYSTEM_NODE is set, but node was not found."
  "$NODE" -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' || die "ARGUS needs Node.js 20 or newer; found $("$NODE" --version)."
else
  NODE="$RT/node/bin/node"
  if [ "$("$NODE" --version 2>/dev/null || true)" != "v$VERSION" ]; then
    NAME="node-v$VERSION-$ARCH"
    URL="https://nodejs.org/dist/v$VERSION/$NAME.tar.gz"
    WANT=$(sed -n "s/^$ARCH //p" scripts/node-runtime.txt | tr -d '\r')
    say "Downloading Node.js $VERSION (about 55 MB) ..."
    clean tmp
    mkdir -p "$RT/tmp" || die "This folder cannot be written to: $ROOT" "Move the ARGUS folder into your home folder and run ./setup.sh there."
    download "$URL" "$RT/tmp/node.tar.gz" || die "The download failed: $URL" "Check the internet connection and run ./setup.sh again."
    HAVE=$(sha256sum "$RT/tmp/node.tar.gz" | cut -d' ' -f1)
    [ "$HAVE" = "$WANT" ] || die "The downloaded Node.js file is damaged (wrong checksum)." "Run ./setup.sh again."
    # Only node and npm, without the symbolic links in bin/: those do not work on every drive.
    tar -xzf "$RT/tmp/node.tar.gz" -C "$RT/tmp" --no-same-owner "$NAME/bin/node" "$NAME/lib/node_modules/npm" "$NAME/LICENSE" ||
      die "Node.js could not be unpacked in $RT" "Check the free space on this drive."
    clean node
    mv "$RT/tmp/$NAME" "$RT/node"
    clean tmp
    "$NODE" --version >/dev/null 2>&1 || die "Programs cannot run from this folder, or this Linux version is too old (glibc 2.28 or newer is needed)." \
      "If ARGUS is on a USB or network drive, move it to your home folder and run ./setup.sh again."
  fi
fi
chmod +x setup.sh start-argus.sh 2>/dev/null || true

"$NODE" scripts/setup.js "$@"
case " $* " in
  *" --uninstall "*) rm -rf -- "${RT:?}" ;;
esac
