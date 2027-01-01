# NewGraphEnvironment hydrology repos for PGMaps (wet, water-temp-bc, cd)

Research of 2026-12-20 (branch `research/ng-hydro`). Three R repositories by New Graph Environment
Ltd., all MIT, all publishing their results as public files on S3 that answer browsers
(`Access-Control-Allow-Origin: *`, `Range` allowed). Their code was read, never run. What PGMaps
can do with each without a server, what was built and how it was checked.

| Repo                                                                  | What it does                                                               | Licence                                                 | Language | In the browser                           | Fits                           | Built        |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------- | -------- | ---------------------------------------- | ------------------------------ | ------------ |
| [wet](https://github.com/NewGraphEnvironment/wet)                     | Modelled discharge for every FWA stream segment in BC                      | MIT; data: PCIC (open licence, not named), climr, CGIAR | R        | Yes: Parquet by byte ranges              | Road design crossing panel     | Yes          |
| [water-temp-bc](https://github.com/NewGraphEnvironment/water-temp-bc) | Archive of ECCC hydrometric station water temperature, discharge and level | MIT; data: ECCC (OGL-Canada)                            | R        | Yes: Parquet on S3, listable             | `/dev/water-temperature`       | No (next)    |
| [cd](https://github.com/NewGraphEnvironment/cd)                       | Watershed climate departure from ERA5-Land                                 | MIT (+ file LICENSE); data: ERA5-Land, CC BY 4.0        | R        | Yes: one COG per variable/period, 5.6 MB | Beside CCISS; watershed groups | Library only |

## wet: modelled flow at a crossing

**What it publishes.** `https://fresh-bc.s3.us-west-2.amazonaws.com/discharge/fwa/v1/` with a
`manifest.json` (258 KB). `segment_monthly` is Hive-partitioned by FWA drainage code (the first field
of `fwa_watershed_code`, e.g. 400 = Skeena; 43 parts) and by source:

- `pcic_routed`: PCIC's VIC-GL runoff routed through Raven (forcing PNWNAmet);
- `wet_balance`: wet's own water balance (Chapman et al. 2018 style; climr normals, CGIAR AET floored
  by Fu-Budyko, fitted at HYDAT gauges).

Columns: `linear_feature_id`, `watershed_group_code`, `month` (0 = annual mean, 1–12), `runoff_mm`,
`q_m3s`, `coverage`, `period` (1981–2010), `pick` (wet's default source for that segment). Files are
ZSTD, dictionary-encoded, with a page index, sorted by watershed group then segment, one row group
per watershed group: a segment is found by reading the footer, the group's column index and one or
two pages per column (1–2 MB, not the 30–90 MB part).

**Accuracy, from wet itself** (`research/monthly_error.md`, 2026-12-15): under 100 km² the water
balance runs a median of +14 to +33 % high by season; PCIC routed flow scores a monthly NSE of 0.44
there. wet publishes no flood or design peaks (no Q100), so it cannot size a culvert; it can show
the seasonal shape and the mean annual flow beside the drainage check's own sizing.

**Built.**

- `src/lib/parquet/` (new, written from the Apache Parquet and Thrift specs, no dependency added but
  the existing `zstddec`): footer and page-index parsing, dictionary/RLE/PLAIN pages v1 and v2, and
  `findRows` / `readRows` over a `ReadRange`, so a part is read by HTTP ranges.
- `src/lib/watershed/wetFlow.ts`: the FWA segment at the indexed point (FWA API
  `fwa_stream_networks_sp`, CQL on blue line key and measure, `client=pgmaps`), the manifest (cached
  per session), both sources' 13 values, summary and formatting, wet's caveats as text.
- `src/pages/dev-forestry-roads/WetFlowSection.tsx` and `state/wetFlow.ts` (Effect `readFamily`),
  wired into `CrossingContextPanel.tsx` (+2 lines). Where: `/dev/forestry/road-design` → Terrain →
  load BC streams → a stream → **Read at the crossing** → **Read modelled flow**. Read only on
  request; labelled "Estimate", with the caveats and the sources.
- Documented in `docs/forestry-road-design/streams-and-constraints.md` (At the crossing).

**Checked against.** wet's README example, the Bulkley at Quick (segment 17057325, BULK): both
sources' 13 monthly values (annual 118 / 119 m³/s, June 299 / 334, …) reproduced exactly, from two
small fixtures cut from the published files (`src/lib/watershed/fixtures/*.parquet`, 13 KB each, made
by `scripts/wet/make-wet-fixture.py`; one written with data page v1, the other v2) and live from S3
(`wetFlow.live.test.ts`, `PGMAPS_WET_LIVE=1`: 1.80 MB read, ~2 s). A KISP headwater segment's values
match the file's to the last digit.

**Open questions.** PCIC's data licence is described as "open" without a name: ask before using
routed flow in anything published. Whether to show the segment's upstream area (wet's
`segment_area` table) so the < 100 km² error band is applied only where it holds. `segment_daily`
(per watershed group) would give a day-of-year hydrograph for the freshet.

## water-temp-bc: station water temperature

**What it publishes.** `https://water-temp-bc.s3.us-west-2.amazonaws.com/data/canonical/Parameter=<n>/`
(public, listable, CORS `*`): water temperature (parameter 5, 306 stations, from 2002, 12 parts of
~6 MB, row groups sorted by station with min/max statistics), daily discharge (6), sensor level and
discharge (46, 47), and `stations_realtime.parquet` (291 stations with lat/lon). A monthly GitHub
Action re-pulls ECCC's 18-month real-time window, so QC'd values replace provisional ones.

**Gap it fills.** `/dev/water-temperature` (`src/pages/dev-water-temperature/`, `docs/water-temperature-dev.md`)
reads the UNBC NHG logger feed and ECCC's `hydrometric-daily-mean` discharge. ECCC's
`api.weather.gc.ca` hydrometric collections carry level and discharge only, no water temperature,
so the ~300 Water Survey stations' water temperature (back to 2002) is absent from the page today.

**Not built** (time; wet came first). The parquet reader above already does what it needs: per
station, use the row-group statistics on `STATION_NUMBER` to read only that station's groups. Its
pages are larger than wet's (sensor readings every 5–15 min), so aggregate to daily means in a worker
and read one station at a time.

## cd: climate departure

**Method** (`R/cd_extract.R`, `cd_crop.R`, `cd_baseline.R`, `cd_anomaly.R`, `cd_trend.R`,
`cd_compare.R`). One ERA5-Land COG per variable and period on
`https://stac-era5-land.s3.us-west-2.amazonaws.com/catalog.json` (59 items: 11 variables × 5
periods + 4 annual snow metrics), 0.1° cells, 261 × 121 over BC, 76 bands = 1950–2025. An area's
value per year is the unweighted mean of the cells whose centres are inside it (`terra::crop(mask =
TRUE)`), rounded to 4 places. Baseline: mean of 1951–1980. Anomaly: difference (temperatures and
other absolute variables) or percent of normal capped at ±200 (precipitation, snow). Trend on the
anomalies from a start year (Sen's slope and intercept, Mann-Kendall p, ≥ 3 years). Recent window
2015–2025 against the baseline by Welch's t (p only with ≥ 8 years).

**Built (library, not wired).** `src/lib/climate/climateDeparture.ts` (the chain, port with header),
`distributions.ts` (gamma/beta/t/normal p-values), `cdRaster.ts` (band years, cell selection, window
read through geotiff.js), `NOTICE-CD.md` (cd's MIT text, ERA5-Land attribution).

**Checked against.** The Kootenay Lake vignette's own precomputed results
(`inst/vignette-data/kootenay_lake.rds`, cut to `fixtures/cd-kootenay-lake.json` by
`scripts/cd/make-cd-fixture.py`): every baseline, Sen slope and intercept, Mann-Kendall p and Welch p
for the region's annual and summer temperature, precipitation and snow cover and the freshet date,
and KOTL's two trends, equal to cd's at 4 places. Live (`cdRaster.live.test.ts`,
`PGMAPS_CD_CHECKOUT=<cd checkout>`): the README's example from `example_aoi_kotl.gpkg` and today's
`tmean_annual.tif` gives 113 cells and slope 0.0247 °C/yr over 75 years, p 0, total change 1.85: the
README prints 0.025, 75, 1.9 °C, 0. The vignette's KOTL series (from `context_kootenay_lake.gpkg`)
read from today's raster runs 0.05–0.11 °C warmer every year, with the same trends to 0.001 °C/yr; no
cell rule (centres, touching, half-cell shifts) closes that gap, and cd's NEWS says the vignette data
predate the current builds, so this is a data-build difference, not a match.

**Fit.** Next to CCISS (`src/pages/cciss/`, `docs/cciss-*.md`) as "what has already changed here"
beside CCISS's projected suitability: cd measures observed departure since 1951–1980 over an area;
CCISS projects BEC climate under future scenarios. Units differ (an area's mean vs a point's BGC
projection), so a panel per watershed group or block, not a merged score. At 0.1° (~8 × 11 km) a
culvert's catchment usually holds no cell centre (`cells: 0`): use watershed groups or larger.

**Open questions.** Where in CCISS a watershed-group picker would sit; whether ERA5-Land's coarse
snow and precipitation are good enough for the north (cd's own ASWS check: r 0.90, bias −54 % on
SWE at five Kootenay sites).

## Ideas not built, ranked

1. Station water temperature from water-temp-bc on `/dev/water-temperature` (gap is real; reader exists).
2. cd's departure panel beside CCISS for a watershed group (library and tests exist; UI only).
3. wet `segment_daily` freshet hydrograph at a crossing; wet upstream area to scope its error band.
4. wet `watershed_monthly` for watershed-group summaries in `docs/watershed-analysis.md` work.

## Tests

- `src/lib/parquet/parquet.test.ts`, `src/lib/watershed/wetFlow.test.ts`,
  `src/lib/climate/climateDeparture.test.ts`, `src/lib/climate/cdRaster.test.ts`: unit tests.
- `wetFlow.live.test.ts`, `cdRaster.live.test.ts`: live, off unless their variables are set.
- `tests/e2e/forestry-road-provincial-streams.spec.ts`: "wet's modelled monthly flow is read at a
  crossing on request, by byte ranges" (routes FWA and S3 to the fixtures, checks the June row and
  the caveat, and that the parts are read by ranges). Passed in Chromium with the existing crossing
  test beside it (2 passed, 23 s on a warm dev server).
