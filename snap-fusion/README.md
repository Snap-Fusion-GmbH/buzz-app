# Snap Fusion build of Buzz

This branch is upstream `block/buzz-app` at a release tag, plus build settings
and one small source patch (below). A new upstream release is merged into this
branch (`chore: sync upstream vX.Y.Z into fork`) with buzz-infra's
`python -m ops.releases.buzz_app.sync --apply`, which also pins the candidate.

## Source patch

Kept tiny so upstream merges stay clean:

- `src/features/updates/updates.ts` takes an optional polling interval. The
  desktop passes five minutes and the upstream default stays hourly.
- `src/app/services.ts`: starts `snapFusionFocusCheck.ts`, which checks again
  when the window regains focus (at most once a minute) using upstream’s
  `checkInBackground` method.

A published release therefore shows its **Update** button within minutes. If
a merge conflicts, keep upstream's code and reapply the lines marked
`Snap Fusion`.

## What the settings do

- **Microsoft sign-in.** The Snap Fusion workspace of the chosen environment
  (`ca-buzz-workspace-prod` or `ca-buzz-workspace-stage`, see buzz-infra
  `docs/buzz-app-sign-in.md`) is the sign-in server for that environment's
  relay, with `signIn: "at-launch"`. Its
  browser sign-in goes through Microsoft Entra. Linking the device's Buzz key
  enrolls the key, and the workspace then keeps it a relay member while the
  person stays in R&D.
- **Product name "Snap Fusion Buzz Foundation".** This avoids colliding with a stock
  "Buzz Foundation" and with the managed 0.6.x "Snap Fusion Buzz" package.
- **Own update feed, no key-backup service.** Local builds from this script have
  no updater. The signed releases from buzz-infra update only from Snap Fusion's
  own signed feed, never from stock Buzz.

## Build (Linux AppImage)

```sh
snap-fusion/build-linux.sh             # production
snap-fusion/build-linux.sh staging     # staging
```

Use it to test a change before release. A production build has the signed
release's identity (bundle `com.snapfusion.buzz.foundation`, executable
`snap-fusion-buzz-foundation`), so it opens an installed release's workspace,
key and agents. Only one of them runs at a time: quit the installed app before
starting the AppImage. Each launch also claims `buzz://` links; starting the
installed app again takes them back. Its version is `X.Y.Z-local`, below every
release, and it has no updater. A staging build has its own identity
(`com.snapfusion.buzz.foundation.staging`) and data.

Colleagues install the signed releases from buzz-infra, not these builds.

Production uses `buzz-auth.snap-fusion.com` (sign-in workspace) and
`buzz.snap-fusion.com` (relay). The hostnames are built into the app; the
signed releases take them from buzz-infra `ops/releases/buzz_app/profile.json`.

This needs upstream's Linux build packages (see
`.github/workflows/desktop-build.yml`). Hermit (`bin/`) provides node, pnpm and
Rust. The script downloads the pinned AppImage tools and checks their
checksums.

## Caveats

- Upstream hardcodes Buzz's keyring entries. This build and a stock Buzz 1.0.x
  on the same computer therefore share one Nostr key and one sign-in store,
  and signing out in either one affects both. Install only one of them.
- Because the workspace takes the "Builderlab" slot, the public Builderlab
  account features (key backup, hosted communities, Apps) are reduced.
  Public communities still work.
