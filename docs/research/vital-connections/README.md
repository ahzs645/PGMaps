# Vital Connections: PGMaps public-data previews

Independent public-data previews for the Pacific Institute for Climate Solutions’ [Vital Connections: Linear Critical Infrastructure and Climate Risk in B.C.](https://climatesolutions.ca/vital-connections-infrastructure-risks/). The [public PDF](https://climatesolutions.ca/wp-content/uploads/2026/02/CI_Report_Digital_FINAL.pdf) has 87 pages and SHA-256 `b9ef4b2fdb9e5e1a66e5ddd003d80353f4207a9c7f9f77d792438602bd67801e`. The repository includes neither the report PDF nor extracted artwork. These are independent previews, not publisher-reviewed reproductions.

## What runs

| PGMaps project | Report figure | Data checked |
| --- | --- | --- |
| `/projects/vital-connections-flood` | 4; context for 3 | Three 2021 flood assessment footprints at the source URL, plus separately dated infrastructure context around Merritt. |
| `/projects/vital-connections-roads` | 6 | 665 segments from the 2018 federal road archive near Merritt: 627 paved and 38 unpaved. |
| `/projects/vital-connections-rail` | 9 | 3,943 clipped Lower Mainland track segments and 43 public port/terminal points. Track operating status is unverified. |
| `/projects/vital-connections-ferry` | 10 | 56 historical federal ferry segments and 104 public ferry-terminal points; not a route or sailing count. |
| `/projects/vital-connections-pipelines` | 13 | 25 clipped permit-centreline features around Merritt. Permits do not establish operating status. |
| `/projects/vital-connections-transmission` | 14 | 50 clipped public transmission features in the Fraser Valley. No voltage or generation units. |
| `/projects/vital-connections-closures-2021` | 3 follow-on | Ten timestamped historical reports with separately matched DriveBC reference points; not original closure reaches. |
| `/projects/vital-connections-road-recovery` | 8 | Eleven Ministry transportation districts, joined to the five displayed classes by name; no inferred numeric ratios. |

`map-inventory.csv` covers all ten geographic figures. Figure 1 is an illustration and Figure 2 a dependency schematic, not GIS layers. The closure snapshot is a new reconstruction, not Figure 3's original red linework. Figure 8's **displayed classes** have been transcribed, but the numeric district ratios and class thresholds are not known. Some figures still need the original dataset vintages or layers to reproduce exactly.

### Historical evidence

- The [Ministry update](https://docs.openinfo.gov.bc.ca/Response_Package_TRA-2021-15246.pdf#page=59) and [Provincial Emergency Coordination Centre report](https://docs.openinfo.gov.bc.ca/Response_Package_AGR-2021-15221.pdf#page=100) both anchor the closure snapshot at November 18, 2021, 15:00 Pacific standard time (23:00 UTC). The public [Historical DriveBC catalogue](https://catalogue.data.gov.bc.ca/dataset/historical-drivebc-events) [2021 resource](https://catalogue.data.gov.bc.ca/dataset/cdf6ab31-fa03-479a-b6e0-f9a0c71edf91/resource/f5b630b6-e1d3-4368-973a-248c3ca26175/download/drivebc_events_hist_2021.csv) supplies matching archive IDs and location cues from the latest archived write at or before the snapshot. This is not a complete event census. It keeps six closed, two restricted, one conflicting and one uncertain report separate. Highway 7's status differs across accounts; a Princeton–Hedley incident was shown as cleared in the archive a day earlier. Neither is counted as a confirmed full closure. The point locations do not identify the entire reach, and where labels or reaches differ, note and source references preserve that difference. `source-reconciliation.csv` contains the ten-row audit. Raw government disclosure PDFs and the full historical CSV are not redistributed. See [timeline notes](timeline-notes.md) for later or earlier observations that do not change the snapshot classifications.
- [PICS Figure 8](https://climatesolutions.ca/wp-content/uploads/2026/02/CI_Report_Digital_FINAL.pdf#page=36) uses B.C. **transportation districts**, despite the caption saying regional district. All 11 names match the [provincial MOT district dataset](https://open.canada.ca/data/en/dataset/ee6102a7-dd95-4746-aeca-874e717f238a). The GeoJSON uses the current boundaries simplified by 750 m in BC Albers before WGS84 export. The five ordered swatches are a visual transcription, not numeric ratios or tested cutoffs. The intermediate two labels are editorial descriptions of their ordering. Exact report boundary vintage, numeric estimates, and uncertainty remain unverified. See `figure-8-category-crosswalk.csv`.
- Ferry terminals and ports now explicitly use the story renderer's point-layer styling.

The original archive and snapshot source digests are recorded in `historical-source-hashes.txt`.

## Data calls and limitations

- Roads and ferry lines: Statistics Canada [National Road Network](https://open.canada.ca/data/en/dataset/3d282116-e556-400c-9306-ca1a3cada77f), B.C. release 14.0 (2018 ZIP vintage). The Merritt road layer clips `ROADSEG` to west −120.838, south 50.086, east −120.742, north 50.132 in WGS84 using GDAL; the `PAVSTATUS` field supplies both classes. The ferry project uses `FERRYSEG`; this older archive cannot establish current routes. Feature IDs use the source GeoPackage row ID with a layer prefix, and retain the federal NID separately because a NID can recur. The older ZIP preview used [provincial DRA lines](https://catalogue.data.gov.bc.ca/dataset/digital-road-atlas-dra-master-partially-attributed-roads), which are listed as access-only. No DRA geometry from that source is distributed here.
- Rail and power: [Railway Track Line](https://catalogue.data.gov.bc.ca/dataset/4ff93cda-9f58-4055-a372-98c22d04a9f8) and [BC Transmission Lines](https://catalogue.data.gov.bc.ca/dataset/384d551b-dee1-4df8-8148-b3fcf865096a) via the [GeoBC base mapping service](https://delivery.maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_basemapping/MapServer/layers), layers 44 and 77. Rail box −123.35, 49.06, −122.5, 49.33; power box −122.6, 49, −121.8, 49.55. API results were 3,956 rail and 55 transmission features before clipping.
- Ports and ferry terminals: [BC Ports and Terminals](https://open.canada.ca/data/en/dataset/5f3c273a-7a0d-4b5f-8059-b34cc3f116c7) and [Ferry Terminals](https://open.canada.ca/data/en/dataset/e2fc326f-847d-48a2-8b41-1b11f9941814). GeoBC WFS returned 184 and 104 points respectively; 43 port/terminal points remain within the rail box. Only identifiers, names and coordinates are retained. This is not a verified route-to-terminal or port-to-rail join.
- Pipeline permits: [BCER catalogue](https://open.canada.ca/data/en/dataset/ecf567ea-4901-4f51-a5b0-35959ca96c47), WFS `pub:WHSE_MINERAL_TENURE.OG_PIPELINE_SEGMENT_PERMIT_SP`, bbox −120.88, 50.03, −120.72, 50.18. This is not the report's major operating-pipeline selection.
- Flood: The [public flood assessment service](https://services1.arcgis.com/xeMpV7tU1t4KD3Ei/ArcGIS/rest/services/CSM_2021_Flood_Extent_Boundary/FeatureServer/0) returned HTTP 200, wildcard CORS and three GeoJSON features in EPSG:4326. It is linked at runtime, not rehosted in this kit. It uses multiple lines of evidence and is not exactly the PICS figure footprint or a flood-depth layer. The comparison cannot establish an outage, access condition or hazard forecast.
- `data-receipts.json` records feature counts, sizes and SHA-256 for every bundled source layer. Display geometry is WGS84, simplified by the requested service resolution or output coordinate precision, and clipped where stated. A display segment count is not a count of roads, lines, facilities or routes. The province’s open datasets contain information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61). The National Road Network and Railway Track Line contain information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). The source-hosted flood assessment is linked rather than redistributed.

## What is needed for exact maps

For Figures 7/15, PICS describes graph-based loss, clustered 10 × 10 km hazard windows and more than 100,000 Monte Carlo trials. That does not identify the exact network snapshot, snapping/grade separation rules, edge and node definitions, simulation seeds or sampling distribution, exact adjustment function, or impact bins. Obtain the original versioned inputs or the authors’ public-classified output layers before claiming replication. Figure 15 assesses structural connectivity, not voltage, capacity, dispatch or load-flow. Do not infer continuity from crossing lines. Do not add restricted/operator-only assets to a public project.

For 3/4, use dated closures and flood snapshots separately: route ID, day/time, full versus partial closure, and reliable reach geometry. For 8, use the underlying [Rahman–Kim study](https://doi.org/10.1016/j.trd.2024.104537) and its applicable model reference category and numerical estimates with uncertainty; a recovery hazard ratio is not an estimated number of days.

## Recheck

The catalog is generated from the eight configs under `public/data/projects/`. Run:

```sh
npm run projects:index:check
for f in public/data/projects/vital-connections-*.json; do
  node .agents/skills/pgmaps-project-builder/scripts/audit-project-package.mjs "$f"
done
npx vitest run src/lib/projectPackages.test.ts src/maps/project-story/{storySources,storyScene,vitalConnections,vitalConnectionsHistorical}.test.ts
```
