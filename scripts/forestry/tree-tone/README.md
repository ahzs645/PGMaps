# Tree tone

Whether the road view draws each species as bright as it is beside the others. The question is TerraTrace's (liam_rex,
day 61), who found trees drawn too dark by comparing them with Sentinel-2.

- `satellite.py` reads 737 stands in eight areas of BC (closed, at least 80% one species) from summer Sentinel-2.
- `page.ts` draws a valley side of one species with the road view's own cards, looking four ways, and takes the mean
  light of the pixels trees cover.
- `compare.mjs` (tested) takes each image's own haze and sun out before species are compared.

Brightness over that of aspen and birch:

| | Stands | Satellite | As drawn | Matched |
|---|---|---|---|---|
| pine | 84 | 0.80 | 0.43 | 0.72 |
| spruce | 87 | 0.72 | 0.29 | 0.66 |
| fir | 57 | 0.75 | 0.25 | 0.56 |
| douglasFir | 78 | 0.86 | 0.32 | 0.72 |
| aspen | 54 | 1.04 | 1.06 | 1.06 |
| birch | 50 | 0.96 | 0.94 | 0.94 |
| hemlock | 63 | 0.89 | 0.34 | 0.81 |
| blackSpruce | 37 | 0.83 | 0.26 | 0.62 |
| cottonwood | 98 | 0.92 | 0.74 | 0.91 |
| westernRedcedar | 16 | 0.75 | 0.41 | 0.67 |
| westernLarch | 17 | 0.85 | 0.76 | 0.82 |
| ponderosaPine | 7 | 1.26 | 0.46 | 0.69 |
| sitkaSpruce | 2 | 0.91 | 0.33 | 0.61 |
| yellowCedar | 0 | - | 0.50 | 0.68 |
| redAlder | 48 | 1.03 | 0.67 | 0.99 |
| bigleafMaple | 39 | 0.90 | 0.63 | 0.86 |
| garryOak | 0 | - | 0.44 | 0.83 |

**What it can say.** Only the ratio between species: how bright the whole forest looks is a matter of exposure. A
satellite looks straight down and the road view across, so a conifer stand's shaded gaps count for more from space; from
the side real conifers would be brighter still. Colour is not matched: blue is what haze changes most.

*Species brightness: Satellite match* in the road view (`src/pages/dev-forestry/treeTones.ts`) multiplies each species'
foliage to close the gap, off by default. Fir, Douglas-fir and black spruce stop at the most a stem's tint can carry.
Sitka spruce, yellow cedar, ponderosa pine and Garry oak had too few closed stands and take a relative's lift. Far canopy
tiles follow part of the way, as they already mix every species toward one green.

```sh
python3 scripts/forestry/tree-tone/satellite.py tones.json
npx vite --config scripts/map-loading/vite.frozen.config.ts --host 127.0.0.1 --port 42320 --strictPort
node scripts/forestry/tree-tone/run.mjs tones.json
```

About a minute each on an idle machine.
