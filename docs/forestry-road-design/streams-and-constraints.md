# Streams, constraints and terrain profiles

**Terrain** keeps these three jobs apart. **Streams** holds each reach and its evidence, **Constraints**
holds areas the road keeps out of or pays to cross, and **Terrain profiles** holds saved ground profiles
and samples any mapped line. Opening a stream shows its assessment; **View terrain profile** is an action
inside that view.

## Importing streams and areas

**Streams → Import** reads GeoJSON, a zipped shapefile, KML or KMZ. It imports lines as streams
without asking only when the file reads as stream data: Freshwater Atlas attributes, or a file or
features called stream, creek or river. Otherwise it asks what the lines, polygons and points are
before anything is added, because a stream draws a riparian screen and prices a crossing, and an
avoidance area blocks route search. A cutblock, a road line or a property boundary given to this
picker is offered as what it is. A polygon becomes an **Excluded** constraint only when **Avoidance
area** is chosen. Feature names come from the file. See
[Bringing spatial files in](exports-and-project-files.md#bringing-spatial-files-in).

## B.C. riparian class

`streamClass.ts` suggests a class from the Forest Planning and Practices Regulation, section 47, read
from the consolidation current to 3 November 2026. A suggestion is a planning aid and never a
determination. The rules are pure, so a change to them is checked by `streamClass.test.ts` alone.

| Class | Applies when                                                       | Reserve | Management | Total |
| ----- | ------------------------------------------------------------------ | ------- | ---------- | ----- |
| S1-A  | Fish or community watershed; 1 km average width 100 m or more      | 0       | 100        | 100   |
| S1-B  | Fish or community watershed; width over 20 m, not S1-A             | 50      | 20         | 70    |
| S2    | Fish or community watershed; 5 m to 20 m                           | 30      | 20         | 50    |
| S3    | Fish or community watershed; 1.5 m to under 5 m                    | 20      | 20         | 40    |
| S4    | Fish or community watershed; under 1.5 m                           | 0       | 30         | 30    |
| S5    | Not a fish stream and outside any community watershed; over 3 m    | 0       | 30         | 30    |
| S6    | Not a fish stream and outside any community watershed; 3 m or less | 0       | 20         | 20    |

Widths are minimums on each side, in **slope distance** from the stream channel bank, with the
management zone beyond any reserve. Where an active flood plain is wider than the management zone, the
zone extends to its outer edge. The regulation's minister-specified reserve on S1-A, and other planning
provisions, are not modelled.

- **Missing evidence stays missing.** S5 and S6 need fish absence supported and a location confirmed
  outside community watersheds, so an unresolved stream has no class. With only a width known, the panel
  shows both outcomes.
- **Fish status is not derived.** The regulation's fish-stream definition includes a gradient under 20%
  with exceptions, so slope alone does not settle it, and no record of fish is not evidence of absence.
- **Three classes are kept apart:** the one a source file supplied (`importedClass`), the one the rules
  give, and the one a person recorded (`reviewedClass`). A source class is read only from an explicit
  `riparianClass` property: a column called `class` could mean anything, so it is ignored.
- **A review records what it rested on.** Changing the width, fish or watershed status, the 1 km average,
  reach geometry or rules version reads as **Needs review**. Restoring the same inputs and rules clears it.
- **Older projects** open with their streams unassessed.

## Reading stream evidence

Select a mapped crossing on the plan or profile to open its road, station and remaining checks.
Open **Stream assessment** to enter evidence or **Route treatment** to review a condition.
Choosing **Classify** in Design checks opens the first outstanding crossing on the active road
with the assessment expanded. A stream row opens the crossing nearest the selected station
on the active road. Hover over, focus or
tap an information button for the rule behind a value. Open **FWA source** for the provincial record
or **Nearby widths** to compare field sites and use a measurement. A difference in the fish-stream
classes stays visible even when the records are folded.

Choose a road and station for both **Read at the crossing** and **Read fish access**.
The selector lists every crossing of the reach. Changing the selection also changes
the active road and moves the station on the plan and profile.
Each read starts only when requested. Changing crossings updates the requested results together.
The station beside each result uses that road’s stationing. If no road crosses the stream, **Read
on stream** and fish access use the middle vertex of the mapped line.

The result shows the likely structure, pond exception where relevant, upstream figures and any
incomplete reads. **Crossing details** holds the original service errors, network identifiers,
watershed outline, rules and credits. **Fish details** holds observation codes, segment information,
width source and credits. Opening the details changes no project value.

## Fish access and modelled width (bcfishpass)

A provincial (FWA) stream offers **Read fish access** below the crossing check
(`FishAccessPanel.tsx`, `fishAccess.ts`, `fishAccessService.ts`, read through `state/fishAccess.ts`).
The result is available for the visit and never sets a class, fish status or `reviewedClass`.

- **bcfishpass, live.** `bcfishpass.streams_vw` on the public FWA API (pg_featureserv, any origin), on
  the stream's own blue line within 60 m of the point: access for salmon (any and each species),
  steelhead, bull trout and westslope cutthroat (not modelled, natural barrier downstream, modelled
  accessible, observed), the human-made barriers, dams and remediated crossings downstream, and the
  species observed upstream and downstream. ODbL: the panel prints bcfishpass's attribution.
- **Modelled width beside it** (`modelledWidth.ts`): bcfishpass's width from the segment's upstream area
  and precipitation, with the range holding half of crew widths and a warning near a class edge.
  **Use estimate** saves it as the channel width with basis **estimate** on the reviewer’s click.
- **The provincial copy when bcfishpass does not answer.** The province's salmon and steelhead
  accessibility model (OGL-BC), cut to the answer at a crossing by bcdatamapper
  (`datascrapers/bc/fish-access`): per watershed group, each blue line's route measures where access
  changes, 24 MB for B.C. against the source's 7 GB. The panel finds the crossing's measure from the
  FWA segment's `DOWNSTREAM_ROUTE_MEASURE` plus the distance along its line (FWA lines run upstream), so
  only streams loaded since these fields were read (and a single-part segment) can use it; within 25 m
  of a change the panel says so. Served at `/data/fish-access/v1/` on the bcdatamapper data site; until
  that folder is published, the fallback reports that it cannot read the copy.
- **Checked.** Every one of the provincial model's 4.26 million pieces reads back from the copy with its
  own answer (bcdatamapper `validate-fish-access.py`). On 120 FWA segments round Prince George, the copy
  and live bcfishpass gave the same salmon and steelhead answer on all 107 that bcfishpass models; the
  other 13 were inferred connection lines (FWA edge type 1400), which neither models.

Both public APIs on that host (`fwaApi.ts`: `/fwa` and `/bcfishpass`) sit behind a cache that keeps the
first answer's headers for each URL: a URL first fetched without an `Origin` (a script, a server) is
cached without `Access-Control-Allow-Origin`, and browsers then refuse it. Every read the page makes
adds `client=pgmaps` (`fwaApiUrl`), a parameter the servers ignore, so the page's URLs are cached only
from browsers. Scripts that read these URLs should send an `Origin` header.

## At the crossing (FWA)

**Read at the crossing** shows what the Freshwater
Atlas and the structure records say at the chosen crossing (`CrossingContextPanel.tsx`,
`fwaCrossing.ts`, `crossingStructure.ts`, `crossingContextService.ts`, read through
`state/crossingContext.ts`). Evidence for the reviewer for the visit: it never sizes a culvert, changes
a modelled flow or places a structure, and it is not saved in the project.

- **Watershed above the crossing.** fwapg's `fwa_watershedatmeasure` (Simon Norris, MIT) on the public
  FWA API: the atlas's fundamental watersheds above the point, the one the point falls in cut at the
  point on a DEM, with a link to its outline. The point's place on the network is the stream's own blue
  line and measure (as fish access finds it), or `fwa_indexpoint` within 100 m for other streams. It
  sits beside the whole catchment the drainage check reads on the regional DEM (`wholeCatchments.ts`),
  which the culvert check's flows do not use either. Where fwapg returns no watershed at the point (16 of 44
  first-order sites near Prince George), the panel reads the whole stream's at its mouth and says it is
  at most that.
- **Gradient upstream.** `fwa_slopealonginterval`: 100 m intervals over 500 m from the atlas's own
  stream elevations; the first interval, the whole reach and the steepest interval. A reach of 20 % or
  more is pointed out, since FPPR presumes fish only under 20 %. The function takes a whole-number start
  measure: given a decimal it answers an empty list, so the read rounds it.
- **Likely bridge or culvert.** bcfishpass's rules for open-bottom crossings (`modelled_stream_crossings`,
  Apache-2.0, rewritten from their description): a likely bridge when the stream is order 6 or more, is
  mapped through a double-line river or a lake (FWA edge types 1200, 1250, 1300, 1350, 1400, 1450,
  1475; the FWA user guide's table 2), or a recorded bridge is within 15 m: an open Ministry of Transportation bridge (DataBC WFS
  `MOT_ROAD_STRUCTURE_SP`), a PSCIS crossing assessed as open-bottom (its current crossing type and
  subtype only, from DataBC's WFS view `PSCIS_ASSESSMENT_SVW`: DataBC's ArcGIS layer of assessments
  served 10,000 of the view's 19,905, 72 of 477 round Prince George), or a Digital Road Atlas road with structure code B, C, E, F, O, R or V (bcfishpass's
  API's copy of `transport_line`). The atlas publishes no meanings for those codes, so the panel quotes
  the code. Otherwise a likely culvert. Recorded culverts nearby are listed apart, and a source that did
  not answer is named, since the call may then miss a bridge. A railway bridge within 10 m counts too
  (the federal railway network's structure lines, `GBA_RAILWAY_STRUCTURE_LINES_SP`, OGL-Canada).
  bcfishpass's manual fixes, crossings its maintainers retyped by hand, are not rules and are not
  read here.
- **Modelled monthly flow (estimate).** On request (**Read modelled flow**, `WetFlowSection.tsx`,
  `src/lib/watershed/wetFlow.ts`): the FWA stream segment at the indexed point (its
  `linear_feature_id`), then that segment's 1981–2010 mean flow by month from NewGraphEnvironment's
  `wet` (MIT; public S3 Parquet, read by byte ranges, ~1–2 MB a read): PCIC's routed VIC-GL flow and
  wet's own water balance, with wet's default marked. Long-term means, not gauged flow and not a design
  peak: the panel says so and gives wet's own small-basin error. Notes: `docs/research/ng-hydro.md`.
- **Ponds are left out of the lake rule** (added here, not bcfishpass's). When the edge type is one of
  those, the panel reads the line's waterbody from DataBC's WFS with no geometry: the stream segment
  holding the crossing's measure (`FWA_STREAM_NETWORKS_SP`, `WATERBODY_KEY`), then that key's polygons in
  `FWA_LAKES_POLY`, `FWA_WETLANDS_POLY`, `FWA_MANMADE_WATERBODIES_POLY` and `FWA_RIVERS_POLY`, their
  `AREA_HA` summed (`readWaterbody`). A lake, wetland or man-made waterbody under 1 ha
  (`SMALL_WATERBODY_HA`) does not make the crossing a likely bridge, and the panel says the rule was left
  out; a double-line river counts at any size, and so does a recorded bridge at a pond. If the waterbody
  cannot be read, bcfishpass's rule applies as it is and the panel says so. Found on the training road
  near Prince George, whose crossing of a 0.13 ha pond (waterbody 329549259, edge type 1400) was called a
  likely bridge.
- **bcfishpass's recorded crossing.** For a provincial stream, the nearest crossing bcfishpass records on
  the same stream within 50 m, from bcdatamapper's snapshot of its crossings (`fishPassageCrossings.ts`,
  `datascrapers/bc/fish-passage-crossings`, per watershed group at `/data/fish-passage-crossings/v1/`,
  up to 1.2 MB a group, read once a session; ODbL): modelled or PSCIS, culvert or open-bottom and why
  (its manual fixes included), and whether it is a barrier. It is an existing crossing, possibly
  another road's. Matched round Prince George, 98 of 103 PSCIS crossings on the network found their own
  record and 5 a neighbouring one. Until that folder is published the panel says it could not read it.
- **Checked near Prince George** (live, against crew records, 2026-12-17). Gradient: at 73 FDIS sites
  within 30 m of an FWA stream, the first 100 m was within 2 points of the crew's gradient at 62 % and
  within 5 at 92 % (bcfishpass's segment gradient 70 % and 88 %); these sites are gentle (crews up to
  9.5 %), so the 20 % note was not exercised. Watershed: at 28 sites the area at the point was within
  10 % of bcfishpass's segment upstream area at 64 % and within 25 % at 79 %, always smaller where they
  differ (bcfishpass's is at the segment's downstream end); crew widths follow it (r 0.72 in log). Likely
  structure, on 626 PSCIS crossings round Prince George with PSCIS's own record left out: 98 % of
  culverts were called culverts, 49 % of PSCIS bridges and none of the 111 wood boxes were called
  bridges. Of the missed bridges, 76 of 89 had no road atlas bridge code within 100 m: the structure
  records are thin on resource roads, so **Likely culvert** is weak evidence there, and a PSCIS
  assessment, where one exists, is the better record. Against bcfishpass's own calls on its modelled crossings
  round Prince George (its crossings snapshot, 203 open-bottom and 300 of 6,457 culverts), the rules
  gave the same answer on all 300 culverts and on all 134 open-bottom crossings typed by a rule read
  here; the rest were 62 manual fixes and 4 railway bridges, read since.

- **Seen live on the training road** (Prince George, 2026-12-17, every read live; screenshots taken
  with Playwright, not kept). Of the road's four FWA crossings: the pond above; a stream whose
  watershed fwapg cut only at its mouth (at most 461 ha), gradient 5.6 % over the first 100 m, likely
  culvert, bcfishpass's modelled width 1.3 m; a first-order stream (at most 46 ha, likely culvert); a
  stream fwapg can cut no watershed for at all (empty at
  the crossing, an error at the mouth: the panel now says both), gradient 7.5 % rising to 10 %, with
  bcfishpass's modelled public-road culvert 26 m away recorded as a potential barrier. The crossing types
  bcfishpass calls `ROAD, DEMOGRAPHIC` and `ROAD, RESOURCE/OTHER` read as "public road" and "resource
  road". The full write-up, with sources: `docs/research/crossing-reads-prince-george-2026-12-17.md`.

## Channel read from the terrain

Opening a stream that a road crosses shows **Terrain sections** below the crossing results
(`NaturalChannelPanel.tsx`, `culverts/naturalChannel.ts`). For the selected crossing it
cuts a straight section of the existing ground square to the stream, 20 m upstream of the crossing
along the stream line so road fill is not read as channel, 20 m either side of the line, at the
terrain's own cell or point spacing (`terrainResolution`), never finer. Upstream is the line's
higher end on the terrain; where the terrain cannot tell, the line's own order is used and the
reading says so. A gap in the terrain stays unknown. When no section yields a width and there
are no culvert checks, open **Terrain sections** to inspect the sketches and reasons. A missing
width is flagged even when the sections are folded.

From the section it reads a **candidate bankfull** width, mean and maximum depth, area and
width-to-depth ratio:

- **Thalweg.** The lowest ground within ±8 m of the stream line. Samples within 3 cm of it are
  tied; the run of tied samples nearest the line is taken, never simply the first lowest sample,
  so a side pocket as deep as the channel is not chosen. Ground still falling at ±8 m means the
  mapped line is off the channel, and nothing is read.
- **Bankfull** is the first bench: the lowest stage, at least 0.15 m above the thalweg, where the
  waterline's top width grows at least 20 m per metre of rise (ground flatter than 1 in 10 each
  side) and at least three times the median rate below it: the first peak of the bench index
  (Riley, S.J. 1972, J. Hydrology 17: 23-31). The water spreads only through ground connected to
  the thalweg. The width-to-depth minimum (Wolman, M.G. 1955, USGS Prof. Paper 271) is reported
  beside it; where the two disagree by more than 0.1 m of stage the reading says so.
- **Not read** when the water would reach a gap or the section's end before a bench, or no bench
  is found within 4 m. Every figure is then blank, never zero.

Read on LidarBC's 1 m DEM, the first bench is usually the valley floor, not the channel. Against
404 crew-measured widths round Prince George (PSCIS culvert assessments and FDIS stream sample
sites) the reading was a median 6 to 16 times the channel under 1.5 m wide and gave the crew's
FPPR width class for 8 % of them, with nothing in the reading to tell those apart from the wide
channels it reads well
([research note](../research/lidar-water-features-2026-12-16.md#field-truth-at-scale-550-tiles-fdis-reaches-and-pscis-culverts)).
So from terrain coarser than 0.5 m the reading and its sketch are shown, but the width is not
offered: measure the channel in the field, or use a recorded width.

Flags:

| Flag                | When                                                                | Effect                                                     |
| ------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------- |
| Too coarse          | Cells wider than a quarter of the width found; or, unread, over 2 m | **Use** is off; the 3 × area check is not assessed         |
| Unresolved          | Cells over 0.5 m (LidarBC's 1 m DEM included)                       | **Use** is off; the 3 × area check is not assessed         |
| Level bed           | The bed is level within 1 cm for 2 m and 3 samples or more          | Depth and area are lower bounds ("at least")               |
| Gap                 | Samples with no ground                                              | Stated; a reading the water reaches it through is not read |
| Indicators disagree | Width-to-depth minimum more than 0.1 m of stage from the bench      | Stated; read the section sketch before using the width     |

**Use** writes the width, rounded to 0.1 m, to the stream's **Channel width** with **Measured
from: Estimate** and today's date, on the reviewer's click only. Nothing else changes, and no
class is set: the width then goes through the class rules like any entered width, and a reviewed
class reads **Needs review**, as for any width change.

Under each reading, the stream culverts placed at that crossing get the two screens of
[Culverts](culverts.md#natural-channel-screens), 3 × the high-water area and the stream width ratio,
with this reading's area and width.

**How far to trust it.** On 1 m LiDAR each bank is placed to within about a cell (a 4.85 m
synthetic channel reads 5.95 m on 1 m cells and 5.0 m on 0.25 m cells), so a channel narrower than
about 4 m (four cells) is flagged and not offered. That covers most S4 and S6 streams and the 1.5 m
S3/S4 break: those widths need a field measurement. LiDAR rarely returns the bed under water, and
a hydro-flattened DEM is level there, so depth and area are usually lower bounds. Overhanging
canopy, undercut banks and logs in the channel are not seen. Bankfull is a geomorphic stage, not
the channel width averaged over a reach that FPPR s. 47 and the Riparian Management Area
Guidebook mean, and not the high-water width a crew reads from vegetation and sediment (EM 3.6.7).

## Cost groups

The Design tab's **Crossing prices** used to call its price label a class. It is a **cost group**: a name
for a price you choose. It has no link to the riparian class, and saved groups keep their meaning.

## Riparian areas on the map and in search

`riparian.ts` draws the class's reserve and management widths as **preliminary horizontal screening
buffers**. The outer search envelope is channel half-width + reserve + management. The reserve band
includes the channel half-width; the outer management envelope includes the inner band. Colours and
legend entries distinguish reserve, management and unresolved extent. Hiding streams hides these map
bands but never disables their route constraints.

The plan and the block sheets draw the screen **dissolved by band** (`mergeRiparianZones`,
`riparianDisplay.ts`): reserve first, then management outside the reserve, then the unresolved
screen outside both, so overlapping reach buffers show one outline and one hatch. Only the drawing
is merged. The riparian register, route screening, Review's riparian row and exports keep each
reach with its own class, width and source, and clicks on the plan never read the drawn zones.
Round caps use a conservative polygon approximation (less than 0.5% outward allowance), so chords
between cap vertices cannot open small gaps inside the nominal horizontal screen.

These polygons are not surveyed banks, slope-distance boundaries or a complete legal riparian area.
They cannot establish active floodplain boundaries or a minister-specified S1-A reserve. Missing channel
width remains missing. An unresolved/stale class receives a clearly labelled **100 m horizontal screening
allowance** beyond the estimated bank, or beyond the mapped centreline if width is unknown. This is an
application screening assumption, not a statutory width or a guarantee that all affected land is inside it.
A stale reviewed class is not reused to narrow the screen. The 1 km stream/active-floodplain average input
is available even for a narrow channel.

Every stream defaults to **conditional, pending review** for its riparian area. A class review and a
conditional-use review are separate decisions. Reviewing a class does not permit a route through its
area. A recorded conditional-use review can enable a preliminary crossing, while unresolved evidence
remains visible. Global "forbid stream crossings" still blocks the stream even after such a review.

## Explicit constraints

| Treatment             | Search behavior                                                            | Meaning                                                                       |
| --------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Excluded              | Blocks the polygon interior and boundary                                   | Keep the route outside the area.                                              |
| Conditional           | Blocks until a complete current condition review exists                    | Condition, reviewer, date and evidence are recorded for the current feature.  |
| Avoid where practical | Adds the entered positive CAD-equivalent penalty per metre inside the area | Steers the search toward detours; the penalty is not a construction estimate. |
| Additional cost       | Adds the entered CAD allowance per metre inside the area                   | A planning cost assumption; it does not grant permission.                     |

Conditional reviews bind to geometry, stream evidence, current rules and treatment/condition inputs.
Changing any of these makes the review stale and blocks search again. The record is a planning decision,
not an authorization, permit or proof that every measure has been implemented. It can be cleared explicitly.

`ContextFeature.constraint` stores area treatment and `riparianPolicy` stores stream-area treatment.
Absent area policy retains the legacy convention: no `routeCostPerM` is excluded and an explicit number
is additional cost. An explicit policy takes precedence. Both policies and review evidence survive project
JSON and context GeoJSON. `crossingGroup` remains unrelated to class or treatment.

Both terrain-cost and corridor search use the same expanded polygons. Corridor penalties convert CAD/m
to equivalent route metres using `constraintCostBasePerM` (default 100 CAD/m). Polygon holes are retained.
Final fitted-centreline checks use geometry intersection, including crossings between sampled vertices,
so a later fitted route cannot silently re-enter an excluded or pending area. Search allowances, crossing
structure estimates and conditional review evidence remain distinct.

Terrain-route candidates report `cost` (the search model's CAD allowances), `avoidancePenalty`
(nonfinancial CAD-equivalent penalty) and `searchScore` (their sum) separately. Routes and FSR target
comparisons rank by `searchScore`; the displayed model cost excludes avoidance penalties. Corridor
optimization's existing `cost` remains an equivalent-route-metre score, not a monetary estimate.
