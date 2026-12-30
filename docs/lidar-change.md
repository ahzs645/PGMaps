# Compare repeat LiDAR surveys

Open **Compare LiDAR surveys** in the Dev or Forestry library, or visit
`/dev/lidar/change/`. The LiDAR tools page links to the same workspace.
It needs WebGL 2. The first view loads one survey pair and the landscape
file, about 2.5 MiB each. Selecting Landscape preloads the other two pairs.
The [BC workbench](lidar-viewer.md) uses a separate tile
with one documented acquisition date.

## Try it

1. Drag the divider across the forest. Pan, zoom and right-drag to orbit.
   With the divider focused, Home and End reveal one complete survey at a time.
2. Set both dates to July 2018, then select **Modelled trees** on the right.
   Compare the crowns against the original returns. Zooming in switches the
   models to points unless you turn that option off. For an overlay, select
   **Trees** or **Landscape** and enable **Show LiDAR dots on trees**.
   This keeps both layers visible as you zoom. **Stand here** brings the
   camera close enough to see generated branches. Toggle **3D branches up
   close** to compare the same scene with silhouettes.
3. Choose **Lens** to move a circular reveal with the pointer or arrow keys.
   **Replay** alternates the two selected views every 1.5 seconds.
4. Choose **Height change** and select **2D**. Click a cell to see the two
   maxima and their difference. **CSV** exports all 40,000 cell centres.
   Coordinates are approximate metres east and north of the displayed tile
   centre. Blank fields mean missing coverage. Change always means 2021 minus
   2018, including after Swap.
5. Choose **Landscape** and select a named footprint. Zoom in to see
   photo-coloured returns on aerial dates, or back out for the terrain.
   Select **Imagery only** to hide the vegetation models. The timeline
   changes one side at a time. Select **Single** for a full-width scene.
6. In 2D, pick a cell and choose **Stand here**. The camera starts 1.7 m
   above the left surface and looks downhill. Without a selection it uses
   the study centre. Use **Leave ground view** to return.
7. **Tour** visits five examples, including the infrared and shrub views at
   Open slope. **Burn dates** plays regional detections. Find the brightness
   checks, reference cells and source links below the controls.

The URL stores the tile, both dates, layers and comparison mode. For example,
`/dev/lidar/change/?site=forest&left=2018-points&right=2018-trees&mode=split`
opens the model comparison. Use **Copy view link** to
include the camera, lens position, detail preference, active burn day,
branch setting and dot overlay.
The divider reopens centred. Cell selection and playback state stay local.

## Sources and interpretation

These 200 × 200 m excerpts in Plumas County, California, use public USGS 3DEP
[Plumas 2018](https://usgs-lidar-public.s3.amazonaws.com/CA_NoCAL_Wildfires_PlumasNF_B2_2018/ept.json)
and [Sierra Nevada B22](https://usgs-lidar-public.s3.amazonaws.com/CA_SierraNevada_4_2022/ept.json)
point clouds. Adjusted GPS times give 25 July 2018 and 22, 24 and 25 November
2021 UTC. The later project's name ends in 2022. The
[earlier](https://usgs-lidar-public.s3.amazonaws.com/CA_NoCAL_Wildfires_PlumasNF_B2_2018/ept-sources/USGS_LPC_CA_NoCAL_3DEP_Supp_Funding_2018_D18_w2111n2165.json)
and [later](https://usgs-lidar-public.s3.amazonaws.com/CA_SierraNevada_4_2022/ept-sources/USGS_LPC_CA_SierraNevada_B22_10SFK5125.json)
source records report NAVD88 and LAS global encoding 17.

| Tile       | Retained 2018 returns | Retained 2021 returns | Shared 1 m cells | Median terrain difference |
| ---------- | --------------------: | --------------------: | ---------------: | ------------------------: |
| Forest     |             1,168,613 |             2,657,370 |           39,997 |                   −0.11 m |
| Hillside   |               669,164 |             2,081,890 |           39,996 |                   −0.17 m |
| Open slope |               748,471 |             1,770,804 |           40,000 |                   −0.30 m |

- The builder walks intersecting EPT nodes including ancestors. It scales
  Web Mercator offsets by the cosine of the centre latitude and uses a shared
  elevation origin. Each date has its own terrain model interpolated from
  class 2 centroids on a 1 m grid with a 10 m processing margin. Support must
  lie within 5 m.
- Classes 1 and 2 with supported heights from −1 m up to 75 m exclusive
  contribute to the grid. Small negative heights are clamped to zero.
  Each scene displays a seeded sample of 150,000 returns per date. The
  histogram, percentages and 95th percentile use the full set of retained
  returns to compute cell maxima, rounded to centimetres on the shared footprint.
  Centimetres describe storage precision only.
- The optional cyan dots are sampled returns at least 0.5 m above ground
  inside the selected 200 m tile. Forest has 88,605 qualifying samples from
  2018 and 71,596 from 2021. Each side uses its own survey. The overlay keeps
  the recorded coordinates even outside a simulated crown, so there can be
  returns between trees or on other objects. Terrain and closer branches
  obscure some dots. The forestry road demo has no matching scan.
- The low layer shows sampled returns 0.5–5 m above ground, including branches
  and other objects. A low return alone cannot identify a shrub. Generic
  conifers illustrate supported peaks in each date's smoothed grid. Species,
  stem locations and mortality have not been verified.
- The height grid displays the maximum above local ground on each date's terrain.
  The change grid uses the earlier terrain. Camera synchronization aligns the
  views. Survey registration, geoid differences, acquisition season and
  sampling density still need independent checks before interpreting small
  differences or attributing changes to a fire.

## Compare over time

Select a study tile and a preset, or open `/dev/lidar/change/?demo=wildfire`.
The same tile and camera serve both sides. Each badge gives the imagery date
and the survey that supplies the 3D structure. The sample changes only when
the selected LiDAR survey or study tile changes.

| Preset | Images | LiDAR | What changes |
| --- | --- | --- | --- |
| Seasonal | 24 Jul and 27 Sep 2018 | July 2018 on both sides | Sentinel-2 colour |
| Harvest | 21 Jul 2018 | July 2018 on both sides | A simulated 100 × 100 m cut removes stems inside the central square. The tint marks the footprint. The photograph and measured returns stay intact. |
| Wildfire | 18 Jun and 21 Sep 2021 | July 2018 and November 2021 | Sentinel-2 colour and survey structure. The surveys span more than three years, so the fire cannot explain every difference. |
| Recovery | 21 Sep 2021 and 13 Jul 2022 | November 2021 on both sides | Sentinel-2 colour, including possible seasonal effects. There is no 2022 height survey. |

Enable **Show LiDAR dots on trees** and select a display in the native renderer.
**All dots** keeps regional context. Both inspection modes hide regional trees
and leave measured coordinates and depth testing intact.

- **Crown gaps** colours returns above 5 m by horizontal overlap with the
  projected crowns, before simulated mortality. Cyan indicates a match,
  amber falls outside all crowns and grey marks returns from 0.5 to 5 m.
  Overlapping crowns can share support. On Forest, 8,837 of 71,896 tall
  samples in 2018 and 6,818 of 62,797 in 2021 fall outside the asymmetric
  footprints. Every fitted candidate has at least one tall return inside.
  These checks use the same surveys as the fit and cannot verify individual stems.
- **Height change** highlights a sample at least 5 m above the other
  survey's maximum height in the same 1 m cell. The comparison uses
  height above each survey's local ground. Coral indicates a higher 2018
  return and teal a higher 2021 return, even after Swap. Grey includes
  unpaired cells and samples above their own cell maximum after coordinate
  rounding. This display requires two different surveys. On Forest, 5,643
  earlier and 133 later samples qualify. Sampling density affects these counts.

## Landscape, imagery and event dates

The 1.92 km square overview has an 8 m terrain grid for each survey, built
from USGS EPT nodes through depth 10. It fills missing ground samples from
the nearest occupied grid node, then smooths them. Some gaps span tens of
metres. The fine tiles use their own terrain. Height estimates and colours
can change at the edge of the detailed patch. The surrounding models use
local maxima over supported 2 m cells. Aerial views draw peaks with weak
local near-infrared response as bare stems. This visual convention cannot
establish whether a particular tree died.

| Input                     | Dates used                                                    | Role                                                                   |
| ------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| USDA NAIP                 | 21 Jul 2018, 10 Jul 2020, 19 Jul 2022                         | Aerial colour, near infrared, point colours                            |
| Copernicus Sentinel-2 L2A | 24 Jul and 27 Sep 2018, 23 Jun 2020, 18 Jun and 21 Sep 2021, 13 Jul 2022 | Individual satellite images, including three dates for colour matching |
| Sentinel-2 checks         | 19 Jul 2018, 13 Jul 2020, 28 Jun 2022                         | Excluded from the colour fit and the timeline                          |
| NASA MODIS MCD64A1 v061   | Jul–Sep 2021                                                  | Regional 500 m burn dates and day uncertainty                          |
| LANDFIRE EVC              | 2016                                                          | Existing vegetation cover on the original 30 m Albers grid             |

[Source requests](../scripts/lidar/plumas-sources.json) record individual
scene IDs, bands and bounds. The timeline shows available observations.
Before July 2021 the default tree model uses the 2018 survey. Later images
default to the November 2021 survey. Change either survey manually to hold
structure constant across images. This is a scene-wide choice. Burn dates
do not change individual trees. The burn view overlays dated detections on
June imagery and includes all regional burns. Interpret the white ring and
date uncertainty at satellite scale. No incident perimeter, exact arrival
time, drone flight or per-tree mortality record is supplied.

### Shrub candidates

For each 1 m height cell, exclude missing samples and dark NAIP pixels with
red + near infrared below 85. Count cells with a maximum between 0.5 and 5 m,
or a lower maximum and (NIR − red)/(NIR + red) above 0.25. This heuristic uses
display values. Grass, regrowth and low branches can qualify. The 2018 photo
precedes the flight by four days. The 2022 photo follows it by eight months.

Divide the candidate count by the usable count per reference cell. Only
three 2016 shrub cells on Open slope have at least 450 usable samples per
survey. Cell IDs index the cropped LANDFIRE raster. The small, nonconcurrent
sample cannot validate the method. The 3D mounds illustrate the candidate
mask. The displayed percentages are computed from all usable cells.

### Brightness checks

We fit the mean and standard deviation of each aerial colour channel to one
masked Sentinel-2 image per year. The builder converts Sentinel RGB to a
common display space and applies the baseline offset for 2022. It checks
the adjusted texture against another date. A second test uses Chromium
WebGL captures with both sides at the same north-up camera. It downsamples
four by four pixels to 10 m and measures 36 non-overlapping 300 m squares
with at least 80% valid reference pixels. Signed percentages use the mean
RGB difference divided by the reference mean. Absolute errors use the
median of the absolute plot percentages.

| NAIP year | Drawn models | Terrain error | With models | Terrain bias | With models |
| --------- | -----------: | ------------: | ----------: | -----------: | ----------: |
| 2018      |        6,069 |         5.07% |       5.10% |       +1.22% |      −1.47% |
| 2020      |        6,069 |         7.59% |       7.11% |       +3.58% |      +0.17% |
| 2022      |        5,374 |         4.06% |       3.83% |       −2.48% |      −2.87% |

Terrain-only captures drew zero tree instances. Overhead checks use solid
crowns and approximate shadows. They cannot evaluate eye-level silhouettes
or validate vegetation properties. In the denser half by 2018 peak count,
2020 error increased from 7.24% to 7.51%. In the sparser half, 2022 error
increased from 2.96% to 2.98%. These density groups are proxies. The site
does not provide a verified burned versus unburned control. The
[render report](../src/pages/dev-lidar/change/render-checks.json) stores
plot count, signed bias and median absolute error for each group.

## Comparing detected crowns

Choose **Saved demos** at the top of the sidebar or use the links in
the LiDAR and forestry libraries. Both demos use the Forest tile from
22–25 November 2021, a synchronized split camera and no simulated loss.

- [Original peaks vs fitted crowns](/dev/lidar/change/?demo=crown-fit) reproduces the earlier comparison of 222 original candidates and 350 fitted candidates.
- [Circular vs asymmetric crowns](/dev/lidar/change/?demo=crown-shape) holds the same 350 peaks, bases and heights on both sides. Drag the divider across one tree to compare its shape.

Choose **Map gaps** in **Crown fit** to inspect the two models on the
first picker's survey date. Click a covered 1 m cell in **2D** to see
the asymmetric outline, dashed circular fit, peak height, shortest and
longest reach, and number of assigned sample returns. North is up. Where
crowns overlap, the diagram uses the closest contributing peak. These
values describe the input to the simulation. Choose **Compare crowns**
to return to the trees, then **Stand here** for near meshes or enable
**Show LiDAR dots on trees** to inspect alignment with the source echoes.
The model choice travels with each side through Swap and **Copy view link**.

**Fitted crowns** is the default for the detailed survey trees. To
reproduce earlier results, choose **Original peaks** on each side or
add `&leftCrowns=original&rightCrowns=original`. At the study tile, Landscape
replaces regional peaks with the selected survey's asymmetric fit by default.
It blends the 1 m ground into the overview over the outer 4 m. The wider
overview keeps the regional peaks unless dots or a cut are visible. The BC road
simulation keeps its inventory-based crown widths.

### How the fit works

[Shared crown reconstruction](../src/lib/forestry/crowns.ts) keeps the
original peak locations, bases and heights. A second search on the 1 m
canopy grid clips each tall centre to the third-highest value in its
3 × 3 neighbourhood and adds the local mean with the two highest cells
removed. It takes maxima in a 5 × 5 window. The candidate height must
reach 8 m, the centre must support 65% of that height and at least six
nearby cells must exceed both 5 m and 45% of it. Require 1 m of relief
and all four terrain posts for a new stem. Process strongest peaks first
and keep centres at least 3 m or 16% of the shorter height apart, whichever
is greater.

For each peak, evaluate radii in 0.25 m steps from 1 m to the smaller
of 6 m and 28% of tree height. A cell above both 5 m and 30% of peak
height contributes one point, or a quarter point when another peak is
closer. A lower cell costs 1.5 points. Missing cells contribute nothing.
Choose the smallest radius with the highest cumulative score. These
heuristic bounds were explored on these tiles. Both renderers use the
same resulting diameter and height before optional simulation.

**Asymmetric crowns** use the same candidates as the fitted disks.
[The profile fitter](../src/lib/forestry/crownProfile.ts) divides each
cell's contribution between its two nearest compass bearings. The eight
radii run counterclockwise from east. Each search subtracts 0.15 times
the squared difference in metres from the fitted disk radius, so a
bearing without evidence keeps the circular fit. Linear interpolation
in angle closes the outline. The width supplied to a consumer that only
accepts one width is the diameter of a circle with the same area.

Each sampled echo above 5 m and at 25–110% of a candidate height
can inform one crown. Choose the closest containing peak outside the
15 cm trunk core. Group echoes by bearing and relative height with breaks
at 50% and 75%. Each band needs at least eight echoes. Estimate branch
length multipliers from mean relative reach and a weaker correction for
local return density. Sparse estimates shrink towards 1, and unsampled
sectors retain the TreeGen form. The range is 0.65–1.2. In both near
mesh renderers, tips bend towards better supported neighbours. The trunk
stays anchored. Native plan meshes and distant cards use directional
radii. SmartImposter uses equivalent width for distant impostors and shadows.
This procedure adapts the branches of a species mesh. LiDAR occlusion
and thinning limit what can be inferred about an individual limb.

**Map gaps** tests the union of each model's footprints against valid
1 m cells with LiDAR maxima over 5 m. Green marks agreement on tall cover,
amber marks tall cells outside crowns and pink marks crown area over
lower cells. Capture is the share of tall cells covered. Support is the
share of projected area over tall cells. Intersection over union (IoU)
counts the matched cells divided by all cells tall or covered. These
diagnostics precede scenario changes, display thinning and occlusion.

The last two columns list original, fitted circular and asymmetric
results in that order. The two fitted models share the candidate count.

| Tile       | Flight | Candidates, original → fitted | LiDAR cover |       Projected cover |                   IoU |
| ---------- | ------ | ----------------------------: | ----------: | --------------------: | --------------------: |
| Forest     | 2018   |                     224 → 380 |       46.6% | 17.4% → 37.3% → 36.7% | 35.3% → 69.3% → 75.7% |
| Forest     | 2021   |                     222 → 350 |       41.1% | 17.3% → 33.1% → 33.1% | 39.5% → 69.5% → 77.2% |
| Hillside   | 2018   |                     168 → 231 |       21.1% |  9.8% → 15.8% → 16.8% | 43.6% → 65.0% → 76.8% |
| Hillside   | 2021   |                     159 → 203 |       18.5% |  9.2% → 14.1% → 15.3% | 46.7% → 66.6% → 79.3% |
| Open slope | 2018   |                       23 → 33 |        4.3% |    1.4% → 2.8% → 2.8% | 31.3% → 57.3% → 62.3% |
| Open slope | 2021   |                       20 → 30 |        3.3% |    1.3% → 2.7% → 2.7% | 39.5% → 73.1% → 81.2% |

### Review missing trees

Expand **Review missing trees** beneath the study tile and choose a survey.
**Extra tops** and **Low columns** show alternative locations on the same
ground. The first entries have support on both dates. The section through
the nearest existing stem uses a 3 m slice from the display sample. A
branch, shrub or suppressed tree can produce a second cluster.

1. **View in 3D** places the asymmetric model on the left and your local
   reviewed stand on the right. **Compare dates** centres both surveys on
   that location. The map uses the last accepted outline. The section
   previews edits before acceptance.
2. Check east and north offsets from the tile centre, height above ground
   and the eight radii in **Correct crown boundary**. Initial radii use a
   size prior and nearby sampled returns. A low column has no measured
   top. Enter an independently supported height to accept one.
3. **Accept tree** adds a local tree on that survey alone. **Save correction**
   updates the same decision. **Reject** removes any accepted addition and
   **Undo decision** returns it to the queue. Local storage keeps decisions
   per tile, project and return count. **Export review** saves JSON. A
   copied view link selects the model but carries no local decisions.
4. **Tree IDs** colours the recorded sample by proposed owner. Colours repeat.
   Grey includes returns at or below 5 m, unsupported points and near ties.
   The original survey, gap statistics for the baseline models and the
   mortality assumptions remain unchanged. Reviewer approval does not
   establish a field-verified tree count.

The offline detector runs on the full retained cloud, before thinning.
It uses the app's original and fitted peaks, then looks for finer local
maxima on two half-metre grids split by GPS timestamp. Both maxima must be
at least 8 m tall, agree within 1 m horizontally and 2 m vertically and
have an average position at least 2 m from an existing peak. Ten draws per
survey match the smaller flight's timestamp count. A repeat needs a peak
within 1.5 m with support in three of four lower bands in both groups.
Priority tops pair across dates within 1.5 m and pass at least seven draws
on each date. The separate column pass looks for four occupied 1 m bands
per group from 1 to 7 m within 45 cm and at least 40% of the local 90 cm
return count. Priority columns pair across dates within 75 cm. Neither
proximity check establishes a shared identity.

The Forest pair has 141 and 131 extra tops and 171 and 251 columns.
Forty top pairs and twenty column pairs qualify for priority review. The
two kinds of evidence can refer to the same physical tree. The 3D score
uses squared horizontal distance plus 0.015 times squared height difference
from the tip and a further squared penalty above the tip, divided by squared
tree height. Only crowns containing the point at 25–110% of their height
compete. Leave competing scores within 0.5% of the best unresolved. This
is an experimental assignment rule. Approved additions trigger a fresh
branch fit with this rule on a separate copy of the stand. The baseline
keeps its original nearest-peak branch fit. TreeGen and the SmartImposter
scene receive the same local profiles.

### Withheld returns

The table uses the same data for fitting and scoring. For a separate
check, split each flight's returns by GPS timestamp with seed 13017.
All returns sharing a timestamp stay together. Fit all three methods to one
half and score on the other, then reverse the halves. Only score cells
valid in both. The two halves share the original ground model. This
checks sampling sensitivity within a survey. Both halves see the same
forest, and neither provides independently labelled stems.

Pooling cell counts across the twelve comparisons gives the following results.

| Method            | Overlap (IoU) | Canopy captured | Area supported |
| ----------------- | ------------: | --------------: | -------------: |
| Original peaks    |         39.5% |           40.3% |          95.3% |
| Fitted circles    |         67.1% |           71.7% |          91.3% |
| Asymmetric crowns |         74.4% |           76.7% |          96.1% |

The asymmetric overlap increased in every split. On the 2021 Forest
tile, projected area barely changed while more of it landed over tall
cells. The held-out test scores horizontal footprints only. A peak may
split a tree or represent several trees. Branch locations, tree counts
and mortality need separate ground observations.

Run from the repository root with the Plumas Python environment and
installed Node dependencies. The cache can reuse the original EPT nodes.

```sh
.lidar-work/plumas-env/bin/python scripts/lidar/check_crowns.py --cache .lidar-work/plumas > .lidar-work/crown-check.csv
```

## Sentinel-2 and the reconstruction

Open **Sentinel-2** in the compare sidebar. **Burn**, **Recovery** and **LiDAR**
show the start, end and end-minus-start mean on the same clear plots. The
button under the table loads that comparison. For other dates choose **NDVI**,
**NDMI** or **NBR** independently on either side, then change the Sentinel
date. The survey picker still controls terrain and the structural comparison.
Try `/dev/lidar/change/?site=forest&left=2021-trees&right=2021-ndvi&sentinel=1&mortality=2&years=10&dots=1`.

Click in **2D** to inspect a 1 m height cell and its enclosing 20 m plot.
The larger plot reports the index, fraction of valid cell maxima over 5 m
and fractions of cell centres inside each model's footprint.
Overlapping crowns count once. All structural measures use the original
survey, independent of rendering, scenario or camera. The CSV includes
100 plots, both surveys and all six Sentinel dates. Blanks indicate missing
data. The LiDAR height fraction needs at least 320 valid cells per plot.
The original CSV columns retain their meanings. The last two columns
report asymmetric footprint fractions for each survey.

### Observed changes

Contains modified Copernicus Sentinel data (2018, 2020, 2021, 2022, 2023).
[Source requests](../scripts/lidar/sentinel-sources.json) pin the Sentinel-2
L2A items and the reflectance offsets for each baseline. Subtract the offset
from B04, B08, B11 and B12, then compute each normalized difference as
`(B08 − other) / (B08 + other)`. Use B04 for NDVI (greenness), B11 for NDMI
(moisture) and B12 for NBR (burn and recovery signal). The common reflectance
scale cancels. Reject missing coverage, negative reflectance, zero denominators
and any scene class except vegetation and bare ground (4 and 5).

The builder samples the Planetary Computer cutouts in the same local
coordinate frame as the LiDAR. B04 and B08 have 10 m native resolution and
the SWIR bands have 20 m resolution. The 1 m detail and 2 m regional samples
approximate area when aggregating to 20 m plots. They add no sensor detail.
A plot needs 80% usable area per date. Valid ratios are averaged and stored
in thousandths, south row first. Grey plots are masked. A contrast uses the
intersection of the two masks. The optional geometry and risk changes require
a pair at the tree's own position.

| Plumas tile | Paired burn plots | June to September 2021 dNBR | September 2021 to July 2022 NBR gain | Paired June to November 2021 plots |
| ----------- | ----------------: | --------------------------: | -----------------------------------: | ---------------------------------: |
| Forest      |                74 |                      +0.632 |                               +0.129 |                                 80 |
| Hillside    |                24 |                      +0.735 |                               +0.134 |                                  0 |
| Open slope  |               100 |                      +0.992 |                               +0.243 |                                100 |

dNBR uses 18 June minus 21 September 2021, opposite to the table's change
column in the app. Recovery uses 13 July 2022 minus 21 September 2021.
The autumn signal is strongly masked in places. Season, shadow, soil and
low vegetation can all affect these values. The indices alone cannot
assign a burn severity class, identify dead stems or prove forest regrowth.

On the 80 clear November Forest plots, crown cover increases from 16.6%
to 31.2% for fitted circles and 31.3% for asymmetric crowns.
LiDAR maxima above 5 m cover 38.5%. The original
footprints and measured tall cover have a Spearman rank correlation of 0.84.
Original crown cover versus NDVI is 0.52 here
and −0.07 in July 2018. Peak detection misses some tall cover, while low
vegetation can be very green. Treat these as descriptive checks of a small
sample. The footprint measure also differs from projected branch geometry.

### Optional shared scenario

Enable **Use Sentinel-2 changes** under **TreeGen & mortality**.
The original crowns derive position, base, height and initial width from
each flight's terrain and canopy. The 2018 survey has no earlier pair.
The 2021 survey uses 18 June and 25 November 2021. No later summer image
fills a gap. On the landscape the imagery date determines the interval.
2020 compares with July 2018, June 2021 with June 2020, and post-fire
views with June 2021. The 2018 landscape has no earlier pair. The imagery
and structural survey labels remain separate when you override the survey.

For each stem, take the positive part of each index decline, average the
three numbers and double the result, capped at 1. Call this value L.
A surviving tree keeps its height and its width scales by `1 − 0.2 × L`.
Annual risk scales by `1 + L`, capped at 100%. The same deterministic stem
draw and the selected time horizon apply in both renderers. Missing plots
retain baseline width and risk, and zero annual risk always stays zero.
These bounds are illustrative assumptions. They have no species or field
calibration. They do not fit the crowns to a target coverage.

At 2% annual risk over ten years, the 222 original 2021 Forest peaks
yield 43 simulated standing dead trees at baseline and 70 with the
optional changes. The 350 fitted candidates yield 69 and 108 respectively.
The asymmetric model uses the same 350 candidates and produces the
same deaths. Simulated snags carry no live branch profile. The 71,596
measured overlay returns stay fixed.
This scenario begins with the later survey. It cannot estimate how many
trees died in the fire. Calibrating the risk would require repeat
field visits with matched stem identifiers, dates, live or dead status,
species and disturbance or harvest records. Validate on separate plots
before using these probabilities as forecasts.

### Reference video checks

| Video and time | What the reference shows                                                             | PGMaps comparison                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Day 50, 0–12 s | Scroll from landscape to site and back with two LiDAR dates                          | Zoom into a named footprint on an aerial image to reveal its photo-coloured points.                                                                              |
| Day 54, 5–23 s | Combine 0.5–5 m heights with green low ground and compare with shrub reference cells | **Shrub candidates** uses LiDAR, NAIP infrared and LANDFIRE. PGMaps has only three qualifying reference cells, far fewer than the clip's 130.                    |
| Day 57, 0–14 s | Wipe between modelled 2020 and 2022 scenes built from 2018 and 2021 LiDAR            | **Landscape** starts with those image years. Swipe, change imagery and inspect the separate survey labels. The clip uses a frame-stepped drag.                   |
| Day 61, 0–30 s | Diagnose dark crowns, test aerial contrast and score held-out images                 | The existing brightness checks test colour separately. The new simulation reads reflectance bands directly. Display brightness never supplies a mortality input. |

The clips show no calibrated mapping from these indices to individual tree deaths.

Rebuild the five bundled observation grids with the Plumas Python environment.
The cache directory stores source cutouts and request URLs.

```sh
.lidar-work/plumas-env/bin/python scripts/lidar/sentinel.py .lidar-work/sentinel
.lidar-work/plumas-env/bin/python scripts/lidar/test_sentinel.py
```

## Reuse in PGMaps

- `src/components/ui/map-comparison.tsx` owns the two persistent targets and
  uses the toolkit swipe control. It also supports lens, single and replay
  modes. The caller supplies labels, overlays, container refs and cameras.
- `map-site-markers.tsx`, `observation-timeline.tsx` and
  `event-progression.tsx` take site locations, dated observations or an
  event grid. Both timelines use the shared toolkit timeline.
- `src/lib/geo/sceneCamera.ts`, `sceneLayers.ts`, `coloredVertexLayer.ts`
  and `observationGrid.ts` handle metre coordinates, camera synchronization,
  WebGL geometry, eye height and dated grids.
- `src/lib/trees/treeLayer.ts` draws this page's trees, the road view's own and
  the road view's *Preview TreeGen forest* sample: one MapLibre layer, one set
  of drawings (`impostor.ts`) and one stem (`TreeStem`, `treeModel.ts`). Two
  parts are switched on only where they are asked for. `profiles` bends a tree
  to its measured crown, here only. `nearMeshes` draws the nearest stems as
  TreeGen meshes, here and in the preview.
- `src/lib/forestry/` owns the crown fits, the TreeGen meshes and how they are
  drawn (`treeDetail.ts`, `branchRenderer.ts`), the simulated deaths and the
  shrub geometry. BC inventory placement stays in the forestry page. See
  [TreeGen assets](#treegen-assets) for the mesh build.
- `src/lib/forestry/crownRecords.ts` reads a survey's crowns as the shared
  tree record (`src/lib/trees/treeRecord.ts`), one set a survey with its
  days. The crown's shape and width are measured. Species and state are
  unknown, and a simulated death is laid over with `treesWith` as a rule's.
  An engine is given that record. The page's own picture is still drawn from
  the crowns themselves (`crownStand`), tree for tree the same.
- `scripts/lidar/landscape.py` holds offline grid processing and scoring.
  The Plumas input selection, labels and URL conventions stay specific to
  this study.

## Regenerate and test

PGMaps ships the three pairs and the overview under `public/data/lidar/plumas/`.
The standard app build copies them. The following optional offline step uses
Python 3.12 and caches downloaded EPT nodes under `.lidar-work/plumas/`.
Run from the PGMaps root with the Node dependencies installed. The offline
proposal builder calls the app's detector through `node_modules/.bin/tsx`.

```sh
python -m venv .lidar-work/plumas-env
.lidar-work/plumas-env/bin/python -m pip install numpy==2.3.5 scipy==1.17.0 pyproj==3.8.0 laspy==2.7.0 lazrs==0.9.0 rasterio==1.5.2
.lidar-work/plumas-env/bin/python scripts/lidar/test_crown_proposals.py
.lidar-work/plumas-env/bin/python scripts/lidar/plumas.py
.lidar-work/plumas-env/bin/python scripts/lidar/plumas_views.py
```

Pass `--site forest` to rebuild one pair, `--cache` for a different cache or
`--output` to stage a comparison. Check acquisition days, retained counts,
coverage and ground differences before replacing the bundled pairs.

```sh
npx vitest run src/pages/dev-lidar/change src/lib/forestry src/lib/geo src/spaRoutes.test.ts
npx playwright test tests/e2e/lidar-change.spec.ts --workers=1
```

The browser suite checks actual pixels after camera movement, data and layer
switches, replay, cell inspection, export, navigation and mobile recovery from
a failed tile request. It also checks the cyan pixels, survey-specific return
counts, near-camera meshes and recovery from an unavailable tree library.
Set `PGMAPS_E2E_BASE_URL` to test a running build.

To repeat the render test, first run the overview builder to populate
the local cache. With PGMaps running, use a system Chromium or install
Playwright Chromium. Pass the running server origin to `--url`. Compare
the output with the checked-in report before updating the fixture.

```sh
.lidar-work/plumas-env/bin/python -m pip install playwright pillow
.lidar-work/plumas-env/bin/python scripts/lidar/check_plumas_render.py --url http://127.0.0.1:5173 --output .lidar-work/report.json
```

## Comparing renderers

On **Trees**, choose **Compare** in the renderer control. Both panels start with the left acquisition, with native trees on the left and SmartImposter on the right. Both follow the same map camera. Each survey picker still works independently. Selecting **SmartImposter** draws it on each visible 3D tree panel. The top view and regional layers stay native. The panel's label says when the engine is loading, when it is unavailable, and when the native trees stand because the engine cannot draw what is on: the published SmartImposter draws fitted crowns and simulated snags, but not yet measured crown shapes (**Asymmetric crowns**) or LiDAR dots. It also grows its own undergrowth when **Generated grass and understory** is off, and the label says so. The view link keeps the renderer, ground cover, dot choices and scenario settings.

Open **TreeGen & mortality** to search the catalogue or choose one of 17 regional models. Species are illustrative. Each flight starts from its own detected crowns. The same annual risk and elapsed years apply independently to each starting stand. Survey dates, measured points, detected crowns and reported changes remain fixed. For example, `&preset=engelmannSpruce&mortality=2&years=10` models a 2% annual risk over ten years. About 18.3% of stems are expected to become standing dead trees. The exact simulated count varies by location. The source revision and available species are in `src/lib/forestry/treegen.json`.

Use **Show LiDAR dots on trees** to compare modelled crowns against the sampled returns at least 0.5 m above ground. The simulation never creates a measured point. Returns can fall outside the illustrative crowns. Hidden points are occluded by the drawn surfaces, so the number of visible dots can differ between renderers. For the two forest surveys the input has 88,605 and 71,596 qualifying samples respectively. Generated grass and understory start off on survey tiles. Enabling them changes the scenery and occlusion only.

### TreeGen assets

The native trees here and in the road view's [roadside preview](#roadside-preview) use the same [TreeGen 2.24.0](https://github.com/SamG-Coder/ProcThreeTree/tree/ffd1b960b3c9f81afe7bac006042e3b5f5ddf658)
meshes. Of 2,137 catalogue entries, 958 are trees and 17 have regional
models in this build. Mesh detail changes with distance. Silhouettes keep the
trees visible while the geometry loads and if the asset is missing. They keep
each crown's cover with distance and show no haze within 5 km, as the road
view's do. Cottonwood
in the roadside sample uses an aspen proxy. The original inventory stays intact.
The source notices are in `public/licenses/treegen/`.

Set `TREEGEN_DIR` to the absolute path of a clean checkout at the linked revision.
The generator verifies the revision before updating the compressed catalogue,
meshes and notices. Rebuild the optional survey worker after changing them.

```sh
npm ci --prefix "$TREEGEN_DIR" --ignore-scripts
npm ci --prefix scripts/trees --ignore-scripts
TREEGEN_DIR="$TREEGEN_DIR" npm run build --prefix scripts/trees
```

### Roadside preview

In Forestry, open Visual quality, choose **Roadside demo drive** and open
**View options → Trees → Preview TreeGen forest** with the PGMaps renderer.
The foreground uses the same TreeGen catalogue and mortality model as the
comparison. It samples the local 2020 and 2023 Sentinel plots when enabled.
Tall shrub cover keeps its usual drawing when you change the tree species or mortality.
The first band fades into the regular forest between 250 and 300 metres.
Its trees keep the models' own colours: *Species brightness* and treatment colours
do not apply to them. With *Burnt stands: Dead*, a burnt tree stands as a bare snag.
It leaves the assessment, inventory, distant canopy and other engines unchanged.
Use the checkbox to return to the usual rendering. Saved viewpoints keep the scenario.
The model still needs field calibration.

### Source and camera

An engine gets the survey as any page's trees: the shared tree record (`crownTrees`), a scenario's deaths and narrowed crowns laid over it as a rule's, and one live scene (`surveySource` and `surveyPackage` in `src/lib/forestry/forestScene.ts`; `docs/engine-live-scenes.md`, **Trees**). Dead trees are snags among the scene's treated stems. Places and heights are in metres, east, north and up from the source datum, to the centimetre. A ground post the survey lacks stays missing. The eye comes from the shared map target, zoom and field of view.

`smartForest.ts` runs one engine session (`EngineSession`) on the site's SmartImposter, the engine the road view and the ride use, lit as the native trees are (`src/lib/trees/treeLight.ts`). An engine that lists `lidar-returns-v1` is sent a separate transferable XYZ buffer only when the overlay changes or a scene is loaded. Each scene clears prior returns. A matching survey ID includes the project, acquisition days, site coordinates and vertical origin. The worker draws these points after temporal filtering and tests the frame's reverse-Z depth, including the reduced viewport during movement. Never draw survey dots on top of a worker canvas using a separate transparent map.

### Local worker

Three things need a build of SmartImposter that no site publishes yet. Each is a capability in its hello, and without it the page does as the last column says.

| Capability          | It takes                                                                                                         | Without it                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `crown-profiles-v1` | `trees.profiles`: 32 floats a tree, eight reach ratios and three rows of eight branch multipliers                | measured crowns stay native                    |
| `lidar-returns-v1`  | `pgmaps-lidar`: the returns as XYZ, drawn against the engine's own depth, and `lidarDiameter` in `pgmaps-camera` | the panel stays native while the dots are on   |
| `ground-cover-v1`   | `generatedGroundCover: false` in a scene: no undergrowth or grass of the engine's own                            | the label says the undergrowth is the engine's |

`scripts/trees/SmartImposter-lidar.patch` holds the only implementation, against revision `9014477` of the SmartImposter `pgmaps-integration` branch. The script and the patch go when the maintained engine lists all three. Apply the patch once to that revision. Build the optional local worker using Rust 1.100.1 with the wasm32-unknown-unknown target, wasm-bindgen 0.2.130, Python 3.11+ and the verified PGMaps model bundle for that revision. The second path is the folder containing `engine-manifest.json` and `assets/`. Only the model files are reused. The build replaces the 17 regional models with TreeGen assets and records the catalogue revision. The worker rejects mismatched revisions. The script checks every model hash, compiles the worker and stages it under the ignored `public/engines/smartimposter-survey/` directory. The site uses it only when pointed at it (`VITE_ENGINE_PREVIEW`), over the same session as the published engine. Restart Vite after rebuilding so it serves newly added atlas files.

```sh
git -C /path/to/SmartImposter-integration apply "$PWD/scripts/trees/SmartImposter-lidar.patch"
python3 scripts/trees/build-smartimposter.py /path/to/SmartImposter-integration /path/to/engines/smartimposter
export VITE_ENGINE_PREVIEW=smartimposter=engines/smartimposter-survey/pgmaps-engine.js
PGMAPS_WEBGPU=1 npx playwright test tests/e2e/forest-renderers.spec.ts tests/e2e/forestry-visual-quality.spec.ts --grep 'SmartImposter|native survey' --workers=1
```

Open the comparison directly at `/dev/lidar/change/?site=forest&left=2018-trees&right=2018-trees&renderer=compare&dots=1`. WebGPU requires a secure context and BC texture compression. If either is missing, native drawing stays active.
