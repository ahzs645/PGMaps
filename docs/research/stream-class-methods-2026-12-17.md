# Riparian class from desk data: published methods tested round Prince George (17 December 2026)

**Question.** Can the road designer suggest a stream's FPPR riparian class (S1–S6) before anyone walks it? A class
needs two things: the channel width, and whether the stream is a fish stream. Others have already built models for
both. This note reviews them and scores the ones whose data is public against crew measurements and fish records round
Prince George.

**Answer, briefly.**

- **Width: a modelled width is a good starting suggestion, about as good as a second crew.** bcfishpass's channel
  width model uses upstream area and mean annual precipitation. It gave the crew's S1–S4 width class at 68 % of 2,561
  stream sample sites, and 62 % of 1,077 culvert assessments. Two crews measuring the same FWA segment agreed on the
  class 72 % of the time (85 pairs). The app's terrain reading from 1 m LiDAR gave the crew's class for 8 % of 404
  channels (`docs/forestry-road-design/provincial-stream-data.md`).
- **The modelled width errs wide, and that is the safer direction.** It reads 1.16× the sample-site widths and 1.54×
  the culvert widths. It called 15–16 % of crew S3-or-wider streams S4, the class with no reserve zone. Refitting the
  same formula on local data removed the bias, but on culvert sites it then called 52 % of them S4.
- **Most of the gain is at the class edges.** Where the prediction is more than 1.5× away from a class edge (1.5, 5 or
  20 m), the class was right 80 % of the time at sample sites and 71 % at culverts. That covers 37–40 % of the sites.
  The rest sit close to an edge and need a field width.
- **Fish status: no published model can declare a stream fish-free here.** Gradient barriers, the province's access
  model and bcfishpass's rules all failed in one of two ways:
  - they called almost every stream a fish stream, as the FPPR presumption does; or
  - they missed known fish.
  - Nearly all fish records (99.9 %) and nearly all sampled streams without a record (98 %) are on reaches under
    20 %. Over 98 % of both have no gradient barrier of 20 % or more downstream.
  - Falls were the main source of misses. 124 records of listed species, almost all rainbow trout, sit above 3 falls
    that stop salmon.
  - The province's salmon access model missed 21 % of the fish records on small streams. Those are resident trout
    above the salmon's reach.
- **What that means for the class.** The app should presume fish unless a crew has found none. It can then suggest S2,
  S3 or S4 from the modelled width, flag sites near a class edge, and never suggest S5 or S6 by itself. That is the
  FPPR's own default, and the data round Prince George gives no grounds to go further.

Scripts: [`scripts/forestry/stream-class-bench/`](../../scripts/forestry/stream-class-bench/README.md). Nothing in
`src` was changed.

## What others have done

| Work                                                                                | What it predicts                                  | Inputs                                                                                                                 | Reported skill                                                                                      | Tested here?                                                          |
| ----------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| bcfishpass (Norris and others, with the Canadian Wildlife Federation)               | Channel width; fish access and habitat by species | FWA network, upstream area, ClimateBC precipitation, gradient barriers (15/20/25/30 % over 100 m), falls, observations | Its documentation says it over-keeps marginal streams; for prioritising, not habitat classification | Width: yes. Access rules: yes, rebuilt from its documented method     |
| Province: Freshwater Fish Habitat Accessibility Model, Pacific salmon and steelhead | Salmon / steelhead access by segment              | bcfishpass outputs                                                                                                     | None published                                                                                      | Yes (salmon; steelhead is not modelled near Prince George)            |
| Fransen et al. 2006 (western Washington)                                            | Upstream limit of fish                            | 10 m DEM: basin area, gradient, elevation                                                                              | 91.9 % of occupied habitat right, 517 streams                                                       | No: coefficients are behind a paywall and fitted on another landscape |
| UPRLIMET, Penaluna et al. 2022 (western Oregon)                                     | Upper limit of coastal cutthroat trout            | Upstream channel length, drainage area, slope over 1 km downstream, elevation                                          | Median error 556 m; a 20 % slope rule 6,708 m                                                       | No: one species, another region                                       |
| Byrd 2014 thesis (northern B.C.)                                                    | Fish / non-fish streams                           | DEM and stream attributes                                                                                              | 65–66 % of fish streams and 79–91 % of non-fish right (abstract only)                               | No: thesis unavailable                                                |
| Cariboo Region stream classification (province)                                     | S1–S6 class as mapped under the 1995 guidebook    | Field and desk classification                                                                                          | —                                                                                                   | No: Custom Download order only; it would be the first S1–S6 truth set |

The FPPR's own rule (s.1, "fish stream") is a test of its own. A stream is a fish stream if a listed species
frequents it. It is presumed one if its gradient is under 20 %, unless it holds none of those species, or sits above a
barrier with no perennial fish habitat or with every reach above it dry at some time of year.

## Data

- **Test area.** 124.0–121.5° W, 53.3–54.6° N. The Fraser side round Prince George, plus the Parsnip, Crooked and
  Muskeg groups on the Peace side.
- **Crew widths.**
  - FISS stream sample sites: 2,907 with a channel width, 2,561 within 60 m of an FWA stream (median 0.9 m). Most are
    1990s reconnaissance inventories.
  - PSCIS assessments: downstream channel width at a crossing, with location confidence `Y`. 1,077 were placed on the
    network through the province's own crossing index. Snapping road points to the nearest stream often hit the river
    beside the road. Only measured fields were requested.
- **Fish records.** FISS fish observations in streams, 2,307 of species listed in the FPPR's fish-stream definition
  (rainbow trout 1,210, chinook 423, mountain whitefish 190, white sturgeon 181, burbot 110, Dolly Varden 73, bull
  trout 60). The layer has no "no fish caught" records.
  - The absence proxy is a sample site with no fish record of any species within 200 m: 2,657 sites. It is weak.
    Many of those sites may have been fished with the catch never entered, so the proxy's column measures how much a
    rule would declare fish-free, not whether that's right.
- **FWA attributes.** Upstream area, mean annual precipitation upstream, gradient, stream order and bcfishpass's
  channel width, from the public FWA API (`features.hillcrestgeo.ca/fwa`).
- **The province's model.** The 7 GB GeoPackage: 172,049 natural barriers (falls, subsurface flow, gradient classes
  15–30 %) and salmon access for 4.3 M segments. The Peace-side groups are not in it, so they are left out of the fish
  tests.

## Method

1. **Width.** For each site, the segment's upstream area and precipitation give four predictions:
   - bcfishpass's formula. It was recovered by regression on the 356 matched segments it had modelled:
     ln w = −5.117 + 0.456 ln(area, ha) + 0.484 ln(precipitation, mm). That reproduces its widths within 12 %
     (residual sd 0.120).
   - The same form refitted on the crew widths. It was cross-validated in 5 folds that hold out whole watershed
     groups.
   - Area alone, refitted the same way.
   - The median crew width for the segment's stream order.

   Each prediction is scored by the ratio to the crew width and by the FPPR class it gives. The fish-stream bands
   are under 1.5, 1.5–5, 5–20 and over 20 m (S1-A's 100 m 1 km average was not tested). The non-fish split is 3 m.

2. **Fish.** Each fish record and absence-proxy site is placed on its FWA segment. Barriers count as downstream if they
   are on the same blue line with a smaller measure, or on a stream whose watershed code is an ancestor of the
   segment's and below its local code (fwapg's rule). The rules scored were:
   - the FPPR presumption (reach under 20 %);
   - no gradient barrier at or over 15, 20, 25 or 30 % downstream;
   - the same with falls and subsurface flow;
   - bcfishpass's resident-species step, where a barrier with a fish record upstream doesn't count. Records were
     split in two random halves, and each half was scored only with barriers cleared by the other half.
   - the province's salmon access.

## Results

### Width

| Model                             | Sample sites: median error | Sample sites: S1–S4 class right | Culverts: median error | Culverts: class right |
| --------------------------------- | -------------------------- | ------------------------------- | ---------------------- | --------------------- |
| Call every stream S4 (no model)   | —                          | 55 %                            | —                      | 65 %                  |
| bcfishpass formula                | ×1.41 (reads 1.16× wide)   | 68 %                            | ×1.74 (1.54× wide)     | 62 %                  |
| Same form, local fit              | ×1.37                      | 71 %                            | ×1.62                  | 71 %                  |
| Upstream area alone, local fit    | ×1.44                      | 69 %                            | ×1.65                  | 69 %                  |
| Median width by stream order      | ×1.47                      | 67 %                            | ×1.67                  | 70 %                  |
| A second crew on the same segment | ×1.53                      | 72 % (85 pairs)                 |                        |                       |

- Sample sites, crew class against bcfishpass class (S4 / S3 / S2 / S1):
  - crew S4: 948 / 448 / 18 / 2
  - crew S3: 150 / 653 / 50 / 3
  - crew S2: 15 / 90 / 126 / 6
  - crew S1: 3 / 4 / 22 / 23
- The model is best on the smallest streams. Under 100 ha, the class was right for 87–89 % of sites (most are S4
  either way). From 100 to 2,000 ha it was right for 48–64 %, where most of the S3/S4 and S5/S6 edges fall.
- Culvert widths read narrower than sample-site widths on the same size of stream. Crossings sit on small, confined
  channels, and the crew measures the outlet reach. So any formula fitted to one set is biased on the other.
- Where the crew's site already fed bcfishpass, the API gives the measured width rather than a modelled one (1,673 of
  the 2,561 sample sites). The app already shows the nearest measured width.

### Fish status

Stream order 3 or less, where road crossings mostly are: 883 listed-species records and 2,522 proxy sites.

| Rule                                                   | Fish records called fish | Proxy sites called fish-free |
| ------------------------------------------------------ | ------------------------ | ---------------------------- |
| FPPR presumption: reach under 20 %                     | 99.7 % (3 missed)        | 1.7 %                        |
| No gradient barrier ≥ 15 % downstream                  | 95.6 % (39 missed)       | 9.6 %                        |
| No gradient barrier ≥ 20 % downstream                  | 99.0 % (9)               | 1.3 %                        |
| No gradient barrier ≥ 30 % downstream                  | 100 %                    | 0 %                          |
| No barrier ≥ 20 %, falls or subsurface flow downstream | 86.3 % (121)             | 8.9 %                        |
| Same, barriers below fish records cleared (bcfishpass) | 99.8 % (2)               | 3.2 %                        |
| Province: salmon access                                | 78.6 % (189)             | 29.9 %                       |

- **Reach gradient.** Of all fish records, 2,010 are on reaches under 5 %, 294 on 5–20 % and 3 over 20 %. The
  proxy sites follow the same pattern: 1,740 under 5 %, 873 at 5–20 % and 44 over 20 %. The plateau round Prince George
  has few steep fish-bearing reaches, so a gradient rule seldom applies.
- **Falls.** They mark where salmon stop, not where fish stop. Of the 133 records above a 20 % barrier or falls, 124
  are above three falls (89, 19 and 16 records), and 118 of the 133 are rainbow trout.
- **bcfishpass's resident step.** Clearing barriers that have fish above them recovers nearly every record, but only
  because the records it is tested on are the kind it learns from. It can only keep a stream as fish-bearing; it
  can't show one is fish-free.

## What this means for the road designer

1. **Suggest a width from the model, as an estimate.** Use bcfishpass's formula, or read its value from the FWA API.
   Show it with its spread (half of sites within ×1.4 at sample sites, ×1.7 at culverts) and the class it gives. Its wide bias errs on the
   protective side. A local refit was closer on average but under-protected more culvert sites.
2. **Flag sites near a class edge.** When the estimate is within ×1.5 of 1.5, 5 or 20 m (about 60 % of sites), say
   the class needs a field width. Away from an edge the class held for 71–80 %.
3. **Presume fish.** Without a crew's no-fish finding, the class stays S1–S4. A gradient barrier, a falls or the
   salmon model must not move a stream to S5 or S6 by itself. Falls marking where salmon stop are the clearest case:
   resident trout live above them.
4. **Show the provincial access model as context only,** and label it "salmon access". It does not say where fish
   are.

This matches what `streamClass.ts` already does: fish status is never derived, and missing evidence stays missing.
The new part would be the modelled width, with `widthBasis: 'estimate'`.

## Running it in the browser

`src/pages/dev-forestry-roads/modelledWidth.ts` (pure) and `modelledWidthService.ts` (the read) give a stream's
width estimate in the page. Neither is wired into a panel yet.

- **Resources.** One request to the FWA API per crossing, with no server of our own. The API answers any origin.
  - The answer is 0.5–1.5 kB (`limit` 100 segments, 512 kB cap).
  - The code is 5.2 kB minified (2.6 kB gzipped). The formula is three numbers.
  - Nothing is downloaded ahead and nothing is stored. The 7 GB provincial model stays out of the browser; the bench
    uses it only for scoring (see the next section for what it holds).
- **Test** (`scripts/forestry/stream-class-bench/browser_check.mjs`). It bundled the module, served it from
  localhost to headless Chromium and asked 600 points, 4 at a time:
  - all 600 points took 5.4 s, a median 32 ms a request (95th percentile 38 ms) from this container;
  - no read failed; 66 points had no FWA stream within 60 m;
  - the page heap was 9 MB.
- **Scores in the browser.** The model alone matched the bench: 65 % of 260 sample sites and 62 % of 274 culverts got
  the crew's S1–S4 class. Away from every class edge (1.5, 3, 5 and 20 m, within ×1.5), the class was right for 86 %
  and 92 %, but only about a quarter of sites are that far from an edge.
- **Where a crew width exists.** The API serves a crew's width in place of the model on 58 % of those sample sites and
  97 % of those culverts (`FIELD_MEASURMENT`). That is a field width, often the very site's: the module labels it
  `bcfishpass-field` and keeps the model's own width beside it (`formulaM`), so it isn't shown twice as an estimate.
- **A crossing's own stream.** Pass the blue line key of the stream the designer has. Without it the nearest segment
  can be the river beside the road: 3 sample sites read a river polygon 15× too wide.
- **Dependency.** The FWA API is a public server run by the author of bcfishpass, with no service agreement. If it is
  down, the estimate is missing and nothing else changes.

## Why the provincial model is 7 GB, and how small it gets

The province publishes the access model as one GeoPackage: 3.1 GB zipped, 7.0 GB unzipped. Three bench scripts take
it apart: `model_contents.py` (column by column and piece by piece), `density_map.py` (the heat maps) and
`compact_model.py` (smaller versions, each read back).

**What the 7.0 GB holds.**

| Part                             | Size         | What it is                                                                                                                                                           |
| -------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Line shapes of the stream pieces | 3.60 GB      | 4.27 M pieces (3.39 M FWA lines cut at barriers and crossings), a mean of 24 vertices each. Every vertex stores x, y, elevation and route measure as 8-byte numbers. |
| – of which the measure           | 0.83 GB      | It equals the piece's own downstream and upstream measures, interpolated along the line, to 10⁻¹⁰ m: a copy.                                                         |
| – of which the elevation         | 0.83 GB      | Already summed up in the `gradient` column, and in the FWA itself.                                                                                                   |
| Stream pieces' other columns     | 1.12 GB      | ID lists of the barriers below each piece (0.42 GB), watershed codes stored as text (0.26 GB), measures, codes.                                                      |
| SQLite page and record overhead  | about 1.0 GB | The table's pages hold 5.79 GB for 4.75 GB of values.                                                                                                                |
| Crossings                        | 0.83 GB      | 524,309 crossings. 0.46 GB of it is ID lists of every crossing and barrier above and below each one; two columns are always empty.                                   |
| Spatial indexes                  | 0.30 GB      |                                                                                                                                                                      |
| Barriers and observations        | 0.07 GB      | What the bench scored against.                                                                                                                                       |

- **Pieces with no answer.** 1.13 M pieces (26 %) have neither salmon nor steelhead access. 44 watershed groups are
  almost all such pieces: the Columbia and Peace basins, the Eutsuk lakes behind the Kenney Dam, the Skagit, and a few
  Fraser groups such as Murtle Lake and Green Lake. They hold 1.08 GB of line shapes, 30 % of the shapes.
- **Lists that can be rebuilt.** Every downstream or upstream list follows from the watershed codes, by the same rule
  the bench's `below()` uses.

**Where the bytes are.** The size comes from covering the province, not from a dense spot.

![Line-shape bytes, vertices per piece and the unmodelled share, in 10 km cells](../assets/stream-class/access-model-density.png)

- Streams fill 7,795 cells of 10 km, with a median of 0.43 MB of line shapes each and at most 1.66 MB.
- The densest tenth of cells holds only 21 % of the bytes.
- The Prince George test area (26,000 km²) has 165,000 pieces and 145 MB of values, 3.1 % of the file.
- The biggest watershed groups (Morkill River, Seton Lake, Columbia Reach) each hold under 2 % of the line shapes.

**Smaller versions** (Parquet with zstd for tables; line shapes as integer steps, zstd). The access table and the
line shapes were read back and checked against the GeoPackage.

| Version                                                                            | B.C.                                        | Prince George test area |
| ---------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------- |
| The GeoPackage                                                                     | 7.0 GB (3.1 GB zipped)                      | —                       |
| Every column but the line shapes                                                   | 155 MB                                      | 6.0 MB                  |
| The same without the ID lists                                                      | 136 MB                                      | 5.4 MB                  |
| The answer only: blue line key, piece's start measure, salmon and steelhead access | 17.8 MB (13.2 MB without unmodelled pieces) | 0.9 MB                  |
| Line shapes, x and y within 0.05 m                                                 | 280 MB                                      | 8.6 MB                  |
| Line shapes, x and y within 0.5 m                                                  | 209 MB                                      | 6.6 MB                  |

Every column plus the 0.1 m line shapes comes to 435 MB, a sixteenth of the GeoPackage and a seventh of the zip.

**For the road designer, none of the line shapes are needed.** The designer already draws FWA streams from DataBC,
whose layer carries each line's blue line key and downstream measure, so a piece is found on them by those two. The
access answer for the whole test area is 0.9 MB. For one
crossing, the FWA API's `bcfishpass.streams_vw` gives the same piece with every species' access, bull trout and
westslope cutthroat included, in about 3 kB. That API answers any origin.

**Built since** (17 December 2026): the stream panel reads that API at a crossing (**Fish access (bcfishpass)**,
`docs/forestry-road-design/streams-and-constraints.md`), and bcdatamapper's `datascrapers/bc/fish-access` publishes
the answer as a fallback. Merging each blue line's pieces into the measures where access changes, with the dam and
human-made barrier flags in the same byte, it is 24 MB of JSON in 188 watershed-group files (5 MB gzipped, largest
568 kB; 44 groups have nothing modelled), built in 11 s from the GeoPackage. All 4,261,089 pieces of 2 m or more read
back with their own answer; on 120 FWA segments round Prince George it matched live bcfishpass on all 107 it models.

## Limits

- No S1–S6 truth. Each half was tested on its own. The Cariboo Region classification is the only published S1–S6
  layer, and it is available only as a Custom Download order, by email.
- The absence proxy is weak. The rules' fish-free calls could not be checked, only counted.
- The crew widths may be part of bcfishpass's training data, so its scores may be a little high. The local refits
  were cross-validated by watershed group.
- Peace-side groups have no barriers in the province's model. Their access would need gradient barriers computed from
  the FWA network's vertex elevations.
- Rainbow trout dominate the fish records. Bull trout and Dolly Varden (25 % gradient in bcfishpass) number 133
  records.

## Sources

- Forest Planning and Practices Regulation, B.C. Reg. 14/2004, s.1 ("fish stream", "stream") and s.47 (riparian
  classes), at bclaws.gov.bc.ca.
- bcfishpass documentation and model descriptions (smnorris.github.io/bcfishpass): channel width from upstream area
  and mean annual precipitation, access by gradient barriers and falls, and the observation step for resident species.
- Freshwater Fish Habitat Accessibility MODEL – Pacific Salmon and Steelhead, B.C. Data Catalogue, the GeoPackage
  published 16 December 2026.
- FWA API, features.hillcrestgeo.ca/fwa (`whse_basemapping.fwa_streams_vw`).
- Fransen, B. R., et al. 2006. A logistic regression model for predicting the upstream extent of fish occurrence based
  on geographical information systems data. North American Journal of Fisheries Management 26: 960–975.
- Penaluna, B. E., et al. 2022. The UPRLIMET model of the upper limit of coastal cutthroat trout. Scientific
  Reports (PMC9715699; correction PMC10006200).
- Byrd (2014), University of Southern Queensland thesis on predicting fish streams in northern B.C. (abstract only).
- Stream Classification for the Cariboo Region, B.C. Data Catalogue
  (`REG_LAND_AND_NATURAL_RESOURCE.STREAM_CLASSIFICATION_CAR_LINE`).
- DataBC WFS: `WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP`, `WHSE_FISH.FISS_FISH_OBSRVTN_PNT_SP`,
  `WHSE_FISH.PSCIS_ASSESSMENT_SVW`.

Contains information from BCFISHPASS, which is made available here under the Open Database License (ODbL). Contains
information licensed under the Open Government Licence – British Columbia.
