# Buzz's own copy of the BootLoops toolkit, apart from any clone the user
# keeps. The Claude plugin runs it as `bash -c` (see `toolkit.ts`), each time
# with one of these steps:
#
#   install REVISION   clones the toolkit at REVISION from
#                      BUZZ_BOOTLOOPS_SOURCE (default: the public repository),
#                      unless it is already installed
#   check              runs the self-tests of what the gates use, on the copy
#                      in use or the one BUZZ_BOOTLOOPS_REVISION names
#   use REVISION       makes an installed revision the one in use
#   path               prints the folder of the copy in use
#   lint FILE          the mpmath dps linter on one Python file
#   claims FOLDER      emitall on FOLDER/claims.emitall.json, if there is one
#   index              the package index
#   guide PACKAGE      a package's guide
#   battery PACKAGE    the command that runs a package's battery
#   turnstile-status   the shared machine's job admission state (Linux only)
set -eu

if [ "$(uname)" = Darwin ]; then
  dir="$HOME/Library/Application Support/Buzz/bootloops"
else
  dir="${XDG_DATA_HOME:-$HOME/.local/share}/buzz/bootloops"
fi
source="${BUZZ_BOOTLOOPS_SOURCE:-https://github.com/BootLoops-ai/bootloops.git}"

# Revisions name folders, so only full commit hashes: no `..` or `/` escapes.
valid() {
  case "$1" in "" | *[!0-9a-f]*) return 1 ;; esac
  [ "${#1}" = 40 ]
}
# Package names name folders too.
package() {
  case "$1" in
  "" | [!a-z]* | *[!a-z0-9-]*)
    echo "Unknown package: $1" >&2
    exit 2
    ;;
  esac
}
# A revision is installed once its checkout is complete; the marker lives in
# its git folder, so the toolkit's own files stay as the revision has them.
installed() { [ -f "$dir/$1/.git/buzz-installed" ]; }
toolkit() {
  version="${BUZZ_BOOTLOOPS_REVISION:-$(cat "$dir/current" 2>/dev/null || true)}"
  # 127, as for a missing program: the plugin reads it as "not installed".
  { valid "$version" && installed "$version"; } ||
    { echo "The BootLoops toolkit is not installed" >&2; exit 127; }
  printf '%s\n' "$dir/$version"
}

command="${1:-}"
[ "$#" -gt 0 ] && shift
case "$command" in
install)
  revision="${1:-}"
  valid "$revision" || { echo "Invalid revision" >&2; exit 2; }
  if installed "$revision"; then
    echo "BootLoops $revision is already installed."
    exit 0
  fi
  mkdir -p "$dir"
  # Each install clones into its own folder, so two Buzz builds installing at
  # once do not write over each other, and a stopped one leaves nothing.
  part="$dir/.part.$$"
  trap 'rm -rf "$part"' EXIT
  trap 'exit 143' INT TERM
  git clone --quiet --no-checkout --filter=blob:none "$source" "$part"
  git -C "$part" -c advice.detachedHead=false checkout --quiet --detach "$revision"
  [ "$(git -C "$part" rev-parse HEAD)" = "$revision" ] ||
    { echo "The clone is not at $revision" >&2; exit 1; }
  : >"$part/.git/buzz-installed"
  # An earlier install stopped before its marker is replaced whole.
  rm -rf "${dir:?}/$revision"
  mv "$part" "$dir/$revision"
  ;;
check)
  root=$(toolkit)
  cd "$root"
  python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' ||
    { echo "BootLoops needs Python 3.10 or newer as python3" >&2; exit 1; }
  python3 tools/baller/baller/dps_lint.py --selftest >/dev/null
  (cd tools/emitall && python3 battery.py --selftest >/dev/null)
  echo "BootLoops gate tools pass their self-tests."
  ;;
use)
  revision="${1:-}"
  valid "$revision" || { echo "Invalid revision" >&2; exit 2; }
  mkdir -p "$dir"
  # One switch at a time across Buzz builds, so none prunes the revision
  # another just switched to; the lock ends with this process.
  exec 9>>"$dir/.lock"
  if command -v flock >/dev/null; then
    flock 9
  else # macOS has no flock(1)
    perl -MFcntl=:flock -e 'open(my $lock, ">&=9") or die "$!\n";
      flock($lock, LOCK_EX) or die "$!\n"'
  fi
  installed "$revision" ||
    { echo "BootLoops $revision is not installed" >&2; exit 1; }
  previous=$(cat "$dir/current" 2>/dev/null || true)
  printf %s "$revision" >"$dir/current.$$"
  mv -f "$dir/current.$$" "$dir/current"
  # Keep the revision in use and the one before it, which running sessions
  # may still name; remove the rest.
  for folder in "$dir"/*/; do
    folder=$(basename "$folder")
    [ "$folder" = "$revision" ] || [ "$folder" = "$previous" ] ||
      rm -rf "${dir:?}/$folder"
  done
  ;;
path)
  toolkit
  ;;
lint)
  root=$(toolkit)
  exec python3 "$root/tools/baller/baller/dps_lint.py" "$1"
  ;;
claims)
  root=$(toolkit)
  spec="$1/claims.emitall.json"
  [ -f "$spec" ] || { echo "No claims spec"; exit 0; }
  cd "$1"
  exec python3 "$root/tools/emitall/run.py" "$spec" --quiet
  ;;
index)
  root=$(toolkit)
  exec cat "$root/tools/README.md"
  ;;
guide)
  root=$(toolkit)
  package "${1:-}"
  for folder in "$root/tools/$1" "$root/ops/$1"; do
    for name in GUIDE.md README.md; do
      [ -f "$folder/$name" ] && exec cat "$folder/$name"
    done
  done
  echo "Unknown package: $1" >&2
  exit 2
  ;;
battery)
  root=$(toolkit)
  package "${1:-}"
  exec python3 - "$root" "$1" <<'EOF'
import json, os, shlex, sys
root, name = sys.argv[1], sys.argv[2]
with open(os.path.join(root, "tools", "BATTERIES.json"), encoding="utf-8") as file:
    entry = json.load(file).get(name)
if entry is None:
    sys.exit(f"Unknown package: {name}")
cwd = root if entry["cwd"] == "root" else os.path.join(root, "tools", name)
print(f"cd {shlex.quote(cwd)} && {entry['cmd']}")
EOF
  ;;
turnstile-status)
  root=$(toolkit)
  exec bash "$root/ops/turnstile/turnstile_status.sh"
  ;;
*)
  echo "Unknown command: $command" >&2
  exit 2
  ;;
esac
