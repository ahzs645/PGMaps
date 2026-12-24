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

628 of the 2,370 lines have no flow in the programme (some are a second record of a circuit that has one). They are drawn thin, and their card says so.

## What each zoom adds

The reference draws everything at every zoom. Here every level in adds more (`src/pages/dev-brazil/detail.ts`, and the
filters in `model.ts`):

| Zoom | What comes on |
| --- | --- |
| 2 to 4 | The largest plants in each area, the giants named with their GW, the main corridors, a few assets of each sector |
| 5 | Plants from 5 MW where there is room, every line in full from 6, light along the lines where fire was within 2 km |
| 6 | 500 kV substations, the detections of those fires, the assets' names, plants named from 300 MW |
| 7 | 230 kV substations, line voltages, the energy assets' diamonds, plants of any size where there is room |
| 8 | Highways, the other fires where there is room |
| 9 | Data centres, substation names |
| 10 | The distributors' circuits, 100 kV substations, the lines' names |
| 11 | Everything: every plant, asset and substation, and railways |

Plants and assets are thinned by room, not only by size. `revealZooms` gives each one the zoom at which nothing more
important is within 12 pixels (58 for assets), so a lone small plant shows before a crowded larger one.

Fires, substations, distribution, data centres, highways and railways start on "auto" and load just before they show. A switch
set by hand stays as set at any zoom, and a fuel or sector singled out shows whole at any zoom.

## Watch the day

An addition to what the reference shows; the map under it is unchanged. `?view=story` (and `&scene=3`) tells the day in
six scenes, each moving the clock and the camera. A scene stops when the timeline is used, and jumps to its end under
reduced motion. Closing it brings back the layers as they were.

- `src/pages/dev-brazil/story.ts` holds the scenes. Lines are found by name, and every figure is worked out from the
  snapshot. Each scene has a condition (`holds`); a new day that no longer meets it drops the scene. The tests pin the
  scenes and figures of the current day, so they need a look when the snapshot is rebuilt.
- `daylight.ts` works out the sun's height over the country for the hour. It is also a layer switch, "Day and night".
- Solar farms and dams brighten with **the country's** output from that source. ONS measures the larger
  plants hour by hour, but a day later and not the small ones, and the card says whose output it is. Only plants of 30 MW and more are drawn, the solar farms at 1.5 times their usual radius.
- Rooftop solar has no locations, so it is a figure in the card and never a mark on the map.

A line's card also charts its 48 half-hours, and clicking the chart moves the clock.

**Left out, because the data cannot support it:** what happens when a line fails (no impedances), risk levels (only
four lines ever pass 80% of their rating) and towers or clearances (no tower positions).

## Plants out of service, and fires

Also additions. The idea came from [GeoWatch](https://geowatch.tokens4humanity.com/), a live map of hazards in Brazil and
the United States. Nothing was copied from it: the data comes from ONS and INPE, and the code is ours.

- **Plants out of service.** ONS lists what 241 plants could offer hour by hour. One with 25% or more missing at 23:00
  has a dial round it, filled by the share out, and "88% out" in its label; the card gives the MW. ONS gives no reason, and the card says it may be
  planned maintenance. Where a plant made more than ONS listed as available, what it made counts as available.
- **What each plant made**, 24 hours of it, charted on the card of the larger plants, under a line at their full size.
- **Reservoirs**, for the 60 dams that store water. Run-of-river ones are always about full, so they are left out.
- **Fires.** No pictograms. A line glows along the stretch that had fire within 2 km, and from zoom 9 the glow is as wide
  as that reach is on the ground. INPE's detections, those within about 2 km of each other as one, are small squares,
  like a satellite's hot pixels, paler where there were more. The whole day shows at once: the times are when satellites
  passed, so moving them with the clock would mislead. Only the satellites that place a fire within about a kilometre say
  which line it is near; the weather satellites do not.
- **A line's card** draws the line straight from end to end, lit where the fires were, and steps the map from one stretch
  to the next with its kilometres (`stretchesOf` in `conditions.ts`).
- **Outages and fire**, a list in the panel (`GridDay.tsx`): every plant with 25% or more out, by MW, and every line with
  fire by it, each as the same straight line. A row flies there and opens the card.

The plants' figures are for the day before the map's, the last ONS had measured, and carry that date.

**Left out of what GeoWatch shows:** power cuts by city, civil-defence alerts and river levels. They matter only live,
and this page is one day's snapshot. The utilities' outage maps also have no open licence.

## Sources

| Data | Source | Licence |
| --- | --- | --- |
| Transmission lines | EPE, as compiled by Infraestrutura Brasil | CC BY |
| Line flows | ONS day-ahead programme, as compiled by Infraestrutura Brasil | CC BY |
| Substations, distribution circuits | ANEEL, as compiled by Infraestrutura Brasil | ODbL |
| Power plants | ANEEL SIGA | ODbL |
| Generation, marginal cost | ONS | CC BY |
| Plants' output and availability, reservoirs | ONS | CC BY |
| Fires | INPE, Banco de Dados de Queimadas | Free, with that credit |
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

Then `conditions.mjs`, with the same options, for the plants out of service and the fires. It reads the lines and plants
the first script wrote. Run it after midnight in Brasília (03:00 UTC), when INPE's day is complete.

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
