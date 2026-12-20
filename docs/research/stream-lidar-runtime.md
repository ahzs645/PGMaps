# How long would it take to screen BC for LiDAR stream candidates?

See [Stream screening for BC forestry roads](stream-planning/connected-drainage.md) for the tile boundary experiment, fish-stream evidence, field log and provincial pilot.

Allow **31–52 hours for a first pass at four thresholds over the indexed terrain** on a ten-worker allocation like the canopy job. A complete 1 m grid covering the province would take roughly **3–5 days for four thresholds** under the same assumptions. Both estimates start with bare-earth elevations and an operating batch runner. They exclude building the runner, creating missing terrain, resolving connected catchments across the province, road review and field classification.

## Measured on 21 tiles

The benchmark used the [stream check inputs](../../scripts/watershed-atlas/stream-check/README.md) near Prince George. These 2024 and 2025 sheets were selected around survey records. They cover 50,779,367 raster cells including 925,646 missing cells. They are a sample of interior terrain. Coastal relief, wetlands, large sheets, cloud storage and production concurrency still need testing.

One Node 24 process on an AMD EPYC 9V74 read cached GeoTIFFs, decoded one band, ran the shared depression handling, D8 routing, flow accumulation and edge flags, extracted reaches, projected their vertices and gzipped GeoJSON in memory. There was one timed run of each configuration. [Per-tile measurements](../../scripts/watershed-atlas/stream-check/throughput.csv) include the first, cold tile. Each run routed the terrain once.

| Contributing area | Decode | Route | Extract, project and compress | Total | Mean per tile | Gzip output |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 ha | 19.48 s | 26.22 s | 5.33 s | 51.03 s | 2.43 s | 4.8 MB |
| 0.5, 1, 2 and 5 ha | 17.12 s | 24.60 s | 18.33 s | 60.05 s | 2.86 s | 17.3 MB |

The four networks share terrain calculations. The additional extraction cost was 13 seconds across the sample. Decode and routing times varied between runs. Reach counts across thresholds include overlapping channels.

## Workload and time

The [LiDARBC public index](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer) lists multiple surveys and two sheet scales. The inventory query used layers 5 and 6 for `maptile`, `year` and `spacing`, ordered by OBJECTID in batches of 1,000. To count possible processing work, normalize map sheet IDs to lowercase without underscores and count each sheet once. Use the first seven characters as the parent ID. A 1:20,000 parent holds 64 sheets at 1:2,500. Prefer 1 m over 2 m in this calculation.

| Index or subset | Count |
| --- | ---: |
| Small-sheet index records | 101,193 |
| Large-sheet index records | 2,008 |
| Unique 1 m large sheets | 1,598 |
| Unique 1 m small sheets outside those parents | 75,787 |
| Unique 2 m small sheets without a 1 m parent or a 1 m duplicate | 893 |

This gives 1,598 × 64 + 75,787 + 893 ÷ 4 ≈ **178,282 small 1 m tile equivalents**. This is a workload proxy. Actual valid area depends on no-data margins, overlapping survey dates, latitude and the coverage within each sheet. Production should mosaic valid pixels by surveyed coverage and date. The estimate assumes windowed processing of large sheets. It does not treat all of BC as surveyed.

The hypothetical full-coverage scenario divides roughly 945,000 km² by the mean grid size of 2.42 million 1 m cells. This amounts to about 391,000 tile equivalents.

| Scope | Serial hours for 1 ha | Serial hours for four thresholds | Four thresholds at an ideal ten workers | Planning range for four thresholds |
| --- | ---: | ---: | ---: | ---: |
| Indexed public DEMs | 120 | 142 | 14 h | 31–52 h |
| Continuous province at 1 m | 264 | 310 | 31 h | 68–113 h |

The planning range assumes six to eight effective workers within the [ten-CPU canopy budget](lidar-pavics-chm-2026-12-15.md), a 1.5–2× allowance for overlapping windows, retries, writing and checking outputs, plus transfer at the previous canopy job's 76 MB/s. The sample used 6.75 MB of input per tile, suggesting about 1.2 TB or 4.4 hours of transfer for the indexed case and 2.6 TB or 9.6 hours for full coverage. A production pilot is needed to measure cluster throughput. An existing local terrain cache saves transfers. Sharing that CPU budget with an active canopy job extends elapsed time.

## Recommended pilot

Use the bare-earth band of the retained [BEM/CHM tiles](lidar-pavics-recovery-2026-12-18.md) where its grid, date and coverage qualify. Fill gaps with public LiDARBC DEMs at their native resolution. Canopy height alone cannot supply flow direction. The BCTS run covers selected operating areas. Its successful mosaics are not a provincial elevation inventory.

Start on adjoining tiles spanning a steep basin and a low-gradient wetland. Route beyond the road corridor, pass upstream flow across window boundaries, reconcile outlets and check the result against a single larger mosaic. Compare roads with and without known culvert corrections. A simple clipped buffer cannot capture every upstream catchment. In the [Marvin Creek trial](../../scripts/watershed-atlas/examples/README.md) the same crossing received 2.42 ha on the crop and 5.10 ha on the full tile. Both reached a data edge.

Use 1 ha as a starting view and show threshold sensitivity on demand. Keep [multi-run stability checks](lidar-water-features-2026-12-16.md) for disputed sites. Retain public hydrography, consultant classes, field observations and terrain candidates separately. The timing above covers candidate geometry. Fish status, S1–S6 decisions, riparian requirements and crossing designs require additional evidence.
