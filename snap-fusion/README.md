# Snap Fusion build of Buzz

This branch is upstream `block/buzz-app` at a release tag, plus build settings
only. There are no source changes, so taking a new upstream release means
rebasing this folder onto the new tag.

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
- **No updater and no key-backup service.** The app never replaces itself with
  stock Buzz.

## Build (Linux AppImage)

```sh
snap-fusion/build-linux.sh             # production (for colleagues)
snap-fusion/build-linux.sh staging     # staging (testing)
```

Production still uses Azure's default hostnames. When the custom subdomains
exist, change `WORKSPACE` and `RELAY_HOST` in the script, update the
workspace's sign-in redirect in buzz-infra, and rebuild: the hostnames are
built into the app.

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
