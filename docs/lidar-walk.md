# Walk a LiDAR hectare

`/dev/lidar/walk/` walks through one hectare of each Plumas study tile at eye level, with a line that wipes between the
survey's returns and a 3D model of the same view. `?site=forest|hillside|open` picks the site; `?t=4` stands still four
seconds in. Dragging across the picture moves the line by hand.

## What is measured and what is drawn

| Part                                                       | From                                                                             |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Returns, their height above ground                         | the November 2021 USGS 3DEP survey, at most 300,000 of the hectare's             |
| Ground within 100 m                                        | the survey's 1 m ground                                                          |
| Ground to 960 m, and its trees                             | the landscape atlas of `/dev/lidar/change/`                                      |
| Ground to 9.6 km                                           | Terrarium terrain tiles, 32 m apart, moved up or down to meet the survey         |
| Trees: place, height, crown width                          | the tile's fitted crowns (`surveyCrowns`, asymmetric)                            |
| Trees: how far the branches reach, by height and direction | the hectare's returns (`drawCrowns`)                                             |
| Shrubs: place, height, width                               | returns from 0.5 to 4 m in 1.5 m cells with nothing above 4 m (`measuredShrubs`) |
| Where grass is thick, open or absent                       | the share of low returns 10 to 50 cm up, in 5 m cells (`groundCover`)            |

Which drawing stands for a tree, and how far its branches are moved, come from the tree's own returns (see
[Trees](#trees)); the species that drawing belongs to is still a drawing choice. Species, that low growth is grass, boulders, bark, light and sky are drawing choices, and the page says so. A stump, a
boulder or a young tree can pass for a shrub. The survey does not tell a dead tree from a live one here, so none is drawn
dead.

## How it is drawn

- `walkPath.ts` picks the walk: a straight 7 m at 1.7 m that stays 2 m outside every crown and clear of every shrub, with trees at a distance to
  look at. It is worked out from the data, the same each time. `walkCamera` is the only camera: the engine and the
  returns are drawn from it in the same animation frame, so they lie on each other under the line.
- `WalkStage.tsx` starts the engine through the shared host ([Live scenes for engines](engine-live-scenes.md)) and draws
  the returns in WebGL 2 on a canvas over it, clipped at the line. It needs `live-frames-v1`, which only SmartImposter
  lists. Without WebGPU, or if the engine fails, the returns fill the picture and the page says why.
- The light is 4 pm on 21 September. On the survey's own days the hillside, which faces north, is in shade all day.

## Trees

`crownFit.ts` gives each tree with 200 returns or more, 8 m or taller, the conifer drawing whose outline comes nearest
its returns. Five are drawings the other pages use: lodgepole or ponderosa pine, Douglas-fir, true fir, or redcedar for
incense cedar. Ten more are trees grown by TreeGen 2.24.0, some at its own age and some at 80, 150 or 250 years, whose
tops are fuller. It then works out how far to move that drawing's branches out or in, in eight directions and four height
rows: 0.3 to 2.2 times in the lower two, up to 2.5 in the third and up to 4 at the tip, where branches are short. The
scene carries the factors as `trees.profiles` and `trees.crownTips`, which SmartImposter applies alike to near trees,
distant trees and shadows, and the TreeGen trees by name (`trees.drawings`). Other trees keep a conifer by place and the
survey's fitted outline.

Fitted to half the returns and scored on the other half, over 109 trees, the median overlap of the drawn and measured
outlines' volumes is 0.60. It was 0.30 with round crowns, 0.33 with the survey's outline alone, and 0.52 with the five
older drawings and three rows. In the top twentieth of a tree the drawing is 0.86 as wide as the returns; it was about
half. The two halves of the
returns themselves overlap by about 0.73, so that is the most to hope for. What is left is mostly gaps in a crown, which
a drawing fills. The ten TreeGen trees were chosen on this study's trees, so expect less elsewhere: ten chosen on the
forest hectare alone raised the others from 0.52 to 0.57, and ten chosen on the others raised the forest from 0.53 to 0.55.

`scripts/trees/bake-survey.ts` grows them (still air and full sun, or an ageing tree leans) and writes
`scripts/trees/survey-trees.json.gz`, which the engine is built from; the source notices are in
`public/licenses/treegen/`. It needs a clean TreeGen checkout at the revision it names:

```bash
TREEGEN_DIR=/path/to/ProcThreeTree node --import tsx scripts/trees/bake-survey.ts
```

`DRAWN_OUTLINES` holds the drawings' outlines; a changed drawing fails `walk.test.ts` until they are
worked out again.

## Data

```bash
python scripts/lidar/plumas_walk.py
```

It writes `public/data/lidar/walk/<site>.json.gz` (about 3 MB each) and reads the tiles `scripts/lidar/plumas.py` made.
For another place, make its tile first, then its walk.

## Looking at it without a graphics card

Headless Chromium shows an empty picture with the usual `--use-angle=swiftshader`: it cannot put a WebGPU canvas on the
page, and the returns' WebGL context is lost with it. Use software Vulkan:

```text
--use-angle=vulkan --use-vulkan=swiftshader --use-webgpu-adapter=swiftshader --disable-vulkan-surface
--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --enable-unsafe-webgpu --enable-unsafe-swiftshader
--ignore-gpu-blocklist
```

A frame takes seconds that way, so stand still with `?t=`.
