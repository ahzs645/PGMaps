# Prince George historical landscape

The planner reads a static, local map of order units and whole-unit statistics. It never projects today's inventory backwards. These estimates support screening only. Confirm the actual dated operating map, tenure, exclusions, reserves, corrections, corridors, disturbance records and decision file before relying on a comparison.

## Replay a private set of events

From the repository root, run the following command with your own files outside the repository.

```sh
node_modules/.bin/tsx scripts/block-history/replay.ts /private/events.geojson > /private/results.jsonl
```

Use a GeoJSON FeatureCollection with one feature per event. Geometry must be a valid EPSG:4326 Polygon or MultiPolygon with closed rings, or null if unknown. Supply the shape documented for that event. The properties are shown below.

```json
{
  "block": "Example block",
  "phase": "planning",
  "date": "2024-04-02",
  "eventSource": "Public review opened, project record",
  "footprint": { "source": "Proposed map, revision 1", "available": "2024-04-01" }
}
```

The allowed phases are planning, application, approval, start, end and reporting. Unknown date, eventSource or footprint values must be explicit nulls. A scheduled harvest day cannot establish the date of design. A public review opening is a planning milestone. Permit issue is a separate milestone from a signed approval. Use the eventSource field to distinguish them. Validate the source, identity and revision externally. The runner withholds incomplete records and footprints dated after the event. In the interactive planner a user can also preview a location before adding an event-specific map reference.

The output contains no geometry. Each hit has a historic district, merged BEC unit, natural disturbance sub-unit and count of cell centres. Stock is the whole district and mBEC estimate in hectares. Patches are whole district and sub-unit areas in hectares, in Table 7 order followed by unclassified area. Never add repeated totals on a split block. The old and young fields hold separate published Board observations where available. An outside or too-small result cannot rule out a boundary overlap.

## Sources and dates

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

- [Order Map 2](https://catalogue.data.gov.bc.ca/dataset/2c02040c-d7c5-4960-8d04-dea01d6d3e9f) uses the legal plan extent in DataBC. The 1,930 records carry 2004-10-20 legalization, 2009-01-01 GIS change and no reported amendment. Require the day after catalogue creation, 2014-12-12. These dated feature attributes support a boundary reconstruction. They cannot authenticate an original map revision.
- [VRI historical data](https://catalogue.data.gov.bc.ca/dataset/02dba161-fdb7-48ae-a4bb-bd6ef017c36d) rank 1, editions 2019 and 2022. Bound observations at year end and require the first full day after the provincial catalogue resource was created. The 2019 resource `90149293-753e-4665-96fc-5c2ef42b1a09` was listed 2021-02-08, the 2022 resource `a4e8da99-eabf-4ad1-979d-c121cb803b53` on 2024-02-27. The archive files carry earlier HTTP modification dates, 2020-02-19 and 2023-06-03. File timestamps alone cannot establish public availability. The dates are conservative eligibility cutoffs. Only these two editions are bundled. Other editions and intervening changes may exist.
- [Forest Practices Board, FPB/IRC/235](https://www.bcfpb.ca/release-publications/releases/management-of-biodiversity-in-the-prince-george-timber-supply-area/) appendices 1 and 4, published 2020-12-17. Show the latest published measurements from 2020-12-18. The 2019 old and interior figures and 2018 or 2015 patch shares used different methods. Do not infer a trend or test compliance by subtracting them from the estimates.

## Regenerate

Work in a fresh scratch folder outside the repository. Use Python 3 with NumPy, rasterio, Shapely 2, SciPy and opencv-python-headless. The inventory step needs the GDAL Python bindings with OpenFileGDB and SQLite support. The build used GDAL 3.10.3. Allow 16 GB RAM and process one inventory at a time. Set SCRIPTS to the absolute path of this directory.

1. Download GeoJSON pages of `pub:WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW` from [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/wfs) using WFS 2.0, EPSG:3005, sortBy OBJECTID, count 500 and increasing startIndex. Filter STRGC_LAND_RSRCE_PLAN_NAME by the exact PLAN value in grid.py. Save gzip-compressed responses as pg-0.json.gz, pg-500.json.gz and so on. Include OBJECTID, the plan name and legal feature attribute name/value pairs 1 through 6. Save the corresponding array of feature properties including OBJECTID, LEGALIZATION_DATE, GIS_CHANGE_DATE and LAST_AMENDMENT_DATE as geodates.json. Review every date and the source release again if the layer changes.
2. Run the commands below. Keep inputs, large intermediates and any cutblock records out of git. Only the compressed pg-history.bin is used by the application.

```sh
python -B "$SCRIPTS/test_maps.py"
python -B "$SCRIPTS/grid.py" .
for year in 2019 2022
do
  curl --fail --location "https://pub.data.gov.bc.ca/datasets/02dba161-fdb7-48ae-a4bb-bd6ef017c36d/$year/VEG_COMP_LYR_R1_POLY_$year.gdb.zip" --output "$year.zip"
  sha256sum "$year.zip" > "$year.sha"
  unzip -q "$year.zip" -d "v$year"
  /usr/bin/python3 -B "$SCRIPTS/inventory.py" "$year" "v$year"/*.gdb
  python -B "$SCRIPTS/summarise.py" "$year"
done
python -B "$SCRIPTS/pack.py"
```

The binary is a gzip stream with a four-byte little-endian header length, UTF-8 JSON metadata and little-endian uint16 pairs of exclusive end column and one-based unit code per row. Zero is outside. The loader checks row lengths, codes, areas and age thresholds.

## Calculation limits

The 25 m BC Albers grid assigns a single unit to each cell centre. Narrow slivers may disappear. Missing inventory area and unknown ages are reported separately. Count treed land with the forest management land base flag as a proxy. Derive old forest from the inventory age at the vintage year and the unit's 121 or 141 year threshold, checked against the planner's policy on load. Interior removes a 200 m neighbourhood of mapped young and unaged edges, then keeps connected remnants with a 100 m core. Missing species use the conservative 80 year edge threshold. The screen does not reconstruct the legally defined Crown forest land base or original interior corrections.

For young patches, use only harvest years in the archived map, from the vintage minus 20 through the vintage inclusive. Four-connected components are merged using the five 2005 implementation stages and the order's distance limits. Classify by whole merged size. Count only the original young cells in the reporting unit. Leave printed class gaps and patches reaching the grid edge unclassified. Missing harvest dates, wildfire and other unrecorded disturbances can materially affect the result. Treat these as dated-harvest estimates. Compare to Table 7 targets only with independently verified reporting-unit figures in Recorded figures.
