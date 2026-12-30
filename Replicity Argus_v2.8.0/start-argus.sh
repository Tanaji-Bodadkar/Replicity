#!/bin/sh
# Starts ARGUS on Linux. Add --foreground to see its messages in the terminal.
# Started from the applications menu there is no terminal: a problem is then shown in a window.
SELF=$(readlink -f -- "$0" 2>/dev/null || printf '%s' "$0")
cd -- "$(dirname -- "$SELF")" || exit 1

show() {
  if command -v zenity >/dev/null 2>&1; then zenity --error --no-markup --title=ARGUS --text="$1"
  elif command -v kdialog >/dev/null 2>&1; then kdialog --title ARGUS --error "$1"
  elif command -v notify-send >/dev/null 2>&1; then notify-send ARGUS "$1"
  fi 2>/dev/null
}

NODE=./.runtime/node/bin/node
[ -x "$NODE" ] || NODE=$(command -v node 2>/dev/null || true)
if [ -z "$NODE" ]; then
  MSG="ARGUS is not set up yet. Open a terminal in $(pwd) and run:  ./setup.sh"
  printf '%s\n' "$MSG" >&2
  [ -t 2 ] || show "$MSG"
  exit 1
fi

if [ -t 2 ]; then exec "$NODE" scripts/launch.js "$@"; fi
MSG=$("$NODE" scripts/launch.js "$@" 2>&1 >/dev/null) && exit 0
printf '%s\n' "$MSG" >&2
show "$MSG"
exit 1
