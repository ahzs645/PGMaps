# BC Government seed transfer, logging-cost and BCTS conformance repos (2026-12-20)

Three bcgov repositories reviewed for PGMaps: the climate-based seed transfer (CBST) seedlot tool, the
Interior Logging Costs Reporting (ILCR) application and the BCTS conformance reports. All three are
Apache-2.0. Each was cloned shallow and read only: none of their scripts, builds or installers were run.

Built from them (branch `research/bcgov-seed-costs`):

1. **Candidate seedlots on the CCISS page**: `/dev/forestry/cciss-suitability`, sidebar section
   "Candidate seedlots (CBST)". It reads the CBST tool's published tables in the browser.
2. **ILCR schedule records and derived figures** in TypeScript (`src/lib/forestry/ilcr/`), with a
   proposed mapping from a road estimate to ILCR Schedule 10.

BCTS conformance checks were not built (see below).

## bcgov/nr-seedtransfer-map: CBST Seedlot Selection Tool

- **What it does**: the Ministry's seedlot selection tool for the Chief Forester's climate-based seed
  transfer standard (<https://bcgov.github.io/nr-seedtransfer-map/>). For a planting site's BEC variant
  (BEC 10, April 2022 areas of use) and a species, it lists the seed BEC variants whose predicted height
  at the site is at least the species' minimum (97.5% of local for most; BG 98.5, CW 98, BL and SS 97,
  PA 96.5, PW, PY and YC 96), and the registered seedlots from those variants. Several site variants:
  the seed variants all of them accept. It also has a "seedlot to deployable area" mode.
- **Licence**: code Apache-2.0 (`LICENSE`). The data tables (JSON and FlatGeobuf under
  `docs/Version_7_0/`) carry no separate licence; they are BC Government data published with the tool.
  Seedlot data dated 2025-08-18.
- **Language**: plain JavaScript and HTML (Leaflet, jQuery, bootstrap-table) on GitHub Pages; no server.
- **Client-side feasibility**: yes. The tool's own page already does everything in the browser from
  FlatGeobuf files on `bcgov.github.io`. Those files are served with `access-control-allow-origin: *`
  and `accept-ranges: bytes` (a range request returned 206), so PGMaps reads them directly with range
  requests, no copy and no proxy. The point tables (`<Sp>_migrated_height_list_5_site.fgb`,
  `<Sp>_Seedlots.fgb`) use a fake geometry, x = the variant's position in the tool's 218-variant list
  x 10, so a bbox query on the spatial index reads only that variant's rows. The BEC map
  (`BEC_Variants.fgb`, 33 MB) has a real spatial index.
- **PGMaps fit**: CCISS (`src/pages/DevCcissSuitability.tsx`, `src/pages/cciss/*`,
  `docs/cciss-site-suitability-integration.md`) already says which species suit a point; the missing next
  step is "which seed can I plant there". The panel sits under the suitability read-out and preselects
  the CCISS species (Pl to PLI or, in coastal zones, PLC; Fd to FDI or FDC; Se to SX).
- **Built**:
  - `src/lib/forestry/seedTransfer/fgb.ts`: a FlatGeobuf reader written from the published format
    (header, packed Hilbert R-tree search with merged ranges, features, properties, polygons,
    point-in-polygon). The `flatgeobuf` package was not used: it reads the whole index node by node
    and the variant lookup took ~150 requests and 3-4 s; merging nearby ranges makes it ~20.
  - `src/lib/forestry/seedTransfer/cbst.ts`: species and minimums, the 218-variant list, the
    acceptability rule, multi-variant intersection, seedlot ranking (class A, then B, then genetic
    worth's value, then predicted height), CCISS-to-CBST species.
  - `src/lib/forestry/seedTransfer/source.ts`: published file names, range reader (refuses a server
    that answers 200 with the whole file), a small block cache, `selectForCutblock`, `variantAt`.
  - `src/pages/cciss/SeedlotSection.tsx`, `src/pages/cciss/state/seedlots.ts`: the panel and its atoms.
    It reads nothing until "Find seedlots for this point" is pressed.
  - Provenance in each file and `src/lib/forestry/seedTransfer/NOTICE-CBST.md`.
- **Tested against**:
  - The live tool, driven with Playwright (screenshots `live-*.png`), for four queries; its tables are
    in `src/lib/forestry/seedTransfer/fixtures/cbst-live-tool.json` (13 KB): PLI at SBSmh 3 sources /
    42 seedlots, SX at SBSdw3 17 / 129, FDI at IDFdk1 + IDFdk2 11 / 148, SX at IDFdk1 26 / 74. The port
    reading the published files reproduces each list exactly (`liveTool.test.ts`, run with
    `SEED_TRANSFER_LIVE=1`: 5 tests passed).
  - The BEC variant lookup against DataBC's current BEC map (WFS `BEC_BIOGEOCLIMATIC_POLY`): Prince
    George SBSmh, Kamloops BGxh2, Smithers SBSdk and Duncan CDFmm agree; at -125.5, 50.1 the CBST map
    (BEC 10) says CWHxm2 and the current map CWHdm2.
  - Offline unit tests on synthetic FlatGeobuf fixtures written by GDAL
    (`scripts/forestry/seed-transfer/make-fgb-fixtures.py`, 7.4 KB and 1.5 KB).
  - The panel itself in Chromium (Playwright): the real `SeedlotSection` with the app's services, on a
    one-component harness page, because the full CCISS page's renderer was killed by the shared
    machine's memory limit (cgroup OOM) every time. Prince George (PLI): SBSmh, 3 sources, 42 seedlots,
    as the live tool; Kamloops (CCISS Fd, so FDI): BGxh2, 3 sources, 2 seedlots, BGxh1 and BGxh2 with
    none registered; Duncan (Fd, so FDC): CDFmm, 1 source, 6 seedlots. No page errors. That run found
    the GW column is a trait code (`GVO+14`), not a number; it is now shown as recorded and ordered by
    its value.
  - Measured on this machine, over the network: PLI at SBSmh 527 KB in 19 requests, ~0.6-0.8 s; FDI at
    IDFdk1 + IDFdk2 408 KB / 38 requests; SX at SBSdw3 220 KB / 19; the variant at a point 90-843 KB in
    18-24 requests, 0.4-0.6 s.

## bcgov/nr-ilcr: Interior Logging Costs Reporting

- **What it does**: the web application Interior licensees use to report a mill's yearly logging costs
  to the Ministry (Schedules 1-11: average cost of logging, silviculture, forest management
  administration, road management, bridges and culverts, new road construction, and so on). The
  Interior Appraisal Manual's cost equations, which PGMaps' `src/pages/dev-forestry-roads/bcInteriorCost.ts`
  implements, are fitted to what it collects.
- **Licence**: Apache-2.0. Reviewed at `44655b83` (2026-11-30).
- **Language**: Java (Spring Boot, PostgreSQL, Flyway) backend; React and TypeScript frontend.
- **Client-side feasibility**: the arithmetic, yes (it is a few pure functions); the reporting itself
  needs the Ministry's server and accounts, and was not touched.
- **PGMaps fit**: PGMaps estimates road and haul costs (`bcInteriorCost.ts`,
  `src/pages/dev-forestry-roads/fullCostComparison.ts`'s `FullCostLedger`); ILCR is the form those costs
  end up reported in.
- **Built** (`src/lib/forestry/ilcr/`, DOM-free, not yet used by a page):
  - `decimal.ts`: ILCR's money arithmetic, exact over `bigint`: a $/unit divides at scale 10 HALF_UP
    then rounds to 2, as BigDecimal does; the null rules per figure.
  - `schedules.ts`: the schedule list, Schedule 1's line codes and derived totals (FMA folded into item
    144, silviculture blank rather than negative), Schedule 10's sub-grade, stabilizing and material
    totals and $/km.
  - `fromRoadEstimate.ts`: a **proposed** mapping, for the owner to confirm, from a road estimate and
    from the `FullCostLedger` fields to a Schedule 10 road: new construction, internal haul and fixed
    costs as the sub-grade cost; structures as its "Less bridges / culverts" lines when known; source
    materials, preparation and supply haul as stabilizing; existing-network work (Schedules 6, 7A, 7B)
    and contingency left out and listed. It does not import from `src/pages`.
  - `NOTICE-ILCR.md`.
- **Tested against**: the figures upstream pins in `Schedule10AmountsTest.java` (sub-grade chain
  147000 - 21000 = 126000, 10080.00 $/km at 12.5 km; 40000 / 3 = 13333.33; material total 100) and in
  `frontend/.../schedule1/__tests__/derived.test.ts` (subtotal 650000, total 750000, 187.5 $/m³,
  2727.27, 6.67, the blank-silviculture cases). `ilcr.test.ts`: 14 tests.

## bcgov/BCTS-conformance-reports

- **What it does**: five Python / pandas scripts (`DR_script.py`, `ADV_script.py`, `DIP_script.py`,
  `RTD_script.py`, `RTS_script.py`, 2.7k lines) that read BCTS's exported workbook
  (`QA_DR_DIP_RTS_HICurrentFiscal-Or-Planned_with_CFSSvrLine_YYYY_MM_DD.xlsx`, sheet
  `qDR_DIP_RTS_HICurrentFYAndNotD_` plus a `Specification` sheet) and write one conformance workbook per
  business area. `DR_script.py`'s conditions 1-6, for example, test combinations of `HI_STATUS`,
  `DR_STATUS`, `DVC_STATUS` / `DVC_FISCAL`, `DR_Status_Date`, `DR_FISCAL`, `BLAL_CRUISE_M3_VOL`,
  `DEL_STATUS`, `SPATIAL_LINKED` and `WOFF_STATUS` against the fiscal year of the report date (tenure
  type B07 excluded).
- **Licence**: Apache-2.0. Last commit 2024-12-11. No data in the repository.
- **Client-side feasibility**: yes as pure validators over a workbook read in the browser (PGMaps already
  ships `exceljs`), but only with the workbook, which is a BCTS internal export.
- **PGMaps fit**: `docs/bcts-sales.md` (BCTS sale tracking).
- **Not built**: the checks are only worth having against real exports, which must not be committed,
  and the column semantics (status codes, which date fields count) are BCTS's internal conventions with
  no published specification. A synthetic fixture would test only my reading of the Python.

## Open questions

- The CBST data tables state no licence; the panel reads them live and copies nothing, but confirm
  their terms before any cached or redistributed copy.
- CBST uses BEC 10 (April 2022); CCISS and DataBC's current map can name a different variant at the same
  point (CWHxm2 vs CWHdm2 above). The panel shows the CBST map's variant and says so.
- A block spanning several variants: the library does the tool's intersection (`selectForCutblock` takes
  up to three sites), but the panel looks up one point. Variants from a block polygon would need the
  BEC map's polygons over the block.
- CCISS species codes map to CBST's by the rule above; Ac, Mb and other broadleaves have no CBST table.
- The ILCR mapping from PGMaps' ledger to Schedule 10 is a proposal: in particular whether supply haul
  of fill counts as stabilizing, and where structures inside new construction are split out.
- ILCR's Schedule 10 road-group lookup (TSA / TSB / TFL to road group) was not ported.
