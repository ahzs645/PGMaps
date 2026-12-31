# NISAR L-band over Prince George: ground movement, wet ground and new clearing (17 December 2026)

**Question.** NISAR's L-band products are free since 2026: 12-day interferograms (GUNW, 80 m) and terrain-corrected
backscatter (GCOV, 10 m), every 12 days, through cloud. Do they add anything to the road designer? NISAR makes no
elevation model, so terrain, catchments and pipe sizing stay on LiDAR and the regional DEM. The two candidates were
slow-moving slopes along a corridor, and clearing newer than the province's cutblock layers.

**Answer, briefly.**

- **Slopes: nothing found, so not usable yet.** Over one snow-free season (June 28 to October 2, 96 days, 7 pairs),
  mapped slow and rapid mass movement looked like any other ground. The median local rate was 14.5 mm/yr there and
  13.6 elsewhere. The descending and ascending passes did not agree on steep ground (r = 0.16) or in the
  mapped polygons (0.10). One 2.1 ha rock slope with rockfall mapped on it read −57 and −69 mm/yr on the two passes.
  That's a candidate to check on the ground, not a detection. The detection limit for a 400 m patch is about
  27–32 mm/yr (95th percentile of stable ground), so a slope creeping 3–5 cm a year should stand out. No slope
  known to be active was in the box to prove that it would.
- **Wet ground: a clear, repeatable signal.** Mapped FWA wetlands are 3 % of the ground but hold 21 % of the cells
  moving over 60 mm/yr. Their median is 36 mm/yr, against 14 mm/yr elsewhere, and 79 % move the same way. The two
  passes agree there (r = 0.49). Strong patches that repeat on both passes outside mapped wetlands came up 877 times,
  against 305 by chance. They lie on flatter, more open ground, 29 % of them within 250 m of a mapped wetland
  (against 11 % of all ground), so they are likely unmapped wet ground. L-band phase follows water level and soil
  moisture, so this is wet ground, not ground motion.
- **New clearing: works from June to November.** HV backscatter in a cutblock, measured against a 100–300 m forest
  ring round it, starts level with the forest (−0.04 dB). Once the block is felled it falls by a median 3.4 dB, to
  about −3 dB, the level of blocks cut a year earlier (−2.35 dB). With a sustained 2 dB drop as the test:
  - blocks whose harvest started by October 1: 27 of 53 detected;
  - blocks cut before the window (the controls): 1 of 92 false alarms;
  - detected blocks: 20 of 28 are not yet in the consolidated cutblock layer (published October 2026);
  - timing: the drop came a median 48 days after the reported disturbance start;
  - winter removes most of the contrast: by December 13 detected and already-cut blocks read only −1.1 and −0.9 dB
    against their forest.

Scripts: [`scripts/forestry/nisar-bench/`](../../scripts/forestry/nisar-bench/README.md). Nothing in `src` was changed.

## Data

- **Interferograms.** `NISAR_L2_GUNW_V1` and `_PROVISIONAL_V1` for track 28 descending (frame 61; 13 pairs, June
  28 to December 13) and track 149 ascending (13 pairs, June 24 to December 9; its frame covers about a quarter of
  the box). Each pair supplies the unwrapped phase at 80 m with coherence, connected components and an ionosphere
  phase screen.
- **The box.** Prince George, UTM 10N 485–545 km E, 5950–6005 km N (60 × 55 km).
- **Backscatter.** `NISAR_L2_GCOV_V1` and `_PROVISIONAL_V1`, track 28 descending, 14 dates from June 28 to December
  13, HH and HV at 10 m, read over the cutblocks of the whole frame.
- **Reading.** Every file was read by HTTP range requests for the chunks needed, never downloaded whole: about
  150 MB of each 2.5 GB interferogram, and about 900 MB per backscatter date.
- **Access.** It needs an Earthdata Login token. ASF's egress answered 502 for minutes at a time, several times
  in the run, and the scripts wait and retry.
- **Truth.**
  - Terrain mapping: bioterrain polygons with geomorphological process codes. F is slow mass movement (39
    polygons), R rapid mass movement (30), V gullying (802). Mapping covers 70 % of the box.
  - FWA wetlands: 2,652.
  - Consolidated cutblocks since 2015 (1,001).
  - Tenure cutblocks with disturbance start dates: 568 across the frame since June 2025.
  - WorldCover 2021 (10 m) for land cover, and the Copernicus 30 m DEM (the one NISAR processes with) for slope.
  - No terrain stability mapping covers the box. DataBC has no landslide inventory layer, so mapped process codes
    stand in for one. A mapped process is a landform, not proof that the slope is moving now.

## Method

1. **Interferograms.** Each pair's phase, minus NISAR's ionosphere screen, kept where coherence is at least 0.3 and
   in the box's largest connected component, converted to line-of-sight millimetres (λ = 24.2 cm).
2. **Troposphere.** A quadratic ramp plus a height term fitted on ground under 8° and removed. The height term
   swung between +53 and −52 mm per km of relief from pair to pair: water vapour layering over the valleys, which
   would otherwise read as motion on every escarpment.
3. **Season.** Coherence over forest was 0.63–0.81 from June to September, higher than over grass and fields
   (0.42–0.55). From October it fell (0.42, then 0.25 by mid-November) and came back only in a frozen spell
   (0.77, November 19 – December 1). So the stack is the snow-free chain only.
4. **Stack.** The consecutive pairs summed into one cumulative displacement, then taken as a local anomaly against
   its 2 km median. Single pairs were useless: after the fit, flat ground still scattered 5–27 mm per pair, and a
   5 cm/yr slope moves under 2 mm in 12 days.
5. **Backscatter.** For each cutblock over 2 ha: the median HV inside it (shrunk 20 m) minus the median HV in a
   ring 100–300 m outside it (with other cutblocks removed), per date. The baseline is the first two dates. A
   detection is a drop of at least 2 dB that holds on the next date. The test blocks are the 92 whose disturbance
   started June 1 – November 30, 2026; 77 had enough valid dates. The controls are 120 picked at random from blocks
   started June 2025 – March 2026, already cut before the first date; 92 had enough valid dates.

## Results

### Ground movement against the terrain classes (descending, 96 days)

| Ground                        |   Cells | Median local rate (mm/yr) | Share over 60 mm/yr |
| ----------------------------- | ------: | ------------------------: | ------------------: |
| Mapped FWA wetland            |  13,112 |                      35.8 |               0.332 |
| More than 160 m from wetlands | 406,155 |                      13.6 |               0.029 |
| Cut 2023–2025                 |   3,537 |                      19.2 |               0.064 |
| Mapped slow/rapid movement    |     485 |                      14.5 |               0.027 |
| Steep (≥ 15°), not wetland    |   9,563 |                      15.4 |               0.043 |

The top 0.5 % of cells (over 200 mm/yr) were 1 % on slopes of 15° or more (2 % of all ground), and none fell in
mapped mass movement or gullies. They are likely unwrapping jumps and water.

### The two passes

| Ground             | Cells both valid | Correlation of the local rates |
| ------------------ | ---------------: | -----------------------------: |
| Wetlands           |            1,935 |                           0.49 |
| Not wetland        |          125,110 |                           0.19 |
| Steep, not wetland |            2,920 |                           0.16 |
| Mapped F/R         |              337 |                           0.10 |

The ascending pass had more strong cells in mapped mass movement (19 %, against 12 % of other steep ground). These
came from a few polygons that the descending pass did not repeat (+121 against −5 mm/yr), and from one unwrapping
jump (−877 mm/yr). The one polygon both passes agree on is the 2.1 ha rock slope (label 9Rs1Cv-Rb) about 25 km
northeast of the city, near the box's east edge, where the 2 km background is least reliable.

### Detection limit

95th percentile of the local rate on ground more than 320 m from a wetland, averaged over a patch:

| Patch | Descending (96 days) | Ascending (108 days) |
| ----- | -------------------: | -------------------: |
| 80 m  |             49 mm/yr |             82 mm/yr |
| 400 m |             27 mm/yr |             32 mm/yr |
| 720 m |             19 mm/yr |             20 mm/yr |

These rates are along the line of sight. A slope moving at right angles to it (north–south, roughly, for this orbit)
shows much less.

### New clearing

Median HV contrast, block minus forest ring (dB):

| Date   | Detected test blocks (28) | Undetected, started by Oct 1 (26) | Controls (92) |
| ------ | ------------------------: | --------------------------------: | ------------: |
| Jun 28 |                      0.22 |                             −0.19 |         −2.17 |
| Aug 15 |                     −0.66 |                             −0.46 |         −2.76 |
| Sep 20 |                     −2.83 |                             −1.12 |         −3.13 |
| Oct 26 |                     −3.14 |                             −0.99 |         −2.37 |
| Dec 1  |                     −2.07 |                             −0.61 |         −1.68 |
| Dec 13 |                     −1.08 |                             −0.12 |         −0.88 |

The detections were dated July (3), August (12), September (8), October (4) and November (1), in blocks of 7 to
188 ha (median 33). At a 3 dB threshold, 15 blocks were detected and no controls. The undetected blocks
that started by October 1 dropped a median 1.1 dB at most. They are likely partial cuts, retention, or felling not
yet done (the disturbance start is the date reported, not the felling date).

The consolidated cutblock layer, published October 2026, holds 81 of the 92 controls but 14 of the 77 test blocks.
Of the 28 detected, 20 are not in it.

## What this means for the road designer

- **Wet ground.** The most useful signal for the designer, and it complements the LiDAR wet-ground reading. HAND
  ranked wetlands best on LiDAR ([LiDAR note](lidar-water-features-2026-12-16.md#4-wet-ground-against-fwa-wetlands)).
  NISAR adds whether the ground's water changed over a season, at 80 m, wherever no LiDAR exists. A corridor crossing
  patches that both passes flag deserves a look for organics and seepage. It is not tested against field wet-ground
  calls yet.
- **Recent clearing.** NISAR flags felled ground within weeks, before the consolidated layer lists it (its October
  2026 edition holds 8 of the 28 detected). For a road through a working forest, that tells which neighbouring
  blocks are already open. Cleared ground changes snow, runoff and windthrow risk at a crossing. It works June to
  November only, and only for blocks of a few hectares or more at 10 m.
- **Slopes.** Not usable yet. Nothing mapped near Prince George moved above the 3–5 cm/yr limit in one season. A
  slope known to be active (one with monitoring, or a highway slide) would show whether NISAR picks it up. Several
  seasons stacked would lower the limit.

## Limits

- One summer, one box, one pair of tracks. The ascending frame covers about a quarter of the box.
- No troposphere model was used beyond the ramp and height fit. NISAR's GUNW carries wet and hydrostatic delay
  cubes in its metadata, which were not applied.
- The 80 m grid can't resolve a cutslope or a single culvert's ground. The 20 m wrapped interferogram was read but
  not stacked.
- The truth for slopes is mapped landforms, not monitored motion. The truth for clearing is reported disturbance
  start dates, not felling dates.
- Soil moisture (SME2, 200 m, provisional) and the S-band data (ISRO's Bhoonidhi, which lists India and selected
  science sites) were not tested.

## Next

- A known active slope in a NISAR frame, to measure detection rather than its absence.
- Wet-ground patches against field calls: FDIS sites without a channel, or a crew's wet-ground notes.
- The GUNW troposphere cubes, and a second season, to bring the slope limit down.
