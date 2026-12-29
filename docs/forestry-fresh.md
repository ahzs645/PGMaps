# FRESH harvest lab

Open `/dev/forestry/fresh/` from Forestry tools. Each panel reads a versioned JSON asset through the PGMaps data service when first opened. Changing the area selects a different study. The page replays saved outputs and has no dependency on a Python service or a signed-in storage account.

## Test a complete example

1. Open `/dev/forestry/fresh/?site=quesnel&view=trees&rule=below30&landing=MID`. Check 57 marked peaks out of 103 and 11.44 m³ modelled cut volume. No full truck leaves. Scrub to the end, then move back to the start.
2. Pick a crown. Follow **View crown in LiDAR** to the 9 ha Quesnel search lesson. From that lesson return to the same crown. PGMaps matches metre-cell centres in EPSG:3005 because inventory IDs depend on the area of the run.
3. Choose the northwest landing and open **Terrain**. Inspect a loaded leg and its grade. Returning to the matching replay selects all stems because those are the only runs with terrain results.
4. Open **Research**, filter for `fresh-woodlots` and follow **Open tree replay**. Check for 120 synthetic stems. No matching LiDAR site or ground surface is supplied for this example.
5. Change harvest levels in Quesnel, change a destination in Mill routing and switch areas. Confirm the destination selection resets. In HectaresBC, compare both windows and open an archive record with a preview.

## Where the data come from

The snapshots live in `src/pages/dev-forestry-fresh/data`. They capture the December 2026 review. Each refreshed dataset needs its own source and assumptions. Keep the source terms in [NOTICE.txt](../src/pages/dev-forestry-fresh/NOTICE.txt) with the results.

- **Tree replay** uses the [FHOPS 1.2.1 ground system](https://github.com/UBC-FRESH/fhops/blob/5b7ad285700313ea49eeb16e848b3cbebb8761c1/src/fhops/ground_system.py) and [marking methods](https://github.com/UBC-FRESH/fhops/blob/5b7ad285700313ea49eeb16e848b3cbebb8761c1/sandbox/tree_lab/harvest.py). Each stand has four marking rules and three illustrative landings. The random treatment uses seed 20261030. The form factor is 0.45 and stump height is 0.3 m. Truck capacity is 30 m³. The player interpolates direct travel between recorded events. Retained trees do not impede travel.
- **Quesnel** uses original canopy peaks from the [PGMaps property example](../src/pages/dev-lidar/inventory/property/) on tile 093B096. Seven 0.04 ha cells (H023, H024, H037, H038, H039, H053, H054) provide 103 positions and peak heights. DBH is modelled and species are proxies. The 57 review points in those cells and the hybrid total of 169.48 stems remain separate. The full default 9 ha inventory export includes 1,821 original detections in `fhops/inventory.csv`, with metadata and provenance. The 1,025 review locations stay in their own output. The export is a starting point for a new FHOPS run. Editing an inventory does not recalculate the replays.
- **Prince George** uses the [W1548-24 sample](https://github.com/UBC-FRESH/fresh-woodlots/tree/2da0332e5006b81a16bac3fd3a08586e6cb796d9/treelab_cases/w1548-24) with merchantable heights. Missing scenario tables were reconstructed from the FHOPS control. Compare alternatives within each stand. The two examples use different height inputs.
- **Terrain** uses a Quesnel 1 m elevation grid and three additional all-stem runs, including 36 empty or loaded legs. The model changes travel time along each direct segment. It does not design an accessible skid trail.
- **Crew schedules and mill routing** use separate [TSA 24 and TSA 26 portal inputs](https://github.com/UBC-FRESH/fresh-tsa-portal/tree/e12f6950f47a4488b0617185ddd8c9ea8572bb13). Day counts are aggregates across machines. Quesnel has three schedules. The upstream Prince George solve timed out. The independent replay split 14 landing groups, ran one search iteration per group with seed 42 and replayed the combined assignments with full availability and 1,000 m³ per machine-day. Neither the daily summaries nor the strategic totals have a verified join to these individual trees. The two baseline and 18 single-mill exclusion cases use 40 supply points per area and include proxy destinations. Connecting lines are schematic. These are research scenarios and do not establish actual operations or timber supply.
- **HectaresBC** pairs the [recovered archive](https://github.com/UBC-FRESH/fresh-hectaresbc-data) with 36 layers sampled in each of two 10 × 10 km windows. Keep annual beetle mortality denominators separate and preserve missing cells when refreshing the grids. Original ZIPs come from the public annex. Only the 72 regional samples and searchable index ship with the app. Individual archive terms apply.
- **Research** indexes the 141 repositories reviewed in the [UBC FRESH organization](https://github.com/UBC-FRESH). Relevance categories reflect PGMaps priorities. They do not imply endorsement or project adoption.

## Verification

Run `npm run check:changed`. To verify the example data and the links directly, run `npx vitest run src/pages/dev-forestry-fresh src/pages/dev-lidar/inventory/property/pgmaps-fhops.test.ts src/pages/dev-lidar/workspaceTools.test.ts`. The cross-check regenerates the Quesnel inventory and matches every replay crown by position, height, DBH and species.
