# Other forest models: fuel typing, CanWest taper, rasterbc (2026-12-20)

Four outside repositories checked for what PGMaps could use client-side. One feature was built: FBP fuel types from
VRI, on the page `/dev/forestry/fuel-types`. Each repository was cloned with `--depth 1` and only read. None of their
scripts, R code or installers were run.

| Repo | What it is | Licence | Language | Outcome |
|---|---|---|---|---|
| gagreene/BC_CFFBPS_FuelTyping_Tool | BC Wildfire Service fuel typing (2018 key) from VRI, by season | Apache-2.0 | Python | Ported (generated TypeScript), map layer, 60 tests |
| dfelixsattler/CanWestAllometryCFS | Kozak taper, broken tops, log sections, volume, biomass | Apache-2.0 (© His Majesty the King, NRCan) | R | Same equation and coefficients as PGMaps' port: a cross-check test, no second equation |
| deankoch/rasterbc | Historical BC rasters (fire, cutblocks, pine beetle, FIDS, GFC) by NTS mapsheet | Code MIT; data OGL-Canada plus its sources' licences | R | Hosted on FRDR/Globus; not built (see below) |
| UBC-FRESH/fresh-hectaresbc-data | DataLad store of 2,183 HectaresBC ZIPs | No LICENSE file found | data | Already covered by PR #191 |

## 1. FBP fuel typing (gagreene/BC_CFFBPS_FuelTyping_Tool)

**What it does.** `bcwft2018.py` assigns each VRI polygon a Canadian FBP fuel type (C-1..C-7, D-1/2, M-1..M-4,
O-1a/b, S-1..S-3, N, W) and a modifier. M-1/M-2 take percent conifer and M-3 takes percent dead fir. The rules are
the BC Wildfire Service key of Perrakis, Eade & Hicks (2018, BC-X-444): BEC zone, species and percentages, crown
closure, stand age and height, harvest and disturbance history, and season (growing or dormant).

**Licence.** Apache-2.0. Its NOTICE says the PDF in `Supplementary_Data` has its own terms. That PDF is Crown
copyright (non-commercial reproduction allowed with attribution) and was not copied, only cited.

**Built.**
- `scripts/fuel-typing/bcwft_to_ts.py` reads `bcwft2018.py` with Python's `ast` (the Python is never executed). It
  writes the decision tree to `src/lib/forestry/fuelTyping/tree/*.ts`: 435 rules in 7 files. Each rule keeps its
  source line number (`rowRef`), so a result can be traced back to the original.
- `rules.ts` holds the helpers and the stand state (lags, percent conifer, stocking, dry/wet).
- `fuelType.ts` is the pure function `fuelTypeOf(input, { season, asOfYear })`.
- `vri.ts` reads the VRI fields from DataBC's WFS (`VEG_COMP_LYR_R1_POLY`).
- `fbpFuelTypes.ts` has the legend colours.
- `summary.ts` gives hectares by type inside a shape, clipped in Albers.
- `NOTICE.md` records provenance and the list of changes.

**Missing values.** The Python compares against NaN or None. In the port, a missing value makes a comparison false
and is recorded in `missing`. This gives the published key's "or Null" rows: for example, Fd with no crown closure
gives C-7. Read from the code but not run: the batch tool would read a missing harvest date as NaT, which counts as
logged. The WFS returns `NON_PRODUCTIVE_CD` as text, while the tool expects an integer, so the port converts it.

**Page.** `/dev/forestry/fuel-types` (`src/pages/DevFuelTypes.tsx`, `src/pages/dev-fuel-types/FuelTypeMap.tsx`). It
has a hub card on `/dev/forestry`.
- From zoom 12, the stands in view are read through `useViewWindowRead` (capped at 4,000) and coloured by fuel type.
- Hovering shows the type, the modifier, the rule's line and any missing fields.
- The sidebar lists hectares by type in view, with season and as-of-year controls, and a table of the stands.

**Tests** (`fuelType.test.ts`, `tree.test.ts`, `vri.test.ts`): 60 passing.
- 42 rows of BC-X-444 Appendix 5 that the code follows, each checked in both seasons, plus its Table 1 beetle cases (10/40/70% dead at 3
  and 8 years).
- The tree has 435 rules, each line is unique, and every fuel type is in the legend.
- A real DataBC record (FEATURE_ID 17418653) gives C-7.
- Hectares are clipped to a shape.
- Three rows where the 2018 code departs from the 2017 key are pinned to the code and noted:
  - row 190: pure Bl, not sparse, gives C-5 (the key says C-3)
  - row 187: Ba gives M-2 with modifier 30 (the key says 40)
  - row 42: water gives N (the key says W)

**Checked in a browser** (Playwright, 1100×720, Prince George at zoom 13): 310 live VRI stands were read and coloured,
covering 3,445 ha. Growing season: N 39%, M-2 23%, D-2 19%, O-1b 8%, C-7 6%, C-3 5%, C-2 and C-5 under 1%. Dormant
season: the same stands become M-1, D-1 and O-1a. The few C-5 stands are pure subalpine fir (Bl), which is the 2018
code's departure at row 190 (see above).

**Sample.** 400 VRI stands near Prince George, fetched once with curl, gave N 27, M-2 134, D-2 115, O-1b 43, C-7 37,
C-3 38 and C-2 6. None gave an error and none had missing fields. This is one sample, not a validation against BCWS's
own provincial fuel type layer.

## 2. CanWestAllometryCFS

CanWest's KBEC table equals PGMaps' `timberVolume/taper/kbec.json`: all 208 species × BEC pairs agree, with a largest
difference of 0. It uses the same Kozak (2002) equation and the same 10 cm Smalian slices. The forestry-volume rule
allows only one taper or volume equation, so nothing was ported.
`timberVolume/taper/canWestCrossCheck.test.ts` pins PGMaps' `treeVolume` to the FAIBBase value that CanWest's own
tests use: H in CWH, DBH 30.7 cm, height 27.4 m, 0.85515978 m³, within 1e-4. That file has 2 tests, both passing.

CanWest has these, which PGMaps lacks:
- broken tops (`btop_height`; FAIBBase reference 0.71841045 m³ for a break at 15 m)
- height from a broken top
- KFIZ3 (pre-BEC forest inventory zones)
- log-section volumes (`tree_volume_section`)
- stem profiles
- Huang's Alberta volume
- height–diameter models
- Lambert/Ung biomass

## 3. rasterbc

The data is on FRDR (DOI 10.20383/101.0283): 62,066 GeoTIFFs at 100 m in BC Albers, one per NTS 1:250k mapsheet,
layer and year (about 260 KB each). The years run to 2018–2019.

| Endpoint (`Origin: https://pgmaps.ahmadjalil.com`) | Result |
|---|---|
| FRDR permalink `…/publication_278/submitted_data/` | 302, `Access-Control-Allow-Origin: *.frdr-dfdr.ca` (invalid for our origin) |
| Globus `g-772fa5.cd4fe.0ec8.data.globus.org/…` | ACAO `*`; the preflight allows Range; answers 206 with `Content-Range: bytes 0-1023/*` (no total length) |

The files are not COGs: one row per strip, LZW compression, float32, no overviews. The Globus host name has changed at
least three times (comments in its `metadata_bc.R`).

**Not built.** A browser time slider is possible through the Globus host, but it would need a mapsheet index and a
full download per tile. The host is fragile, and the data is coarse and stops in 2019. PGMaps already has the vector
sources (historical fires, consolidated cutblocks; `bcWildfire.ts`), which are finer and current. Pine beetle (MPB)
and FIDS would be the only new information. BC's aerial overview survey polygons would be the better route for those.

## 4. fresh-hectaresbc-data and PR #191

This repo is a DataLad/git-annex index of 2,183 HectaresBC ZIPs (17.5 GB) on Arbutus S3, bucket
`fresh-hectaresbc-data`. Its docs say reads are public. PR #191's FRESH harvest lab already indexes the same 2,183
entries and links the ZIPs, so nothing was added here. No LICENSE file was found in the repo: the owner should
confirm the terms before any file is redistributed.

## Ideas not built, best first

1. Broken tops and log sections in the existing taper port (`timberVolume/taper/`), tested against FAIBBase's 0.71841045.
2. KFIZ3 for stands without a BEC zone.
3. A fuel summary for a drawn block in Block Review (`summarizeFuelTypes` already takes any shape).
4. FBP fire behaviour (rate of spread, head fire intensity) from the fuel types and a weather station.
5. CanWest biomass and height–diameter models.
6. The rasterbc layer (not recommended; see above).

## Open questions for the owner

- Should the fuel types move from `/dev` into Block Review or a gallery layer?
- Should the 2018 code's departures from the 2017 key (rows 42, 187, 190) be kept, or the key followed?
- What are the licence terms of fresh-hectaresbc-data?
