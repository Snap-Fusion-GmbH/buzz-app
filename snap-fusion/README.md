# Snap Fusion build of Buzz

This branch is upstream `block/buzz-app` at a release tag, plus build settings
and one small source patch (below). Taking a new upstream release means
rebasing these commits onto the new tag; buzz-infra's **Sync Buzz App**
workflow does that automatically for each stable upstream release.

## Source patch

`src/features/updates/updates.ts`: the signed releases check their update
feed every 5 minutes (upstream: hourly) and again when the window regains
focus (at most once a minute), so a published release shows its **Update**
button within minutes. If a rebase conflicts here, keep upstream's code and
reapply these two changes.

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
snap-fusion/build-linux.sh             # production (for colleagues)
snap-fusion/build-linux.sh staging     # staging (testing)
```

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
