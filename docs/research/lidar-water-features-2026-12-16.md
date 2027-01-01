# LiDAR streams, wet ground and road crossings: a bench against mapped water (16 December 2026)

**Question.** The road designer routes LiDAR terrain with D8 and draws one stream network at 1 ha
(Existing-ground drainage and the road's drainage check, [drainage.md](../forestry-road-design/drainage.md)).
The literature offers more: several initiation thresholds, a DEM-error probability, valley
confirmation, cartographic depth to water (DTW), height above the nearest drainage (HAND), TWI.
Which of these hold up on BC interior LiDAR, and what would they change in the road designer?

**Answer, briefly.**

- A 1 ha network finds a median 80 % of the Freshwater Atlas (FWA) stream length within 20 m and
  draws 3.9 times as much channel. Most of the extra length on ground with relief lies in valleys
  (65–88 %), so much of it is likely real unmapped channel. On flat wetland ground only 9–30 % does,
  and the extra is mostly D8 lines across flats.
- A DEM-error probability, with the 1 ha network rerouted over 16 perturbed DEMs, separates the
  two kinds of line. 72–87 % of in-valley network is stable on ground with relief, against
  24–35 % off-valley. On the flat wetland tiles only 12–36 % of the network is stable at all. It is
  the best single "how much to trust this line" signal tried, and it costs about 1.4 s per run on
  2.4 million cells.
- For wet ground, HAND ranked FWA wetlands best on all five tiles that have them (AUC 0.69–0.99).
  TWI on 1 m cells did no better than chance (0.42–0.56, but for one tile whose wetland is a filled
  pond). DTW sat between, and with a 1 m cut-off it marked 34–68 % of the flat wetland tiles as wet.
- Along 66 km of mapped road, the 1 ha network crosses roads 1.70 times per km, against 0.53 for
  FWA. Burning mapped streams through roads before routing raised the mapped crossings found from
  19 to 24 of 35. It also raised the PSCIS field-assessed culverts found from 4 to 7 of 11. 74 %
  of the predicted crossings have under 20 % gradient above them, the Fish-Stream Identification
  Handbook's default for a fish stream unless sampled.

Scripts: [`scripts/forestry/drainage-bench/`](../../scripts/forestry/drainage-bench/README.md)
(`fetch-water.ts`, `water-features.ts`, `water-lib.ts`). Nothing in `src` was changed.

## Tiles

Eleven 1 m LidarBC bare-earth DEM tiles (1:2,500 sheets, about 1.65 × 1.43 km, 2.3–2.5 million
cells), with FTEN and Digital Road Atlas roads, FWA streams, FWA wetland, lake and river polygons,
and PSCIS assessment points from DataBC's WFS. Evaluation stays 100 m inside each tile, because
catchments crossing the edge are truncated, and outside FWA lakes and rivers.

| Tile          | Kind                                 | Relief | Mean slope | FWA streams km/km² | FWA wetland | PSCIS points |
| ------------- | ------------------------------------ | -----: | ---------: | -----------------: | ----------: | -----------: |
| 093g089_3_4_3 | plateau (the drainage bench's)       |  109 m |       13 % |               2.83 |           — |            — |
| 093g099_1_3_3 | plateau (the drainage bench's)       |   30 m |        9 % |               2.46 |           — |            — |
| 093j004_2_3_2 | plateau (the drainage bench's)       |   40 m |       11 % |               0.99 |      6.9 ha |            — |
| 093j015_2_3_4 | plateau (the drainage bench's)       |   25 m |        7 % |               2.94 |      7.9 ha |            — |
| 093h002_1_4_2 | steep, Cariboo Mountains near Wells  |  283 m |       30 % |               1.42 |           — |            — |
| 093h012_2_1_1 | steep, Cariboo Mountains near Wells  |  373 m |       31 % |               0.08 |           — |            — |
| 093j040_3_3_4 | steep fluted terrain, field-assessed |  253 m |       28 % |               3.25 |           — |            6 |
| 093i021_3_1_2 | rolling, field-assessed              |   93 m |       13 % |               2.07 |           — |            5 |
| 093j006_3_2_3 | wetland plateau                      |   39 m |        8 % |                  0 |      4.6 ha |            — |
| 093g078_3_3_3 | wetland plateau                      |   15 m |        4 % |               1.13 |     26.9 ha |            — |
| 093g076_4_2_3 | wetland plateau                      |   23 m |        5 % |               3.40 |     73.4 ha |            — |

**The truth is mapped, not surveyed.** FWA is 1:20,000 TRIM-derived; its streams are a floor on
what exists and its wetlands are coarse outlines; PSCIS points are where crews assessed a
crossing structure, which makes them the only field evidence here. A field survey of channel heads
is what would settle the thresholds (see **Next**).

## Method

`water-features.ts` routes each tile with the road designer's own `conditionDrainageSurface`
(fill-all, ε), D8 and `flowAccumulation`, and then measures each of the following.

1. **Networks at 0.25, 0.5, 1, 2, 4 and 8 ha.** For each it reports the density, the share of
   FWA stream length (sampled every 2 m) with a predicted channel within 10, 20 and 30 m, the share
   of predicted length within 20 m of FWA, and how far FWA lies from the nearest predicted channel.
2. **Incision.** A cell is in a valley when it lies 0.25 m below the mean of its 21 × 21 m window
   or 0.5 m below that of its 101 × 101 m window. The 1 ha network is split by whether it is near
   FWA (within 20 m) or away from it (beyond 40 m), and by whether it runs through a filled
   depression (fill depth over 5 cm).
3. **DEM-error probability** (after Lessard, Perreault and Jutras 2024, HESS 28:1027). The 1 ha
   network is rerouted over 16 copies of the DEM plus Gaussian error of σ 0.10 m, correlated over
   about 5 m (two passes of a 5 × 5 box). A cell's probability is the share of runs with a 1 ha
   stream within 2 m of it. Without that tolerance a channel that moves by one cell reads as
   unstable, and on flat tiles 95 % of the network did, which was a property of the measure, not
   of the ground. σ is an assumption, roughly the non-vegetated accuracy LiDAR acquisitions are
   specified to.
4. **Wet ground.** Each index is scored against FWA wetland polygons by ROC AUC over every cell, and
   at fixed cut-offs (recall, precision, MCC):
   - DTW, as the least sum of slope × step length to a 1 ha or 4 ha stream, lake or river
     (Murphy, Ogilvie and Arp 2007);
   - HAND, as elevation above the stream cell a cell's D8 path reaches first;
   - TWI, with D8 and with Whitebox's FD8 at 1 m, and with D8 on 16 m block means;
   - fill depth.
5. **Roads.** A predicted crossing is a run along a mapped road within one cell of a stream cell,
   kept only where the flow line is at least 10 m from every road 25 steps up and down. That
   leaves out lines that run in a ditch and touch the road. Crossings within 25 m are one crossing.
   - The crossings are compared with FWA × road crossings and PSCIS points within 30 m.
   - They are computed on the filled surface and on Whitebox's `burn_streams_at_roads` (25 m)
     followed by fill.
   - For each 1 ha crossing, the gradient is measured from 20 m to 120 m up the largest upstream
     branch, on the surveyed ground.
   - Wet road length is the share of road centreline cells under each DTW cut-off.

## Results

### 1. Thresholds against FWA

Nine tiles with more than 1 km of FWA stream inside the evaluation area:

| Threshold | FWA length found within 20 m (median, range) | Predicted length ÷ FWA length (median, range) |
| --------: | -------------------------------------------: | --------------------------------------------: |
|   0.25 ha |                             0.90 (0.70–0.98) |                               7.9× (6.1–17.6) |
|    0.5 ha |                             0.87 (0.63–0.97) |                               5.7× (4.3–11.6) |
|      1 ha |                             0.80 (0.58–0.95) |                                3.9× (3.1–8.0) |
|      2 ha |                             0.74 (0.50–0.93) |                                2.7× (2.1–5.1) |
|      4 ha |                             0.67 (0.30–0.85) |                                2.1× (1.5–3.4) |
|      8 ha |                             0.51 (0.27–0.68) |                                1.2× (0.8–2.3) |

No threshold matches FWA's density and its positions at once: at 8 ha the network is about FWA's
length but finds only half of it. FWA's small streams start from smaller areas than its density
suggests, and LiDAR finds many it lacks. On 093h012 (steep, 373 m of relief) FWA maps 0.14 km
in 1.8 km² where the 1 ha network draws 14 km, and the hillshade shows incised gullies FWA does not
have.

**How far FWA lies from the LiDAR channel** (1 ha network, FWA points within 60 m):

| Terrain                          | Median offset | 90th percentile |
| -------------------------------- | ------------: | --------------: |
| Steep and rolling (three tiles¹) |     3.4–4.0 m |     11.5–14.8 m |
| Plateau (four tiles)             |     5.2–8.0 m |     16.0–34.3 m |
| Wetland plateau (two tiles)      |    6.8–12.4 m |     36.2–50.9 m |

¹ 093h012 is left out: its 0.14 km of FWA stream lies 24 m from any predicted channel.

A cut or snap keyed to FWA (the road-crossing burn the drainage bench recommended, or matching a
modelled crossing to a mapped one) needs a search distance of about 15 m in incised terrain and
35–50 m on flat ground.

### 2. Valleys and ponds along the 1 ha network

| Tile kind       | Near FWA: in a valley | Away from FWA: in a valley | Away from FWA: in a filled pond |
| --------------- | --------------------: | -------------------------: | ------------------------------: |
| Steep / rolling |              98–100 % |                    65–88 % |                          3–10 % |
| Plateau         |              47–100 % |                    29–84 % |                         17–39 % |
| Wetland plateau |               15–47 % |                     9–30 % |                         24–29 % |

On ground with relief most of the extra network is channelled: it lies in valleys that a field
crew could walk to. On the wetland tiles even FWA's own streams are mostly not incised (they run
through fens), so incision cannot sort lines there.

### 3. DEM-error probability

The share of the single-run 1 ha network that at least half the perturbed runs agree with, within
2 m:

| Tile kind       | Whole network | In a valley | Off valley | Near FWA | Away from FWA |
| --------------- | ------------: | ----------: | ---------: | -------: | ------------: |
| Steep / rolling |       60–82 % |     72–87 % |    24–35 % | 89–100 % |       54–74 % |
| Plateau         |       32–74 % |     59–87 % |     7–55 % |  43–96 % |       27–74 % |
| Wetland plateau |       12–36 % |     46–74 % |     7–19 % |  29–43 % |        8–36 % |

The maps (`<tile>-probability.png`) show the pattern clearly. Unstable lines are the parallel D8
strips on smooth planar slopes and the lines across flats. Stable lines are gullies, ditches and
creeks. Keeping only stable lines costs little of FWA where there is relief (1 ha recall
0.80 → 0.76, 0.93 → 0.93, 0.95 → 0.94). On the flat tiles it costs much (0.77 → 0.41), because
the mapped streams themselves wander there. It should be shown, not used as a filter.

### 4. Wet ground against FWA wetlands

AUC, five tiles with at least 2 ha of mapped wetland inside the evaluation area:

| Index                 | 093g076 | 093g078 | 093j004 | 093j006 | 093j015 |
| --------------------- | ------: | ------: | ------: | ------: | ------: |
| HAND, 1 ha streams    |    0.69 |    0.77 |    0.99 |    0.92 |    0.82 |
| TWI, D8 on 16 m cells |    0.68 |    0.65 |    0.94 |    0.84 |    0.74 |
| DTW, 4 ha streams     |    0.62 |    0.61 |    0.70 |    0.85 |    0.78 |
| DTW, 1 ha streams     |    0.59 |    0.55 |    0.87 |    0.72 |    0.71 |
| Fill depth            |    0.54 |    0.60 |    1.00 |    0.65 |    0.58 |
| TWI, D8 on 1 m cells  |    0.50 |    0.48 |    0.95 |    0.56 |    0.46 |
| TWI, FD8 on 1 m cells |    0.43 |    0.46 |    0.95 |    0.46 |    0.42 |

- 093j004's wetland is the 26 ha pond behind a road, which every index finds.
- TWI on 1 m cells is no better than chance elsewhere, as Ågren et al. (2014) and Larson et al.
  (2022) found; aggregated to 16 m it becomes useful.

At fixed cut-offs the indices mark too much ground as wet on flat land:

| Cut-off              | Share of land marked wet                                                        | Wetland recall | MCC       |
| -------------------- | ------------------------------------------------------------------------------- | -------------- | --------- |
| DTW (1 ha) under 1 m | 7–15 % on steep and rolling tiles, 21–37 % on plateau, 34–68 % on wetland tiles | 0.60–0.85      | 0.05–0.28 |
| HAND under 0.5 m     | 21–70 % on the scored tiles                                                     | 0.84–1.00      | 0.24–0.41 |

A literature cut-off cannot be shipped as a "wet" class here. The indices rank wetness well
enough to be shown as a graded layer; where to draw the line needs field plots.

### 5. Roads

66 km of mapped road centreline inside the evaluation areas, 35 FWA × road crossings and 11 PSCIS
assessments:

| Network                             | Crossings | Per km | FWA crossings found (30 m) | PSCIS assessments found |
| ----------------------------------- | --------: | -----: | -------------------------: | ----------------------: |
| FWA itself                          |        35 |   0.53 |                          — |                       — |
| 0.5 ha, fill                        |       147 |   2.23 |                   20 of 35 |                 4 of 11 |
| 1 ha, fill                          |       112 |   1.70 |                   19 of 35 |                 4 of 11 |
| 2 ha, fill                          |        74 |   1.12 |                   16 of 35 |                 4 of 11 |
| 4 ha, fill                          |        50 |   0.76 |                   14 of 35 |                 4 of 11 |
| 1 ha, burn at FWA × road, then fill |       118 |   1.79 |                   24 of 35 |                 7 of 11 |

- **The road check would report about three times the mapped crossings at its 1 ha default.**
  On 093j040 it reports 6.3 per km against FWA's 1.85.
- **Burning at mapped crossings is the one change that found more of what is known** (+5 FWA,
  +3 field-assessed). This agrees with the drainage bench (12 → 15 of 17). It lost both FWA
  crossings on 093j004, where the burned line now crosses outside the 30 m match. The snap
  distances in section 1 are the fix to try.
- **Fish-stream gradient.** 83 of the 112 crossings at 1 ha have under 20 % gradient over the
  100 m above them. Every crossing on the plateau, rolling and wetland tiles does. Only the two
  Wells tiles have most crossings at 20 % or more (19 of 27 and 10 of 15; medians 22 and 23 %).
  The trace follows the largest upstream branch past the channel head onto the hillslope when the
  channel is shorter than 120 m, so short channels read their slope, not their bed's.
- **Wet road length.** 21–49 % of mapped road lies under DTW (1 ha) 1 m, and 4–34 % under 0.5 m,
  against 0–8 % inside FWA wetlands.

### 6. The live tool

On the deployed road designer (Terrain → Existing-ground drainage, the example project's
093G086 LiDAR), a drawn 28.6 ha area routed 288,144 cells at 1 m in about 7 s, including
sampling, and drew 12 stream lines. It gives one network and no measure of trust. It has no
wet-ground layer and no export, and the card covers about half of the plan at 1500 × 950.

### 7. Cost

Node 22, one thread, on 2.3–2.5 million cells:

| Step                      | Time      |
| ------------------------- | --------- |
| Fill, D8 and accumulation | 0.9–1.3 s |
| One DEM-error run         | 1.3–1.7 s |
| DTW (Dijkstra)            | 1.6–2.5 s |
| HAND                      | < 0.1 s   |
| Incision (two box means)  | 0.1 s     |
| Whitebox FD8 (WASI)       | 3–4 s     |
| Whitebox burn, then route | 2.2–3.4 s |

The tool's cell budget (4.2 million) at 16 runs is about 40 s in a worker. A typical drawn block
(about 300,000 cells) takes about 4 s.

## What this means for the road designer

In order of value for effort:

1. **Show the threshold ladder, not one network.** The routing is done once, so 0.5, 1, 2 and 4 ha
   are free. Label them as candidates, not as classes. The existing zoom thinning
   (`STREAM_ZOOM_STOPS`) already shows that one network over-draws.
2. **Add a probability to every stream line** (8–16 perturbed runs in the worker, with the 2 m
   tolerance) and style lines by it. The crossing register should carry it too, so a modelled-only
   crossing on a stable, incised line reads "probable channel: field-check". One on an unstable
   line across a flat reads "sheet flow or ditch line". That is the distinction a crew's time
   should follow.
3. **Build the targeted burn at mapped crossings** (existing ground only). The drainage bench
   specified it (`whitebox-follow-ups-2026-11-18.md`, section 2). It now has a second, independent
   result, and the field-assessed PSCIS culverts are the better test set. Use a snap of 15 m in
   incised terrain and 35–50 m on flats.
4. **Flag the fish-gradient default at each crossing.** Measure the gradient over 100 m upstream
   and mark under 20 % as "fish stream unless sampled (FSIH 2025)". Feed it to the crossing
   register and to `suggestRiparianClass` as evidence, never as the class. On the plateau it
   applies to nearly every crossing, which is the point: those need fish-passage structures by
   default.
5. **A wet-ground layer from HAND**, graded rather than cut, with DTW as an option. Never TWI on
   1 m cells. It helps place a route off wet ground (21–49 % of existing road length sits under
   DTW 1 m), and the route finder could take it as a cost. Leave the class breaks to field data.
6. **Existing-ground drainage outside the road designer**, with an export. Its engine already works
   on any area; the block planner and the LiDAR pages have none.

## Field truth: FDIS stream sample sites (pilot)

The provincial reconnaissance fish and fish-habitat inventory (FDIS, mostly 1996–2002) left field
sites on mapped streams, each with `VISIBLE_CHANNEL_IND`: whether the crew found a channel there.
They are on DataBC as `WHSE_FISH.FISS_STREAM_SAMPLE_SITES_SP`; the bench reads only the point and
the measured fields (`VISIBLE_CHANNEL_IND`, `INTERMITTENT_IND`, `GRADIENT`, `CHANNEL_WIDTH`, the
dates and UTM fields), never names or comments.

- Between 124.5°W and 120°W, 53.3°N and 54.6°N, 8,979 sites: 4,320 with a channel, 3,246 with none.
  The "no" sites have almost no widths (21 of 3,246), so the flag is the crew's, not a blank form.
- 6,098 lie inside the current LidarBC 1:2,500 tiles: 2,564 yes, 2,686 no, in 2,115 tiles; 636
  tiles have both.
- Where a site has both a field and a GIS position, they differ by 0 m at the median, 25 m at the
  75th percentile and 157 m at the 90th. Sites sit on the FWA line (median 4.4 m from it), not on
  the LiDAR channel: drawn over the hillshade, a "yes" site is often on an FWA line 20–60 m from the
  incised channel.

Pilot, 12 tiles, 66 yes and 75 no sites, the largest D8 drainage area within 30 m of each site
(AUC: 0.5 is chance):

| Measure                                 | AUC        | Median yes | Median no |
| --------------------------------------- | ---------- | ---------- | --------- |
| Drainage area within 30 m               | 0.60       | 10 ha      | 4.8 ha    |
| Same, sites surveyed 2000 or later (55) | 0.65       |            |           |
| Distance to the FWA line                | 0.62       | 3.6 m      | 10 m      |
| Distance to the 1 ha network            | 0.58       | 7.6 m      | 11 m      |
| Incision (21 m window)                  | 0.51       | 0.2 m      | 0.2 m     |
| Slope, A·S²                             | 0.48, 0.55 |            |           |

A 1 ha channel lies within 20 m of 51 of 66 "yes" sites and of 53 of 75 "no" sites. At the site
scale this data cannot rank the methods: positions are map positions, and the field gradient
correlates with the LiDAR ground slope (r = 0.71) but channel width does not with drainage area
(r = −0.18), so the point is often not on the stream the crew measured. Scored per reach (does the
mapped reach have a LiDAR channel anywhere along it) rather than per point, the "no" sites are
the best existing sample of mapped streams with no channel, and they are in the region.

## Field truth at scale: 550 tiles, FDIS reaches and PSCIS culverts

`field-truth.ts` scored 550 LidarBC tiles round Prince George (300 drawn at random from the 636
with both FDIS answers, 250 with the most PSCIS culverts). `full-catchments.ts` added each
culvert's whole catchment from NRCan's MRDEM 30 m DTM. The designer's own code ran where it has a
rule: routing (`conditionDrainageSurface`), the Rational peak at the drainage run's defaults (C 0.35,
50 mm/h, n 0.024), `minimumDiameter`, and `readCrossingChannel` for the bankfull width.

**Every tile is about 1.2 × 1.9 km, so drainage areas read on one tile stop at its edge** (the
largest any culvert read was 211 ha). The FDIS reach areas below are lower bounds for the larger
streams.

### FDIS: 1,181 reaches (522 with a channel, 659 without)

Each site's reach is its FWA line 100 m either side; the measures look 30 m either side of it.

| Measure along the reach                                  | AUC (90% bootstrap) | Median, channel | Median, none |
| -------------------------------------------------------- | ------------------- | --------------- | ------------ |
| Share of the reach with a 1 ha LiDAR channel within 30 m | 0.56 (0.54–0.59)    | 1.0             | 1.0          |
| Same, 4 ha                                               | 0.62 (0.60–0.65)    | 1.0             | 0.8          |
| Largest drainage area                                    | 0.71 (0.69–0.73)    | 31 ha           | 9.9 ha       |
| Deepest channel incision (21 m window)                   | 0.67 (0.65–0.70)    | 1.16 m          | 0.71 m       |
| The terrain bankfull reading finds a channel             | 0.56                |                 |              |

- A 1 ha LiDAR channel runs along at least half the reach for 93% of reaches with a channel and 85%
  of those without: on this ground the network cannot say whether a mapped stream has a channel.
- The crews found no channel on 74–79% of reaches draining under 10 ha, 54% at 10–40 ha and 30%
  over 40 ha. On the plateau a visible channel usually starts at tens of hectares, not at the 1 ha
  the designer draws streams from.
- Sites within 10 m of FWA, surveys from 2000 on, and leaving out intermittent streams change the
  AUCs by under 0.03.

### PSCIS: 507 closed-bottom culverts located with confidence

**Finding the crossing.** 474 lie within 30 m of a mapped road line.

| Flagged within 30 m by                      | Culverts  |
| ------------------------------------------- | --------- |
| A modelled 0.25 ha stream crossing the road | 280 (59%) |
| A modelled 1 ha stream                      | 265 (56%) |
| A modelled 4 ha stream                      | 233 (49%) |
| An FWA stream crossing the road             | 323 (68%) |
| FWA or the 1 ha model                       | 396 (84%) |

**Catchments.** On MRDEM the culverts drain a median 22 ha (10th–90th percentile 0.5–1,044 ha).
355 of 507 have catchments reaching past 250 m, the designer's default upslope buffer; 297 would
lose over half their area at 250 m, 167 at 1,000 m, 81 at 2,000 m (the buffer's maximum).
Two catchments reached the 34 km window's edge.

**Size.** No sizing input from the terrain predicts the pipe in the ground or the crew's channel
width well:

| Pair                                               | log r                                   |
| -------------------------------------------------- | --------------------------------------- |
| Crew channel width ~ whole catchment area          | 0.22 (width ≈ 0.75 · A^0.07)            |
| Installed diameter ~ whole catchment area          | 0.39                                    |
| Installed diameter ~ crew channel width            | 0.60                                    |
| LiDAR tile area ~ whole catchment area             | 0.17                                    |
| Rational size on the whole catchment ~ installed   | 0.15; 83 of 506 need over 3 m           |
| Rational size on the area within 250 m ~ installed | 0.25; 396 of 506 smaller than installed |

Installed pipes are not a design truth (1,677 of the region's 2,673 PSCIS assessments are barriers to
fish), but the crews' widths and the pipes agree with each other far better than either agrees with
the terrain. A fixed 50 mm/h on a whole catchment of hundreds of hectares is outside the Rational
method's range, which the designer already says.

**Channel width read from the terrain.** `readCrossingChannel` read a width at 240 of 486 culverts
(208 usable) and at 246 of 522 FDIS reaches with a channel. The widths are those of the valley
floor, not the channel: median 9 m against the crews' 0.86 m, a ratio of 11 (interquartile 5–20)
at culverts and 5.9 at FDIS reaches; within a factor of 2 of the crew for 5% and 9%. The crews'
channels are 0.3–2.6 m (10th–90th percentile), one to three 1 m cells, under the first bench the
reader looks for. Its "coarse" flag compares the cell with the width it found, so a valley floor
read as the channel is never flagged.

The stream width ratio screen then follows the reading: 205 of 207 culverts score "high" from
the terrain width, against the crews' own ratio, which does sort barriers (high 182 of 200
barriers, low 88 of 192).

### Catchments on the 1 m LiDAR where the tile holds them

Could the 1 m LiDAR measure a crossing's catchment where it covers all of it, in place of the
regional DEM? `closed-catchments.ts` routed each of the 550 tiles with the road fill cut at the
culvert (road cells within 10 m lowered to the lowest ground off the road within 20 m), put each
culvert on the 1 m grid in three ways, walked its catchment upstream and kept it as **closed**
when it never met the tile's edge or a cell without ground: then the tile holds the whole
catchment, as the designer's drainage grid would. Each pair is log r over the closed culverts,
the regional DEM's areas for the same culverts beside it.

| Culvert put on                                    | Closed | Median area 1 m / regional / MRDEM | r with crew width 1 m (regional) | r with pipe 1 m (regional) |
| ------------------------------------------------- | ------ | ---------------------------------- | -------------------------------- | -------------------------- |
| Largest flow within 25 m (the pour-point default) | 167    | 3.2 / 8.9 / 5.1 ha                 | −0.23 (0.46)                     | −0.26 (0.54)               |
| Nearest 1 m stream of 1 ha or more within 45 m    | 177    | 3.6 / 12.1 / 10.6 ha               | 0.02 (0.39)                      | 0.01 (0.49)                |
| The same, every mapped road crossing burned first | 166    | 3.5 / 10.1 / 10.0 ha               | 0.06 (0.38)                      | −0.03 (0.45)               |

By the crew's channel width (the nearest 1 ha stream, no burn):

| Crew width | Culverts | Median area 1 m / regional / MRDEM |
| ---------- | -------- | ---------------------------------- |
| Under 1 m  | 108      | 3.4 / 6.8 / 6.3 ha                 |
| 1–2 m      | 36       | 3.8 / 99 / 122 ha                  |
| Over 2 m   | 18       | 4.4 / 785 / 233 ha                 |

A 1 m catchment that closes is a few hectares whatever the stream, so on real streams it is
usually a ditch's or a hillslope's: the 1 m flow path turns along the road or round a fill
before it reaches the crossing. One culvert shows it plainly: the FWA stream passes 3 m from it,
the regional DEM gives it 425 ha, and on the tile the largest flow within 10 m drains 4.6 ha,
closed, while the stream (47 ha where it enters the tile) runs past 45 m away. Lowering every
mapped road where a mapped stream crosses it (Whitebox's `burn_streams_at_roads`, 25 m) changed
nothing that matters. The tiles hold a culvert's whole catchment only when it is small (the
closed share falls from 49% with any 0.25 ha flow to 23% with a 4 ha stream), so this tests the
case the regional DEM is weakest in, and the 1 m grid does worse.

So the designer measures whole catchments on the regional DEM only, and its own 1 m area stays a
lower bound labelled as the buffer's. The 1 m LiDAR's part is placing the crossing and the flow
paths, which the 84% found by FWA or the 1 ha model above measures.

## Limits

- Eleven tiles, all in the Prince George region and the Cariboo Mountains near Wells; no coast.
- The reference is FWA and 11 PSCIS points, not surveyed channel heads or wetland edges. "Extra"
  network is unverified in either direction.
- σ = 0.10 m and its 5 m correlation are assumed, not taken from these acquisitions' reports.
- Road lines are FTEN and DRA records, not registered to the LiDAR; FTEN includes sections that may
  not be built.
- Crossing gradient follows the D8 path above the crossing, past the channel head when the channel
  is short.

## Next

- A field sample to set thresholds per surficial material (till, glaciolacustrine, glaciofluvial),
  as Ågren et al. (2014) and Lessard et al. (2024) found it governs initiation area. For each
  predicted line, stratified by probability and incision, record:
  - whether a channel is present, by the FPPR stream definition (scour or alluvium, a continuous
    bed);
  - the channel head's position;
  - bankfull width;
  - for a sample of lines, absence, so precision can be measured.

  PGMaps Field already records observations against checks, and a "predicted stream" check kind
  would carry these.

- Aleza Lake and John Prince research forests are inside LidarBC coverage (36 and 83 tiles) and
  may hold their own stream and wetland mapping: ask before relying on it.
- Rerun `water-features.ts` on the coast and in the southern interior before generalising.
