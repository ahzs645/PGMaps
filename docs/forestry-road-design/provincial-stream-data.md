# Provincial stream evidence and reports

In **Terrain → Streams**, **Load BC streams & evidence** queries the active road with a
500 m margin. Before drawing the first road, a regional project uses its terrain bounds.
The five sources start together. The checked stream inventory puts the reaches on the map
as soon as it is ready. Fish observations, community watersheds and each set of measured
widths appear independently after their checks pass. Opening a crossing keeps the load running.

If the stream inventory fails, the existing project stays intact. If another source fails
or the load is cancelled, the project keeps only the sources that finished their checks.
**Retry missing sources** requests the outstanding sources over the original bounds.
Use a fresh load to change the query area. Changing the active road or its points stops
outstanding work so that a late answer cannot replace a different corridor.

| Source                                                                                                                        | What appears                                               | What it establishes                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Freshwater Atlas stream network](https://catalogue.data.gov.bc.ca/dataset/92344413-8035-4c08-b996-65a9b3f62fca)              | Stream reaches in the existing stream list and plan        | Published flow-network arcs, including observed, inferred and constructed arcs. These are not surveyed banks, measured channel widths or riparian classes.                                                 |
| [Known BC fish observations and distributions](https://catalogue.data.gov.bc.ca/dataset/aca81811-4b08-4382-9af7-204e0b9d2448) | Violet points with species, observation date and waterbody | A source observation at its published location. A nearby point is not automatically assigned to a reach. An empty result cannot establish fish absence.                                                    |
| [Community watersheds — current](https://catalogue.data.gov.bc.ca/dataset/bc57faf7-23e4-43fe-918a-e999936dbafa)               | Amber polygon outlines with designation metadata           | Published designated boundaries. An empty query is not automatically converted to an outside-watershed assessment.                                                                                         |
| [PSCIS assessments](https://catalogue.data.gov.bc.ca/dataset/7ecfafa6-5e18-48cd-8d9b-eae5b5ea2881)                            | Measured widths under the streams they lie near            | The channel width a crew measured downstream of a culvert, the assessment date, whether they saw fish and whether the location is confident. Measured fields only: no stream, road, crew or company names. |
| [Stream inventory sample sites (FDIS)](https://catalogue.data.gov.bc.ca/dataset/e616864b-8991-42d1-a2f9-4d4402c32be8)         | Measured widths under the streams they lie near            | The channel width at a sample site, the survey date, gradient, and whether the crew found a visible channel and judged it intermittent. Measured fields only.                                              |

The source registry is `BC_STREAM_SOURCES` in `provincialStreamData.ts`. It names the
specific ArcGIS services and fields; it does not depend on a map's layer order. The loader
asks for a complete bounding-box ID inventory, fetches explicit bounded pages of those IDs,
verifies each returned page, then repeats the inventory. A duplicate, missing or additional
record rejects that source. This detects inventory changes and truncated pages. It is not
a transaction across the provincial services and cannot detect an attribute edit that
leaves the ID inventory unchanged.

PSCIS is the exception: it is read from DataBC's WFS view `WHSE_FISH.PSCIS_ASSESSMENT_SVW` in one
query sorted by `OBJECTID`, asking for one record more than the limit to tell when the box holds too
many (`loadPscis` in `bcStreamData.ts`). Its ArcGIS layer (`bcgw_pub_whse_fish/MapServer/15`) served
10,000 of the view's 19,905 assessments on 2026-12-17: 72 of 477 in a box round Prince George. The
other four sources' ArcGIS layers hold as many records as their WFS views, or have none (FDIS). PSCIS
records keep the view's `OBJECTID`, which differs from the ArcGIS layer's that projects loaded earlier
hold; **Source record** opens a PSCIS record by its stream crossing ID, which both share.

## Measured widths and the class they give

A stream's assessment lists, under **Measured widths nearby**, the PSCIS and FDIS records within
150 m of its line, nearest first (`fieldWidths.ts`, `FieldWidthsPanel.tsx`). Each line gives the
source and date, the width (or "no visible channel"), its distance from the line, any intermittent,
gradient or fish-seen note, and the FPPR s. 47 class the width would make both ways: fish-bearing or
in a community watershed (S1-B to S4), and neither (S5 or S6), from the same rules as an entered
width (`streamClass.ts`). Where the records nearby give different classes the panel says so.

**Use** writes that width to the stream's **Channel width**, **Measured from: From a source
dataset**, with the measurement's date, on the reviewer's click only. It sets no class and no fish
status; a reviewed class then reads **Needs review**, as for any width change. A record is kept at
its published point and is not assigned to a reach: the nearest line need not be the stream the
crew measured, and a channel changes over the years. The **Source record** link opens the record
with the same measured fields. On the map the records are teal dots
(`ProvincialStreamLayers.tsx`); a dot's popup gives the width, source, date and the class pair.

Why a measured width: round Prince George the pipe installed at 507 PSCIS culverts followed the
crew's channel width (r 0.60) more closely than the drainage area (0.39), and the width read from
1 m LiDAR gave the crew's width class for 8 % of 404 measured channels. A PSCIS and an FDIS width
measured within 150 m of each other gave the same class for 96 of 139 pairs (69 %)
([research note](../research/lidar-water-features-2026-12-16.md#field-truth-at-scale-550-tiles-fdis-reaches-and-pscis-culverts)).
A query saved before these sources were loaded has no widths; load again to add them.

## Evidence stays separate from decisions

Imported FWA reaches start **Unassessed**. `STREAM_ORDER` is a network attribute, not an
S1–S6 class. The loader never writes fish absence, channel width, a reviewed class, a
crossing structure, or an engineering approval. Use the stream assessment to record those
decisions and their evidence explicitly.

Each FWA part retains the source service `OBJECTID`, retrieval time, query bounds, flow
arc type, blue-line key, watershed code, stream order, source and feature code when supplied.
The service does not expose a permanent linear-feature key in this layer. Its `OBJECTID`
is therefore treated as service-scoped provenance, not a promised permanent identifier.
The source-record link lets a reviewer inspect the current published record.

A refresh replaces matching source geometry and metadata while retaining the user's name,
assessment and crossing settings. A changed reach makes a recorded assessment stale through
its geometry fingerprint. Earlier reaches remain in the project when the query area changes
or a source record disappears; this preserves the user's work and is not a synchronized
deletion of provincial records. Their older retrieval dates remain visible. Fish and watershed
context and the query summary describe the latest query with verified stream lines. The panel
warns when the active road extends outside that saved query. While the query is incomplete,
the project records `partial-query` with no count for an unchecked source. Only a successful
empty inventory gets a zero. Reports identify missing sources. A retry keeps the original
query date and the verified records. Older complete queries without width records still open.

## Portable outputs

**Save project JSON** retains all source metadata, fish points and watershed polygons as
optional fields in `pgmaps-road-project-v1`. Older projects remain valid. The loader also
checks the complete merged project against its existing 500-context-feature and 50,000-vertex
limits; a valid source query can still be too large for a project that already has many features.

**Data & design** provides:

- **Stream register CSV**: one row per retained reach, with source, suggested and recorded
  classes in separate columns, review status, widths and evidence, source provenance, and
  crossings by road and chainage. Formula-leading user text is escaped for spreadsheet use.
  Save & export greys it out until the project has a stream.
- **Fish & watershed GeoJSON**: the latest query's fish points, designation polygons and
  measured channel widths (`kind: measured-channel-width`), including observation and
  measurement dates, catalogue URLs, retrieval time and bounds. FWA reaches travel
  with the ordinary project GeoJSON, including their source metadata.
- **Report HTML**: a stream register, active-road crossing stations, assessment evidence,
  outstanding work, source counts and query coverage. The report distinguishes nominal
  regulatory slope-distance widths from preliminary horizontal map screening areas.

Exported source metadata records what was loaded; it does not certify that the province's
inventory or the project's stream context is complete. No mapped crossing and no returned
fish record are both compatible with an actual watercourse needing field assessment.

## Limits and budgets

| Limit                                                                             | Enforced by                                                                                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 500 m margin around the active road                                               | `streamQueryBounds`, `provincialStreamData.ts`                                                                      |
| 0.12° maximum longitude and latitude span; larger queries fail without clipping   | `MAX_STREAM_QUERY_SPAN`, `provincialStreamData.ts`                                                                  |
| 450 FWA source records and 450 retained line parts per query                      | `MAX_PROVINCIAL_STREAM_FEATURES`, `provincialStreamData.ts` / `normalizeProvincialContext`                          |
| 1,000 fish observations                                                           | `MAX_PROVINCIAL_FISH`, `provincialStreamData.ts`                                                                    |
| 40 watershed source records                                                       | `MAX_PROVINCIAL_WATERSHEDS`, `provincialStreamData.ts`                                                              |
| 1,000 PSCIS assessments and 1,000 FDIS sample sites                               | `MAX_PROVINCIAL_FIELD_WIDTHS`, `provincialStreamData.ts`                                                            |
| Measured widths listed under a stream: within 150 m of its line, six shown        | `FIELD_WIDTH_NEAR_M`, `fieldWidths.ts`; `MAX_LISTED`, `FieldWidthsPanel.tsx`                                        |
| 50,000 FWA vertices; 10,000 vertices per line; 50,000 watershed vertices in total | `MAX_PROVINCIAL_VERTICES` and `normalizeProvincialContext`, `bcStreamData.ts`; `polygon`, `provincialStreamData.ts` |
| 150 IDs per page                                                                  | `STREAM_QUERY_PAGE_SIZE`, `bcStreamData.ts`                                                                         |
| 8 MiB cumulative response bytes per source, including its ID inventories          | `MAX_STREAM_RESPONSE_BYTES`, `bcStreamData.ts`                                                                      |
| 120 seconds per source, with independent cancellation on timeout                  | `STREAM_QUERY_TIMEOUT_MS`, `bcStreamData.ts`                                                                        |
| Stream lists over 50 visible rows use the shared virtual list                     | `StreamsPanel.tsx` / `VirtualResultList`                                                                            |

These are browser workload limits. They do not change source coordinates or simplify source
geometry. Use a shorter active road or import a reviewed local dataset when the service
response exceeds a limit.

## Checks

`provincialStreamData.test.ts` exercises paging, repeated inventories, malformed and truncated
responses, the service's successful empty `objectIds: null` response, cancellation, source
failure, saved-project round trips, identity conflicts and stale assessments on refresh.
`fieldWidths.test.ts` and `FieldWidthsPanel.test.tsx` check the distance to the line, the classes a
width gives and that only **Use** writes one. `streamReports.test.ts` checks class separation, provenance, escaping and road/station records.

`tests/e2e/forestry-road-provincial-streams.spec.ts` loads stubbed services through the actual
page, checks rendered MapLibre source data, downloads a project and report, delays a source,
retries that source after failure, and checks phone-width controls. It is included by the existing manually dispatched
**Verify forestry road design** workflow. The source check recorded in
[`provincial-query-check.json`](../research/stream-planning/provincial-query-check.json)
is a live HTTP query, not browser acceptance evidence.
