# Crossing reads near Prince George (2026-12-17)

What the road designer's **At the crossing (FWA)** and **Fish access** panels read, checked on live data in
a box round Prince George (lon -123.3 to -122.2, lat 53.6 to 54.3) and on the training project's road. The
panels and their rules are described in `docs/forestry-road-design/streams-and-constraints.md`; this note
holds the numbers, where each came from, and what was found on the way. Scripts and raw answers stayed in a
scratch folder and are not kept; every figure below is what they printed.

## What was built

From a survey of Simon Norris's public repositories (smnorris on GitHub), five pieces:

| Piece                                                                                                                           | Where                                                                            | Licence of what it uses            |
| ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------- |
| Watershed above a crossing and gradient upstream, from fwapg's functions on the public FWA API (`features.hillcrestgeo.ca/fwa`) | `fwaCrossing.ts`, `crossingContextService.ts`                                    | fwapg MIT; FWA data OGL-BC         |
| Likely bridge or culvert, after bcfishpass's open-bottom rules, rewritten                                                       | `crossingStructure.ts`                                                           | bcfishpass Apache-2.0 (rules only) |
| bcfishpass's recorded crossing at the point, from a bcdatamapper snapshot                                                       | `fishPassageCrossings.ts`; bcdatamapper `datascrapers/bc/fish-passage-crossings` | ODbL (bcfishpass), OGL-BC          |
| Integrated roads for the Prince George area, after `bcgov/CE_integratedroads`                                                   | bcdatamapper `datascrapers/bc/integrated-roads` (committed, not published)       | OGL-BC sources only                |
| An evaluation of `bcgov/bcdata_py` for new Python scrapers                                                                      | bcdatamapper `docs/bcdata-evaluation.md`                                         | Apache-2.0                         |

Fish observations (`bcfishobs`) were not published: the fish access panel already reads observations up and
downstream from bcfishpass's `streams_vw`, and the scraper's output licence is unsettled.

## Accuracy against field records

Field records are DataBC's: FDIS stream sample sites (crew gradient and channel width) and PSCIS assessments
(crossing type), read from DataBC's ArcGIS layers and WFS.

| What was read                                                                                                 | Compared with                              | Result                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gradient over the first 100 m upstream (73 FDIS sites within 30 m of an FWA stream)                           | The crew's gradient                        | Within 2 points at 62 %, within 5 at 92 %, median error 1.4 points. bcfishpass's segment gradient: 70 % and 88 %                                                                                                              |
| Watershed above the point (44 FDIS sites on the network)                                                      | bcfishpass's upstream area for the segment | All 44 got an area (16 only at the stream's mouth, an upper bound). Within 10 % at 64 %, within 25 % at 79 %; always smaller where they differ                                                                                |
| Watershed area as a width predictor                                                                           | Crew channel widths                        | r = 0.72 on log scales. bcfishpass's modelled width against crews: median factor 1.00, 93 % within 1.5x                                                                                                                       |
| Likely bridge or culvert (626 PSCIS crossings, lon -125 to -121, lat 53 to 55.5, PSCIS's own record left out) | PSCIS's crossing type                      | 98 % of culverts called culverts; 49 % of bridges, 0 of 111 wood boxes and 2 of 26 pipe arches called bridges. 76 of the 89 missed bridges had no road atlas bridge code within 100 m: the records are thin on resource roads |
| The same rules on bcfishpass's own modelled crossings (203 open-bottom, a sample of 300 of 6,457 culverts)    | bcfishpass's call                          | Same answer on all 300 culverts and all 134 open-bottom calls made by a rule read here. The rest were 62 manual fixes and 4 railway bridges (railways are read since)                                                         |
| Recorded-crossing match (120 PSCIS crossings placed on the network)                                           | The PSCIS record                           | 98 of the 103 on the network matched their own record, 5 a neighbouring one; 17 were off the network                                                                                                                          |

Speed from this container: a gradient read about 0.1 s, a watershed median 3.1 s (outline median 13 kB,
largest 539 kB); 626 crossings' structure reads in 33 s.

## Seen live on the training road

The training project (`?example=training`) lies near Prince George, so loading BC streams gives real FWA
streams. Its road crosses four. Every read below was live:

- A 0.13 ha pond (FWA waterbody 329549259, a construction line of edge type 1400 through it). bcfishpass's
  rule called it a likely bridge. That led to the pond exception below.
- A stream fwapg cut no watershed for at the crossing: at most 461 ha at its mouth; gradient 5.6 % over the
  first 100 m; likely culvert; bcfishpass's modelled channel width 1.3 m, near the 1.5 m class edge.
- A first-order stream: at most 46 ha; likely culvert.
- A stream fwapg can cut no watershed for at all: empty at the crossing and an error (HTTP 500) at the
  mouth. Gradient 7.5 % rising to 10 %. bcfishpass records a modelled public-road culvert 26 m away as a
  potential barrier.

Two wording fixes came from this: bcfishpass's `ROAD, DEMOGRAPHIC` and `ROAD, RESOURCE/OTHER` read as
"public road" and "resource road", and a failed watershed at both points says so rather than only the status.

## The pond exception

A crossing whose FWA line runs through a lake, wetland or man-made waterbody under 1 ha is no longer a
likely bridge for that reason alone (`SMALL_WATERBODY_HA`); a double-line river counts at any size, and a
recorded bridge still counts at a pond. The waterbody comes from DataBC's WFS with no geometry: the stream
segment's `WATERBODY_KEY`, then that key's polygons' `AREA_HA`.

Its effect on bcfishpass's own calls in the box: of 203 modelled open-bottom crossings, 63 rest at least in
part on the edge type; their waterbodies are 40 rivers, 13 wetlands, 7 lakes and 3 man-made. Seven are
waterbodies under 1 ha (0.04 to 0.74 ha) with no other reason, and the panel now calls them culverts. All
seven are first- or second-order streams under resource roads. None has a PSCIS assessment within 280 m, so
no field record says which call is right. The non-river waterbodies' areas run 0.04, 0.16, 0.18, 0.3, 0.4,
0.45, 0.74, then 1.04, 1.24, 1.63 ha and up to 15 ha: 1 ha sits in a gap, but the threshold is a judgment,
not a fit.

## Problems found in the services

- **fwapg's gradient function** returns an empty list unless the start measure is a whole number of metres.
  The read rounds it.
- **fwapg's watershed function** returned nothing at 16 of 44 first-order sites; at those the panel reads the
  whole stream's watershed at its mouth and labels it an upper bound. On one stream on the training road it
  also fails at the mouth (HTTP 500).
- **The FWA API's cache and CORS.** The hillcrest server caches its first answer to a URL, headers included,
  so a URL first asked without an `Origin` header is served to browsers without the CORS header. Every
  browser read adds `client=pgmaps`, so its answers are cached apart.
- **PSCIS on ArcGIS is capped.** DataBC's ArcGIS layer of PSCIS assessments serves 10,000 records; the WFS
  view `WHSE_FISH.PSCIS_ASSESSMENT_SVW` has 19,905 (72 against 477 in the box). The structure read and the
  field-width loader both use the WFS view now. Fish observations (382,527) and community watersheds (466)
  on ArcGIS match their WFS counts; the FDIS sites layer (8,696) had no WFS twin to compare.
- **A WFS request stops at 10,000 features** without saying so; paging with `startIndex` and a `sortBy` is
  needed past that (found by the `bcdata` evaluation).
- **DataBC is sometimes slow.** One FDIS query took 16 s, and one stream load from the road designer timed
  out; both answered on a retry.
- **bcfishpass's crossings download** (`bchamp/bcfishpass_crossings.gpkg.zip`) answers 404. The snapshot is
  built from its fish-access model GeoPackage, and its channel widths from a file in its `bchamp/test/`
  folder, six months old.

## Licences checked

From the BC Data Catalogue's API (`catalogue.data.gov.bc.ca/api/3/action/package_search`) on 2026-12-17:

- RESULTS forest cover inventory, Energy Regulator road segment permits and road right-of-way permits: Open
  Government Licence - British Columbia. These are the integrated roads layer's sources.
- Digital Road Atlas, forest tenure road sections and pre-2006 petroleum roads: Access Only. Left out.
- **First Nation Community Locations** (`WHSE_HUMAN_CULTURAL_ECONOMIC.FN_COMMUNITY_LOCATIONS_SP`): Access
  Only, though its download audience is Public and DataBC's WFS serves it openly. bcdatamapper keeps a
  snapshot (`datascrapers/bc/indigenous/snapshot/first_nation_community_locations.geojson`, 208 points), and
  `scripts/ensure-indigenous-data.mjs` copies it into this site for `/dev/acknowledgement`, so it is served at
  `/data/indigenous/first_nation_community_locations.geojson`. Not changed; its licence needs a decision.

## Published data

bcdatamapper's Pages site now serves `fish-access` (24 MB) and `fish-passage-crossings` (47 MB, 236 files,
one per watershed group), 589 MB of its 1 GB in all; `src/config/data-hosts.json` lists both. The integrated
roads layer is committed in bcdatamapper but not published, since no page reads it.

## Not resolved

- What the Digital Road Atlas structure codes B, C, E, F, O, R and V mean: no published table was found, so
  the panel quotes the code.
- The 20 % gradient note was not exercised: the field sites were gentle (crews up to 9.5 %).
- Whether the seven pond crossings are culverts in the field.
