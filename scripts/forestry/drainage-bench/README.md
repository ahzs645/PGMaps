# Drainage conditioning bench

Compares the road designer's depression policies (`conditionDrainageSurface` in
`src/pages/dev-forestry-roads/hydrology.ts`: fill-all, preserve, depth-limited) with
WhiteboxTools' `fill_depressions`, `breach_depressions_least_cost` (Lindsay 2016) and
`burn_streams_at_roads`, on real 1 m LiDAR tiles with mapped roads. It was written to decide
whether a least-cost breaching policy belongs in the road designer. Findings:
[`docs/research/drainage-breaching-2026-11-18.md`](../../../docs/research/drainage-breaching-2026-11-18.md).

Whitebox runs through the `whitebox-wasm` dependency (`whitebox.ts`), in Node, over WASI. Nothing
here is part of the app.

## Inputs

`fetch-inputs.ts` downloads one tile into a folder **outside the repository**: the LidarBC
1:2,500 bare-earth DEM (or a GeoTIFF already on disk), and over its box the FTEN road sections,
Digital Road Atlas roads and FWA streams from DataBC's WFS. The road lines are licensee tenure
records: never commit them, and never name a licensee's road or block in results.

```sh
OUT=/path/outside/repo/drainage-inputs
for t in 093g089_3_4_3 093g099_1_3_3 093j004_2_3_2 093j015_2_3_4; do
  node --import tsx scripts/forestry/drainage-bench/fetch-inputs.ts $OUT --maptile $t
done
# The deployed LiDAR analysis tile (npm run lidar:fetch-analysis first):
node --import tsx scripts/forestry/drainage-bench/fetch-inputs.ts $OUT \
  --dem public/data/lidar-analysis/bc-093g086/dtm-1m.tif --name 093g086-dtm
```

## Runs

```sh
# Whole tiles: every policy and Whitebox method, PGMaps' D8 on each conditioned surface.
node --import tsx scripts/forestry/drainage-bench/bench.ts $OUT out/ --breach-dist 20,100,1000 --context
# The road check itself: a road pegged along mapped roads, crossings and cross-drain candidates.
node --import tsx scripts/forestry/drainage-bench/road-runs.ts $OUT out/road-runs.json --roads 3 --png out/
```

`bench.ts` writes `results.json` and, per tile, `<tile>-ponds-cuts.png` (blue: full-fill ponding
deeper than 5 cm; red: cells breaching lowered more than 5 cm; yellow: mapped road centrelines),
`<tile>-streams.png` (1 ha streams: blue fill-all only, red breach only, purple both) and close-ups
of the three largest fill ponds that touch a road. `road-runs.ts` writes one PNG per road: the
existing-ground streams under fill and breach, the footprint, FWA streams (cyan) and each run's
crossings and cross-drain sites. Five tiles take about 3 minutes and 1 minute respectively.

What each run measures is described in the scripts' headers and in the research note.

## Whitebox arguments

`whitebox-wasm` 0.6.1 runs the next-generation WhiteboxTools, whose parameter names differ from
classic WhiteboxTools, and **ignores unknown arguments silently**. For
`breach_depressions_least_cost` the classic `--dist` and `--fill` do nothing (the output is
byte-identical to no arguments); the parameters are `--max_dist` (cells, default 100),
`--max_cost`, `--fill_deps`, `--minimize_dist` and `--flat_increment`. `d8_pointer` takes `--dem`,
`d8_flow_accum` `--input` and `--out_type=cells|ca|sca`, `slope` `--input`. Check an argument by
changing it and comparing outputs, not by the exit code.

Whitebox D8 pointers are 1 NE, 2 E, 4 SE, 8 S, 16 SW, 32 W, 64 NW, 128 N (0 no flow); PGMaps'
directions are 0 E … 7 NE, so PGMaps = (log2(pointer) + 7) mod 8.

## Water features: thresholds, probability, wet ground, crossings

`water-features.ts` asks what 1 m LiDAR says beyond the designer's single 1 ha network. Findings:
[`docs/research/lidar-water-features-2026-12-16.md`](../../../docs/research/lidar-water-features-2026-12-16.md).
It measures:

- networks at 0.25–8 ha against FWA streams;
- incision and filled ponds along the 1 ha network;
- a DEM-error probability (the 1 ha network over perturbed DEMs, agreement within 2 m);
- depth to water, height above the nearest drainage and TWI against FWA wetland polygons;
- along mapped roads: crossings against FWA crossings and PSCIS field assessments (filled and
  burned surfaces), wet road length, and the gradient above each crossing.

The grid algorithms (DTW, HAND, incision, distance transforms, rasterising, rank statistics) are in
`water-lib.ts`, free of file and DOM access.

```sh
# After fetch-inputs.ts: FWA wetland, lake and river polygons and PSCIS points (no names) per tile.
node --import tsx scripts/forestry/drainage-bench/fetch-water.ts $OUT/*
node --max-old-space-size=8000 --import tsx scripts/forestry/drainage-bench/water-features.ts \
  $OUT out/water --mc 16 --png
```

It writes `water-features.json` and, with `--png`, three maps per tile:

- `-streams`: 0.25, 1 and 4 ha networks light to dark blue, FWA red, lakes and rivers navy;
- `-wet`: DTW under 0.5 m blue and under 1 m cyan, FWA wetland edges magenta, roads yellow;
- `-probability`: the 1 ha network dark blue where at least 90 % of runs agree, light blue from
  50 %, orange under 50 %.

Eleven tiles take about 7 minutes, most of it the 16 perturbed runs a tile. The PNGs show mapped
roads: keep them with the inputs, outside the repository.

## Field truth: FDIS reaches and PSCIS culverts

`field-truth.ts` scores one tile against field records and prints one JSON line: FDIS stream
sample sites (a crew recorded whether a mapped stream had a channel) per reach, and PSCIS
closed-bottom culverts through the designer's own rules (modelled crossing, Rational size,
`readCrossingChannel`). `full-catchments.ts` gives points their whole catchment from MRDEM 30 m,
since a 1:2,500 tile cuts catchments at about 2 km². `closed-catchments.ts` asks whether a culvert's
catchment on the 1 m LiDAR is right where the tile holds all of it: the road fill cut at the culvert
(and, with `--burn`, every mapped road lowered where a mapped stream crosses it), the culvert
snapped to the largest flow or the nearest 1 m stream, its catchment walked upstream and marked
closed when it never meets the tile's edge or missing ground. Findings: the same research note.

```sh
WFS='https://openmaps.gov.bc.ca/geo/pub/wfs?service=WFS&version=2.0.0&request=GetFeature&outputFormat=application/json&srsName=EPSG:4326&count=50000'
BOX="CQL_FILTER=BBOX(GEOMETRY,-124.5,53.3,-120.0,54.6,'EPSG:4326')"
# Only measured fields: both layers also carry stream, road, crew and company names.
curl -s -o $OUT/fdis.json "$WFS&typeName=WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP&$BOX&propertyName=GEOMETRY,VISIBLE_CHANNEL_IND,INTERMITTENT_IND,GRADIENT,CHANNEL_WIDTH,SURVEY_DATE"
curl -s -o $OUT/pscis.json "$WFS&typeName=WHSE_FISH.PSCIS_ASSESSMENT_SVW&$BOX&propertyName=GEOMETRY,STREAM_CROSSING_ID,ASSESSMENT_DATE,LOCATION_CONFIDENCE_IND,CROSSING_TYPE_CODE,DIAMETER_OR_SPAN,LENGTH_OR_WIDTH,DOWNSTREAM_CHANNEL_WIDTH,STREAM_SLOPE,CULVERT_SLOPE,STREAM_WIDTH_RATIO,BARRIER_RESULT_CODE,RECOMMENDED_DIAMETER_OR_SPAN,FISH_OBSERVED_IND"
# Per tile (after fetch-inputs.ts), then delete the tile: 550 tiles took about 15 minutes at 6 at once.
node --import tsx scripts/forestry/drainage-bench/field-truth.ts $OUT/093j050_1_1_2 $OUT/fdis.json $OUT/pscis.json
# 1 m catchments and whether the tile closes them (add --burn to breach mapped road crossings first).
node --import tsx scripts/forestry/drainage-bench/closed-catchments.ts $OUT/093j050_1_1_2 $OUT/pscis.json
# Whole catchments for [{ id, lon, lat }]: 507 points in about 3 minutes.
node --import tsx scripts/forestry/drainage-bench/full-catchments.ts points.json catchments.json
```

Tiles are picked from the LidarBC index (`LiDAR_BC_S3_Public/FeatureServer/5`, 1,000 features a
page) by the sites they hold. The tile folders and results hold licensee road lines: keep them
outside the repository.
