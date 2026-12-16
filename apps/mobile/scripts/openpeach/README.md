# Transit layers in OpenPeach

[View the downtown comparison and the north and south previews](../../../../docs/assets/pgmaps-field/transit-openpeach.pdf).

This optional check mounts Field’s React Native map layers in the iPhone 17 Pro preset of
[Indosaram/openpeach](https://github.com/Indosaram/openpeach). Run it with Bun 1.4.5 from
the PGMaps root after installing the root and mobile dependencies and checking out
`vendor/bcdatamapper`. The npm package named `openpeach` pointed to another project when
this check was written. Use the pinned source checkout.

```sh
export OP="$(mktemp -d)/openpeach"
git clone https://github.com/Indosaram/openpeach.git "$OP"
git -C "$OP" checkout --detach a157ddf3980dee0220a1f85048b8ed4dafd70c30
(cd "$OP" && bun install --ignore-scripts --frozen-lockfile)
bun apps/mobile/scripts/openpeach/check.mjs --render
```

The check reads the city and GTFS feeds through Field’s reader. It exercises the transit
link parser, all 17 guide routes, seven exchanges, stop and bay visibility, simulated
feature presses, route selection, layer visibility and a saved-data round trip. A failed
assertion exits the process. The regular mobile test suite runs independently of Bun.

Use `--render` for Skia diagrams under `apps/mobile/dist/openpeach/`. Compare
`unfiltered.png` and `filtered.png` at zoom 13.75. Only the baseline substitutes all
non-bay stops for the diagram dots. The other frames use the app’s layer output. The
Downtown loop expands at 14 and the complete stop source takes over at 15.

Use `--diagnose` to also print upstream bundler and import errors before the isolated
test. These diagnostics are informational. The pinned simulator lacks native MapLibre
views and some SwiftUI exports. The test adapter captures properties after the real
MapLibre JavaScript converts the styles. The previews omit the basemap and native
route-number placement. Verify line joins, label collisions, gestures and actual tap
targets on an iOS build. The scripts and adapter stay outside the Expo bundle.
