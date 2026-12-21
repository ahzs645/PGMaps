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

The output contains no geometry. Each hit has a historic district, merged BEC unit, natural disturbance sub-unit and count of cell centres. Stock is the whole district and mBEC estimate in hectares. Patches are whole district and sub-unit areas in hectares, in Table 7 order followed by unclassified area. Never add repeated totals on a split block. The old and young fields hold separate published Board observations where available.

`land` reports the selected land record, date, first eligible day and footprint hectares sampled. Its excluded hectares cover only cells inside Map 2. The same four positions in `land.excluded`, `hit.stock.excluded` and `hit.excluded` mean land outside provincial Crown, tree farm licences, woodlot licences and community forest agreements. They refer to three different areas (footprint, unit treed land and unit dated harvest respectively). On an agreements date, `land.parcels` gives the separate archived parcel edition. Only tree farms and a subset of non-provincial land are assessed. Zeros in the other positions mean unchecked. Unresolved ownership stays in the net totals. Add excluded hectares back to the net total to recover gross area. The stock fields `removedOld` and `removedInterior` are nested subsets. An outside or too-small result cannot rule out a boundary overlap.

`disturbance` reports sampled hectares within Map 2. The inventory burn and other areas include their age-supported subsets (`youngBurn` and `youngOther`). Each eligible perimeter year and severity map has its own dates and footprint areas. Never sum overlaps across years or sources. An empty array means there is no eligible source of that kind. A mapped zero cannot rule out a disturbance.

The original `stock` and `patches` stay in the response for comparison. Each hit also has a whole-unit `effects` scenario with its own patches, exclusions, unknown ownership and old/interior amounts. The treed denominator stays fixed. The three `effects.added` entries give net young hectares added by age-supported burns, other age-supported events and remaining high-severity forest burns, in that priority order. Previously harvested cells cannot add area twice. A change to a patch can reclassify other hectares in the same merged patch. Neither result creates a recorded measurement or supports a legal claim by itself.

## Sources and dates

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).

- [Order Map 2](https://catalogue.data.gov.bc.ca/dataset/2c02040c-d7c5-4960-8d04-dea01d6d3e9f) uses the legal plan extent in DataBC. The 1,930 records carry 2004-10-20 legalization, 2009-01-01 GIS change and no reported amendment. Require the day after catalogue creation, 2014-12-12. These dated feature attributes support a boundary reconstruction. They cannot authenticate an original map revision.
- [VRI historical data](https://catalogue.data.gov.bc.ca/dataset/02dba161-fdb7-48ae-a4bb-bd6ef017c36d) rank 1. Use the year end to bound observations and the day after the later of the provincial catalogue resource creation and file modification to start use. The dates are conservative archive cutoffs. They cannot establish when an individual planner received an edition. Earlier annual resources were listed in the same 2020 catalogue batch or later.
- [Tree farm agreements](https://catalogue.data.gov.bc.ca/dataset/7f07f3b5-0bd6-434c-9d44-dfe7a214ffc0), [additions](https://catalogue.data.gov.bc.ca/dataset/cb0fc863-b653-4006-b732-26454af8abe8) and [deletions](https://catalogue.data.gov.bc.ca/dataset/50952511-be70-4660-875c-18f0e4249388), listed in 2014. Reconstruct snapshots as of 2020-01-15 and 2021-01-13, eligible the following day. Require both EFFECTIVE_DATE and WHEN_UPDATED by the snapshot, with retirement exclusive. Process matching file changes from the base agreement onward. Union the results across files. The update stamp is a proxy for an agency record. The current service cannot independently authenticate publication or the original geometry. The current managed licence layer lacks start dates. Earlier woodlots and community forests remain unchecked.
- [ParcelMap BC](https://catalogue.data.gov.bc.ca/dataset/4cf233c2-f020-4f7a-9b87-1923252fbc24) public parcel fabric. The archived ZIPs were last modified 2018-11-12, 2022-04-12 and 2023-08-21. Use them from 2018-11-14, 2022-04-14 and 2023-08-23, the first full days after their respective Internet Archive captures. Only the latest eligible snapshot applies. Exclude active Private, Federal and Municipal or Local Government polygons, with priority over a tree farm overlap. A recorded start or update after the file date disqualifies the parcel. Null dates rely on active status in that snapshot. Retain ambiguous, mixed and unrepresented areas. These partial parcel checks cannot replace missing historical F_OWN editions.
- [Generalized Forest Cover Ownership](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/Forest_Cover_Ownership/) from the BC Ministry of Forests. The frozen F_OWN file was created 2024-12-17. Use it from 2024-12-20, the day after the public ministry file listing and HTTP modification date. It replaces both the tree farm reconstruction and the parcel check. One primary designation per cell prevents double counting but can mask overlapping tenures. Follow the [2024 definitions](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/Forest_Cover_Ownership/archive/Generalized_Forest_Cover_Ownership_Layer.pdf). Codes 40–59 and 80–89 are outside provincial Crown, 72 is tree farm, 77 woodlot and 79 community forest. Keep 78 (First Nations woodland licence) and flag 91 (unknown). The ministry limits the layer to high-level planning. Check legal scope, later changes and the actual boundaries separately.
- [Forest Practices Board, FPB/IRC/235](https://www.bcfpb.ca/release-publications/releases/management-of-biodiversity-in-the-prince-george-timber-supply-area/) appendices 1 and 4, published 2020-12-17. Show the latest published measurements from 2020-12-18. The 2019 old and interior figures and 2018 or 2015 patch shares used different methods. Do not infer a trend or test compliance by subtracting them from the estimates.

| VRI  | Catalogue entry | File modified | First eligible day |
| ---- | --------------- | ------------- | ------------------ |
| 2018 | 2020-01-28      | 2020-02-04    | 2020-02-05         |
| 2019 | 2021-02-08      | 2020-02-19    | 2021-02-09         |
| 2020 | 2022-06-09      | 2021-02-22    | 2022-06-10         |
| 2021 | 2023-06-06      | 2022-06-08    | 2023-06-07         |
| 2022 | 2024-02-27      | 2023-06-03    | 2024-02-28         |
| 2023 | 2025-05-28      | 2024-02-22    | 2025-05-29         |
| 2024 | 2026-05-26      | 2025-05-20    | 2026-05-27         |

### Fire and other disturbances

- [National Burned Area Composite](https://cwfis.cfs.nrcan.gc.ca/downloads/nbac/) from Natural Resources Canada, licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). Use the first full day after each archived public capture. The 2018 fire file is eligible from 2020-02-23, 2019–2021 from 2022-09-14, 2022 from 2024-02-10 and 2023 from 2024-10-30. Individual file names and captures are pinned in sources.py. Clip the matching year's BC records and omit known prescribed fires where identified. A perimeter can include unburned islands or fires of unknown origin. Use it for footprint context only.
- BC Ministry of Forests [2023 historical](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/Burn_Severity_Historic_2023/) and [2024 same-year](https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/Burn_Severity_SameYear_2024/) severity. Images within the grid extend to 2024-09-01 and 2024-09-29 respectively. Use each ZIP from the day after both the listing and HTTP file timestamp, 2025-02-21 and 2025-02-27. Match the fire year and post-fire image bounds. Retain the highest mapped rating per cell within a release. Low and medium ratings are evidence only.
- Annual rank 1 VRI supplies EARLIEST_NONLOGGING_DIST_TYPE and EARLIEST_NONLOGGING_DIST_DATE within the same 20-year age range as harvest. The inventory may omit later events. Codes B and BW are burn records. In the optional scenario those codes and N, NB, NW, NF or NWT add young cells only on forest management land or treed cover with a valid stand age no greater than the elapsed years since disturbance. Other records, including insects, do not establish stand replacement. Age support does not establish cause.
- The scenario also treats high severity on a mapped treed management or forest edge cell as possible stand loss, even where the older inventory still shows old forest. Remove those cells from old forest, add young edges and recalculate the cores. Rebuild whole patches across the grid before applying land exclusions. The scenario can overestimate loss where stands survived. The default keeps the age-based stock and dated harvest method. Neither uses later cutblock outcomes, future release metadata as a proxy for earlier availability, or a current fire service.

## Regenerate

Work in a fresh scratch folder outside the repository. Use Python 3 with NumPy, rasterio, Shapely 2, SciPy and opencv-python-headless. The inventory step needs the GDAL Python bindings with OpenFileGDB and SQLite support. The build used GDAL 3.10.3. Allow 16 GB RAM and process one inventory at a time. Set SCRIPTS to the absolute path of this directory.

1. Download GeoJSON pages of `pub:WHSE_LAND_USE_PLANNING.RMP_PLAN_LEGAL_POLY_SVW` from [DataBC WFS](https://openmaps.gov.bc.ca/geo/pub/wfs) using WFS 2.0, EPSG:3005, sortBy OBJECTID, count 500 and increasing startIndex. Filter STRGC_LAND_RSRCE_PLAN_NAME by the exact PLAN value in grid.py. Save gzip-compressed responses as pg-0.json.gz, pg-500.json.gz and so on. Include OBJECTID, the plan name and legal feature attribute name/value pairs 1 through 6. Save the corresponding array of feature properties including OBJECTID, LEGALIZATION_DATE, GIS_CHANGE_DATE and LAST_AMENDMENT_DATE as geodates.json. Review every date and the source release again if the layer changes.
2. Run the commands below in Bash with GDAL command line tools installed. Verify the archive hashes in sources.py, tenure.py, overlays.py and disturbance.py before replacing any source. Convert curved ownership features to linear geometry before burning the grid. Skipping that step can leave extensive holes. Keep inputs, large intermediates and any cutblock records out of git. Only the compressed pg-history.bin is used by the application.

```sh
set -eo pipefail
python -B "$SCRIPTS/test_maps.py"
python -B "$SCRIPTS/grid.py" .
for suffix in "" _ADDITION _DELETION
do
  curl -fsSG 'https://openmaps.gov.bc.ca/geo/pub/wfs' \
    -d service=WFS -d version=2.0.0 -d request=GetFeature -d count=2500 \
    -d sortBy=OBJECTID -d outputFormat=json --data-urlencode srsName=EPSG:3005 \
    --data-urlencode "typeNames=pub:WHSE_ADMIN_BOUNDARIES.FADM_TFL$suffix" \
    --data-urlencode "CQL_FILTER=BBOX(GEOMETRY,825000,875000,1400000,1375000,'EPSG:3005')" \
    | gzip > "tfl$suffix.json.gz"
done
curl -fLsS 'https://www.for.gov.bc.ca/ftp/HTS/external/!publish/DataCatalogue_FAIB_Data/Forest_Cover_Ownership/Ownership.zip' -o Ownership.zip
unzip -q Ownership.zip -d owner
ogr2ogr -f GPKG -nlt CONVERT_TO_LINEAR -spat 825000 875000 1400000 1375000 \
  -select OWN,DATE_CREATED -lco SPATIAL_INDEX=NO linear.gpkg owner/Ownership.gdb F_OWN
GDAL_CACHEMAX=900 gdal_rasterize -optim RASTER -q -l F_OWN -a OWN -ot Byte \
  -te 825000 875000 1400000 1375000 -tr 25 25 -of GTiff linear.gpkg ownership.tif
python -B "$SCRIPTS/tenure.py" masks
python -B "$SCRIPTS/overlays.py"
for year in {2018..2024}
do
  curl --fail --location "https://pub.data.gov.bc.ca/datasets/02dba161-fdb7-48ae-a4bb-bd6ef017c36d/$year/VEG_COMP_LYR_R1_POLY_$year.gdb.zip" --output "$year.zip"
  sha256sum "$year.zip" > "$year.sha"
  unzip -q "$year.zip" -d "v$year"
  /usr/bin/python3 -B "$SCRIPTS/inventory.py" "$year" "v$year"/*.gdb
  python -B "$SCRIPTS/summarise.py" "$year"
  case "$year" in
    2022) versions="0 23 24" ;;
    2023|2024) versions="24" ;;
    *) versions="0" ;;
  esac
  for last in $versions
  do
    python -B "$SCRIPTS/disturbance.py" "$year" "$last"
  done
  python -B "$SCRIPTS/tenure.py" "$year"
done
python -B "$SCRIPTS/locator.py"
python -B "$SCRIPTS/pack.py"
```

The archive host may be slow or unavailable. You can place verified ZIPs named by their capture timestamp in the scratch folder. The build rejects a changed digest. A later service export filtered by parcel start date cannot recover lost, split or retired parcels.

The binary is a gzip stream with a four-byte little-endian header length, UTF-8 JSON metadata and two equal little-endian uint16 columns. The first stores run lengths by row. The second indexes a dictionary of location and evidence pairs. The loader converts lengths to exclusive end columns in place. Version 3 stores a one-based unit in the low six bits (zero outside) and three land classes at bit offsets 6, 9 and 12. Class 0 is retained, 1–4 follow the exclusions above, and 5 is unresolved. The lookup stores the seven three-bit inventory event categories first, parcel flags in bits 21–23, two severity ratings in bits 24–27 and six annual perimeter flags in bits 28–33. Thirteen windows combine inventories, land and burn severity. Perimeters are gated separately at lookup. The loader checks row lengths, codes, areas and age thresholds.

## Calculation limits

Apply the selected land exclusions only after calculating interior forest and whole patch classes. A licence boundary creates no physical forest edge and does not split a patch. The build reconciles every class and stock against the unfiltered calculation before packing.

The 25 m BC Albers grid assigns a single unit to each cell centre. Narrow slivers may disappear. Missing inventory area and unknown ages are reported separately. Count treed land with the forest management land base flag as a proxy. Derive old forest from the inventory age at the vintage year and the unit's 121 or 141 year threshold, checked against the planner's policy on load. Interior removes a 200 m neighbourhood of mapped young and unaged edges, then keeps connected remnants with a 100 m core. Missing species use the conservative 80 year edge threshold. The screen does not reconstruct the legally defined Crown forest land base or original interior corrections.

For young patches, use only harvest years in the archived map, from the vintage minus 20 through the vintage inclusive. Four-connected components are merged using the five 2005 implementation stages and the order's distance limits. Classify by whole merged size. Count only the original young cells in the reporting unit. Leave printed class gaps and patches reaching the grid edge unclassified. Missing harvest dates and unrecorded disturbances can materially affect either scenario. Compare to Table 7 targets only with independently verified reporting-unit figures in Recorded figures.
