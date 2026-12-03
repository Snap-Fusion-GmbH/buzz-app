#!/usr/bin/env bash
# Build the Snap Fusion Buzz desktop app (Linux AppImage).
#
# Usage: snap-fusion/build-linux.sh [production|staging]   (default: production)
#
# Upstream source plus build settings only:
# - sign-in: the Snap Fusion workspace (Microsoft Entra) of the chosen
#   environment is the sign-in server for its relay, and asks at launch;
# - the signed release's identity (product "Snap Fusion Buzz Foundation",
#   bundle com.snapfusion.buzz.foundation, executable
#   snap-fusion-buzz-foundation), so a production build reads an installed
#   release's data and keyring; staging gets its own identity and data;
# - version X.Y.Z-local, below every released X.Y.Z-snap.N;
# - no updater (BUZZ_UPDATER_* unset), so it never replaces itself; no
#   key-backup service.
#
# The steps mirror upstream's .github/workflows/desktop-build.yml (Linux
# release): pinned, checksum-verified AppImage tools, then scripts/fix-appimage.sh.
# Output: target/release/bundle/appimage/*.AppImage
set -euo pipefail
cd "$(dirname "$0")/.."

PROFILE=${1:-production}
case $PROFILE in
  production)
    # Azure default hostnames until the custom subdomains exist; then change
    # both here (and the workspace sign-in redirect in buzz-infra) and rebuild.
    WORKSPACE=https://buzz-auth.snap-fusion.com
    RELAY_HOST=buzz.snap-fusion.com
    ID=snap-fusion
    # Same as buzz-infra ops/releases/buzz_app/profile.json.
    PRODUCT="Snap Fusion Buzz Foundation"
    IDENTIFIER=com.snapfusion.buzz.foundation
    BINARY=snap-fusion-buzz-foundation
    ;;
  staging)
    WORKSPACE=https://ca-buzz-workspace-stage.icypond-634fc079.northeurope.azurecontainerapps.io
    RELAY_HOST=ca-buzz-relay-stage.icypond-634fc079.northeurope.azurecontainerapps.io
    ID=snap-fusion-staging
    PRODUCT="Snap Fusion Buzz Foundation Staging"
    IDENTIFIER=com.snapfusion.buzz.foundation.staging
    BINARY=snap-fusion-buzz-foundation-staging
    ;;
  *) echo "usage: $0 [production|staging]"; exit 2 ;;
esac
# The version comes from the upstream release tag, as in upstream CI
# (src-tauri/tauri.conf.json at a tag still carries an older number).
TAG=$(git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*')
VERSION=${TAG#v}
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "unexpected tag $TAG"; exit 1; }
VERSION=$VERSION-local

export BUZZ_BUILD_FEDERATED_IDENTITY_CONFIG
BUZZ_BUILD_FEDERATED_IDENTITY_CONFIG=$(cat <<EOF
{"version":1,"id":"$ID","identityOrigin":"$WORKSPACE","communityHosts":["$RELAY_HOST"],"adapterBase":"$WORKSPACE/api/goose","apiBasePath":"/api/goose/","signIn":"at-launch","organization":"Snap Fusion"}
EOF
)
unset BUZZ_UPDATER_PUBLIC_KEY BUZZ_UPDATER_ENDPOINT BUZZ_BUILDERLAB_URL \
  BUZZ_NSEC_BACKUP_SERVICE_URL BUZZ_NSEC_BACKUP_NAMESPACE BUZZ_NSEC_BACKUP_CONSENT

# Pinned AppImage repacking tools (same versions and checksums as upstream CI).
TOOLS=${SNAP_FUSION_TOOLS:-$PWD/target/snap-fusion-tools}
mkdir -p "$TOOLS"
fetch() { # url sha256 destination
  if ! echo "$2  $3" | sha256sum -c --status 2>/dev/null; then
    curl -fsSL -o "$3" "$1"
    echo "$2  $3" | sha256sum -c
  fi
}
fetch https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage \
  ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0 "$TOOLS/appimagetool"
fetch https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64 \
  2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d "$TOOLS/appimage-runtime"
chmod 755 "$TOOLS/appimagetool"
export PATH="$TOOLS:$PATH" APPIMAGETOOL_RUNTIME_FILE="$TOOLS/appimage-runtime"

# shellcheck disable=SC1091
source bin/activate-hermit
pnpm install --frozen-lockfile
CONFIG=$(cat <<EOF
{"version":"$VERSION","productName":"$PRODUCT","mainBinaryName":"$BINARY","identifier":"$IDENTIFIER","bundle":{"createUpdaterArtifacts":false}}
EOF
)
rm -rf target/release/bundle/appimage
pnpm tauri build --ci --no-sign --bundles appimage --config "$CONFIG" -- --locked
shopt -s nullglob
images=(target/release/bundle/appimage/*.AppImage)
test "${#images[@]}" -eq 1
# Upstream's fix-up expects the stock executable name usr/bin/Buzz; run it
# with ours, and stop if its layout check no longer matches.
FIX=$(mktemp)
trap 'rm -f "$FIX"' EXIT
sed -e "s#usr/bin/Buzz#usr/bin/$BINARY#g" -e "s#/Buzz\.bin#/$BINARY.bin#g" \
  -e "s#exec -a \"Buzz\"#exec -a \"$BINARY\"#" scripts/fix-appimage.sh > "$FIX"
grep -q "squashfs-root/usr/bin/$BINARY\"" "$FIX" && grep -q "/$BINARY.bin" "$FIX" || {
  echo "scripts/fix-appimage.sh changed; update the renaming in $0"; exit 1; }
bash "$FIX" "${images[0]}"
echo "Built ${images[0]} ($PROFILE: $IDENTIFIER, $WORKSPACE)"
