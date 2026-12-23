# Brazil infrastructure

`/dev/brazil-infrastructure` rebuilds the map of [Infraestrutura Brasil](https://infraestruturabrasil.com.br/mapa/), by
the Daily Journal, from parts PGMaps already had. It plays one day of scheduled power flow along Brazil's transmission
lines, over the country's power plants, substations, distribution circuits, large assets, highways and railways. The
page is in English, and in Portuguese with `?lang=pt`.

The page is `src/pages/DevBrazilInfrastructure.tsx` with `src/pages/dev-brazil/`. Its data is a dated snapshot in
`public/data/brazil-infrastructure/` (about 4.5 MB, 2 MB of it loaded at the start before compression).

## What was reused, and what was missing

| On the reference map | Here | State |
| --- | --- | --- |
| Panel of layers with counts | `LayerTree` groups, as on the forestry and weather pages | Reused |
| Large assets by sector | The same groups, one row a sector | Reused |
| Satellite or dark ground | `SatelliteImagery` and the Base map group | Reused |
| 48 half-hours with a play button | `MapTimeline`, as in the corridor's simulation | Reused, with the day's GW as bars |
| Hover text and cards | GeoToolkit's map layers, `ResponsiveFeatureDetail`, `MobileFeatureCard` | Reused |
| Search | `search-combobox` | Reused |
| Plant filter and line colours | `FilterChipGroup`, `SegmentedControl`, `MapKey` | Reused |
| View and selection in the link | `useMapViewUrlState` and `?f=` | Reused |
| English and Portuguese | Trace's `language.ts` | Reused; the reference has Portuguese only |
| Line width and colour from the hour's MW | `FlowState` over `syncFeatureState` | **New**: PGMaps had no layer repainted by feature state over time |
| Dashes travelling with the power | `FlowDashes` | **New**: PGMaps had no moving line |
| Diamonds for the assets | `AssetDiamonds` | **New** |
| Highways and railways lit in the basemap | `BasemapWay` | **New** |
| Generation by source | `ShareBars` | Added |

The new parts are in `GridEffects.tsx`. If a second page wants moving lines (water in pipes, buses on routes),
`FlowState` and `FlowDashes` are the ones to move to GeoToolkit. Trace gave the page its two languages and the corridor
its timeline. The corridor's 3D towers and wires were not used: there is no tower data for the country, and the
reference map is flat.

## What is different

- **Large assets and data centres are ours.** The reference's [terms](https://infraestruturabrasil.com.br/sobre/) forbid
  copying those two databases without written permission from the Daily Journal (oi@dailyjournal.com.br), so none of
  their records are here. Ours are chosen by rules from open registers.

  | | Reference | Here | From |
  | --- | --- | --- | --- |
  | Energy | 27 | 33 | ANEEL |
  | Oil and gas | 30 | 47 | ANP |
  | Mining | 29 | 9 | Wikidata |
  | Agribusiness | 21 | 21 | ANP and Wikidata |
  | Industry | 31 | 12 | ANP and Wikidata |
  | Logistics | 22 | 21 | Wikidata |
  | Data centres | 176 | 31 | OpenStreetMap |

  Mines, factories and data centres are far from complete. The data centres have no power figures. The reference's
  written profile of each asset has no equivalent.
- **Platforms may not be producing yet.** ANP registers a platform before it starts (P-80, P-82 and P-83, for
  example). Its card says so.
- **The price is another one.** The reference shows the settlement price (PLD), whose publisher, CCEE, refuses
  automated reads. This page shows ONS's marginal cost for the Southeast and calls it that.
- **Thermal generation is about 2 GW higher.** The reference reads it from another ONS file. Totals are within about 2%.
- **Railways show from zoom 11.** The reference shows them from zoom 8, but CARTO's tiles have none before 11.
- **The day does not change.** The reference updates daily. This is the programme of 23 December 2026.
- **Only the map was rebuilt.** The reference's pages on the grid, plants, data centres and states were not.

668 of the 2,370 lines have no flow in the programme. They are drawn thin, and their card says so.

## Sources

| Data | Source | Licence |
| --- | --- | --- |
| Transmission lines | EPE, as compiled by Infraestrutura Brasil | CC BY |
| Line flows | ONS day-ahead programme, as compiled by Infraestrutura Brasil | CC BY |
| Substations, distribution circuits | ANEEL, as compiled by Infraestrutura Brasil | ODbL |
| Power plants | ANEEL SIGA | ODbL |
| Generation, marginal cost | ONS | CC BY |
| Refineries, platforms, LNG, ethanol, fields | ANP | Open data |
| Ports, airports, mines, factories | Wikidata | CC0 |
| Data centres | OpenStreetMap | ODbL |
| Municipalities and states | IBGE | Open data |

The first three rows come through the reference site because EPE's own server could not be reached when this was built.
The site offers them under those licences and asks for the credit "Infraestrutura Brasil, do Daily Journal" with a
link, which the page gives. Reading them from EPE and ANEEL directly would remove that dependency.

## Update the snapshot

```bash
node scripts/brazil-infrastructure/build.mjs --date 2026-12-23 --cache tmp/brazil-infrastructure
```

`--date` is the day of ONS's programme. The lines' flows are whatever day the reference site holds, so use today's date.
The cache keeps the downloads; use an empty folder for a new day. Then run
`npx vitest run src/pages/dev-brazil`, which checks the snapshot: positions in Brazil, unique ids, a flow row for each
line that names one, and 48 plausible half-hours.

## What would bring it closer

1. Ask the Daily Journal for permission to show its assets and data centres. This closes the largest gap.
2. Build the snapshot daily, as the reference does.
3. Add the federal railway network from ANTT, so railways show from afar.
4. Read lines and substations from EPE and ANEEL directly.
5. Add pages by state and by plant, from data already in the snapshot.
