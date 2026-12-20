# Historic air photos at a point: New Graph's fly, diggs, stac_airphoto_bc, and road-locate

Research of 20 December 2026 on four repositories, for one idea: pick a point (a crossing, a road, a
block) and line up the province's historic air photos over it, a year at a time, beside what PGMaps
already has (LiDAR years, permits, current imagery).

**Built:** `src/lib/airphotos/` (a TypeScript port of fly's footprint, selection and coverage, MIT),
the dev page **/dev/forestry/airphotos** (`src/pages/DevAirphotos.tsx`, linked from Forestry tools), and
*Read air photos* on a crossing in block planning (`src/pages/block-planning/crossings/CrossingAirphotos.tsx`),
whose marks become the crossing's dated sightings. Nothing of the province's catalogue is stored.

## Where the data is, and whether a browser can read it

| What | Where | Licence | Browser (Chromium from `http://127.0.0.1`, measured) |
|---|---|---|---|
| BC Airphoto Centroids, 1,670,471 frames (one point per frame: date, scale, roll, frame, focal length, flying height, media, thumbnail and flight log links, camera calibration link) | `https://openmaps.gov.bc.ca/geo/pub/wfs`, `pub:WHSE_IMAGERY_AND_BASE_MAPS.AIMG_PHOTO_CENTROIDS_SP` | **Access Only** (the catalogue's licence field) | POST GetFeature 200, as PGMaps' other DataBC reads |
| The frames' thumbnails (~1250 px JPEG, unrectified) | `https://openmaps.gov.bc.ca/thumbs/<year>/<roll>/<tag>_thumb.jpg` | with the record | 200; `crossOrigin` image drawn to a canvas without taint |
| stac-airphoto-bc, 20,999 thumbnails placed by fly (1967–2019) | STAC API `https://images.a11s.one` (collection `stac-airphoto-bc`; `POST /search`, paging by the `next` link's body token) | collection licence "proprietary"; the repo has no LICENSE file | item 200, `access-control-allow-origin: *` |
| Those thumbnails as COGs, EPSG:3005, 8-bit grey, 0 = no data | `https://stac-airphoto-bc.s3.us-west-2.amazonaws.com/...` | as above | range GET 206, `*` |

stac-airphoto-bc covers the Neexdzii Kwa (Upper Bulkley), the upper Wedzin Kwa (Morice) floodplain
and three small south-east BC areas (its README); its collection extent is −128.15..−115.83,
48.96..54.74. Measured: 87 items over a point at −126.533, 54.455 (Bulkley), **0 at Prince George**.
So for PGMaps' own ground the placed COGs are an extra where they exist, and the province's
centroids are the source.

A live read at −122.905, 54.2957 (a road north-west of Prince George, the page's start): 419 frames
within 6.5 km, of which nine years have a frame whose estimated footprint holds the point (1972
bc7436_114 1:16000, 1979 bc79189_125 1:15840, 1984 bc84041_179 1:60000, 1986 bcc399_142 1:10000, 1987
bc87021_018 1:15000, 1993 bcb93047_054 1:15000, 1996 bcb96012_096 1:40000, 1999 bcb99027_230 1:15000,
2006 bcc06089_238 1:20000). In a 20 × 20 km box round Prince George: 1,780 frames, 1963–2015, 1,394
black and white film, 166 colour film, 220 digital.

## The repositories

### NewGraphEnvironment/fly (R, MIT, v0.24.3, commit 343b16d5)

Footprints, selection and georeferencing of BC historic air photos from the centroids. What PGMaps
took (`src/lib/airphotos/NOTICE-FLY.md` lists it function by function):

- **Footprint size** (`fly_footprint`): film is the 9-inch negative × the scale denominator (1:12000
  → 2,743 m a side); digital is pixels × ground sample distance from the calibrated camera
  (`camera_formats.csv`, keyed by the calibration file's name; four withheld calibrations are refused,
  never guessed). fly measured that flat-terrain sizing understates the area by a median 14% (up to
  26%): its pipeline sizes with a DEM. PGMaps sizes on flat ground only, and says so on every frame.
- **Heading** (`fly_bearing`): from the frame's neighbours on the roll, with fly#87's rule at a leg's end.
- **Rectangle** (`fly_rectangles`) and **image corners** (`fly_georef_gcps`): which picture corner goes
  on which ground corner for each quarter turn. The turn is known for digital frames (270°) and for 57
  measured film rolls (`film_rotations.csv`); for every other roll it is unknown, so PGMaps lets the
  reviewer turn the picture until it matches the map and says the mark is only right once it does.
- **Coverage and selection** (`fly_coverage`, `fly_select(mode = "minimal")`): ported as `coverageBy`
  and `selectMinimal` (greedy set cover to a share of an area). Not yet in a UI (below). They count
  the ground on a grid (`coverageGrid.ts`: about 1M cells inside the area, 1 m cells up to 1 km², 4 m
  over 16 km²) rather than by exact polygon unions: polygon-clipping threw on 6 of 22 real years over
  the sample plan's Block 1 (a roll's rectangles share nearly collinear edges). `selectMinimal` also
  stops at a frame adding under 0.5% of the area (`minGain`): 1989 over a 4 km square took 32 frames
  for 17.1%, now 9 for 16.5%.
- fly has **no cloud field**: the centroids carry none, and neither does the port.

Tested against fly's own published numbers (`selection.test.ts`, with `PGMAPS_FLY_TESTDATA` pointing
at fly's bundled example, extracted outside the repo): coverage 1:12000 10 frames 14.8 km² 59.5%,
1:31680 10 frames 24.8 km² 100%; minimal selection to 80% → bc5306_089, bc5306_060, bc5306_023,
cumulative 41, 66.5, 81.6% — the README's figures exactly, on the grid as with exact unions. Without
that data the suite runs on synthetic frames (`testFrames.ts`).

### NewGraphEnvironment/diggs (R/Shiny, MIT)

An app over fly: cache a watershed's centroids, filter by year, media and scale, draw an area, show
footprints, run resolution-first selection (finest scale first, coarser to fill gaps), export a CSV to
order from the Air Photo Warehouse. Nothing in it needed porting beyond fly; its flow (area → per-year
selection → order list) is the model for the block-area idea below.

### NewGraphEnvironment/stac_airphoto_bc (R/Python pipeline; no LICENSE file)

Fetch → DEM-sized footprints → per-roll rotation and a measured per-frame shift → warp → COG → STAC
on S3. Read only from its README (no licence: its code was not read). Its items say how each frame
was placed (`airphoto:rotation_source` measured / reviewed / disputed / assumed_by_series,
`airphoto:placement_source`, the shift in metres). PGMaps reads its items by AIRP_ID and drapes the
COG at its own transform where it has one (`readPlacedThumbnails`, `placedCog.ts`); a frame with a
placed COG is said to be *placed by fly*. Because the collection is "proprietary", PGMaps only links
and reads it live, never copies it.

### KeeganShaw-GIS/road-locate (Python, PyTorch; no LICENSE file)

A U-Net that finds overgrown logging roads on a 1 m LidarBC bare-earth DEM, trained on two sites near
Ladysmith (12.7 km², 56.4 km of hand-traced road; pixel IoU 0.72 on its own training sites, a
same-site check, not a held-out one). Read from its README, `docs/` and the metadata `data/run.json`
only; no source read, nothing run. **Weights**: `data/model.pt` (31 MB) is in the repo, but with no
licence neither the weights nor the code may be used or ported, and a PyTorch pickle is never loaded
from an untrusted repo (loading runs code).

Spec for a client-side version, should the author licence it (MIT or Apache) and publish an ONNX export:

1. **Inputs**: 10 channels from the DEM — slope, TPI 5 m and 20 m, roughness 5 m and 20 m, profile,
   tangential, mean and gaussian curvature, flow accumulation — each z-scored with the training
   statistics stored in the checkpoint; water masked. They come from WhiteboxTools; a port must match
   Whitebox's definitions (window shapes, the roughness and curvature formulas, the fill before flow
   accumulation with its 51-cell window) or the model sees different numbers than it learned. That
   needs the author's exact tool list and parameters, or a test raster with Whitebox's outputs.
2. **Model**: 256 × 256 patches (`run.json`), sigmoid output, threshold 0.5. ONNX Runtime Web (WebGPU,
   WASM fallback) runs a U-Net of this size; a 1 km² LidarBC tile is ~16 patches without overlap.
   Timing is not measured: an estimate until run on the reference devices.
3. **After**: skeletonize, keep a piece ≥ 120 m or in a network ≥ 150 m, thin to ~5 m; GeoJSON in
   the DEM's UTM, then WGS 84 for the map.
4. **Where**: the road designer's existing-roads read and `DevLidarChange.tsx` (which already reads
   LidarBC DEMs); its lines are candidates for the reviewer, never mapped roads. It was trained on one
   area: before any use near Prince George it needs labelled roads there and a held-out score.

## What was built, and where

- `src/lib/airphotos/` (DOM-free): `frames.ts` (parse a centroid record; only `*.gov.bc.ca` links kept),
  `flyTables.ts`, `footprint.ts`, `selection.ts` (`framesOverPoint`, `bestPerYear`: inside 90% of the
  half-width before the edge band, then the finest, then the most central; `coverageBy`,
  `selectMinimal`), `reads.ts` (the centroids round a point by a box grown by the reach of the
  coarsest scale read, 1:40000 by default; stac-airphoto-bc items by point), tests beside each.
- `src/components/airphotos/`: `useAirphotosAt` (one read at a time, aborted on a new point),
  `AirphotoYears` (a row a year, the open one with its frames, the picture north-up with the point
  marked, *Close up* / *Whole frame*, *Turn*, links), `AirphotoPicture`, `placedCog.ts`.
- `/dev/forestry/airphotos?at=lon,lat`: click the map for a point; the frames are read, listed by year,
  and *Show on the map* drapes the thumbnail on its estimated footprint (or fly's placed COG) under the
  footprint outlines.
- Block planning: a crossing with a point shows *Historic air photos* above *When it was built*;
  *There* / *Not there* / *Cannot tell* add the reviewer's sighting with the frame's day, tag and
  AIRP_ID, pixel size, and how the point was placed (`airphotoSighting.ts`).

Tests: unit tests in `src/lib/airphotos/*.test.ts` and `airphotoSighting.test.ts`; a live read
(`reads.live.test.ts`, `AIRPHOTO_LIVE=1`); the Playwright spec `tests/e2e/dev-airphotos.spec.ts`
(stubbed centroids and thumbnails: years listed, the best frame, the picture loaded, the drape's
corners equal to the footprint's within 0.5 m, a 1:15840 frame 3,621 m a side, the marker on the point,
a quarter turn, the digital pair's 1,731 × 1,131 m; and in block planning, a designer crossing whose
frames are read only on *Read air photos* and whose *Not there* becomes the reviewer's sighting). A
live run in Chromium (20 December 2026): at Prince George the nine years above in 2.3 s, the 1979
thumbnail (1250 px) draped at rotation 0 on its estimated footprint; on the Bulkley (−126.533, 54.455)
14 years 1968–2019, every best frame placed by fly, the 1968 COG draped where fly put it (wider than
the flat-ground estimate drawn beside it, as fly's DEM sizing says it should be, its highway and river
meeting the basemap's).

## Ideas not built, best first

1. **Block area, by year**: `coverageBy` and `selectMinimal` over a block's footprint, a row a year
   with its coverage and the fewest frames to cover it (diggs' flow), and the order list for the Air
   Photo Warehouse. The code is ported and tested; it needs the block planner's footprint and a panel.
2. **Air photos in the imagery timeline** (`src/lib/imageryFeeds`): a feed whose dates are the frames'
   years over the view, drawn as a tile protocol from the thumbnails on their footprints. Held back by
   rotation: unknown for most film rolls, a quarter-turn error would put a wrong picture under a
   reviewer's *Mark present*. Worth it for digital frames and the 57 measured rolls first.
3. **Elevation sizing**: fly sizes with a DEM because flat ground understates the frame (median 14%).
   PGMaps reads CDEM and LidarBC; a terrain-height correction would move most footprints out by a
   few hundred metres and change which frames hold a point near their edge.
4. **road-locate on LidarBC**: the spec above, once licensed.

## Open questions

- Rotation for the rolls fly has not measured: stac-airphoto-bc's `rotation_source` covers its own
  areas only. Is there a provincial source of flight-line orientation per roll?
- The thumbnails are ~1250 px over a frame 2–14 km wide (1.5–11 m a pixel): enough to see a road, not
  always a culvert. The full scans are ordered from the Air Photo Warehouse; their licence and price
  for a reviewer are not checked here.
- "Access Only" is handled as PGMaps' rules handle it elsewhere (licensed Access Only polygons and
  the outdoors planner's draw report: read live, never stored); that this covers showing the
  thumbnails beside a review is the repo's reading, not confirmed with DataBC.
