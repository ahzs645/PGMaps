# Shimmer

How much each tool's trees glitter as the camera turns. The question is TerraTrace's (liam_rex, day 68), who counted
6.87% of pixels changing between frames at the screen's size and 3.69% at twice its width and height.

That count holds the trees' real motion as well as their flicker, and on our trees it *rises* with a sharper drawing. So
every drawing is set against the same turn drawn six times finer and averaged down, and **excess** is the share of pixels
that change by 24 of 255 or more over and above what that reference changes (`measure.ts`, tested).

`page.ts` draws the tools' own layers on an empty map: the road view's (`createTreeLayer`, baked cards) beside a stand
and across open ground to a hillside, and the ski map's (`treeLayer`) with Revelstoke's trees. Turning 0.25° a frame,
480 × 270, 6 frames:

| | Drawn at | Changed | Excess | Mean error |
|---|---|---|---|---|
| Road view, beside a stand | 1× | 6.53% | 2.13% | 4.41 |
| | 2× | 6.97% | 1.23% | 1.55 |
| Road view, a hillside | 1× | 2.55% | 0.92% | 2.60 |
| | 2× | 2.66% | 0.64% | 1.11 |
| Ski map | 1× | 21.99% | 3.11% | 10.12 |
| | 2× | 26.00% | 0.03% | 3.16 |

Twice the size is the road view's *While moving: Sharper* and the ski map's *Sharper trees* (`MapSharpness`), off by
default: four times the pixels, whose cost on a real graphics card has not been measured. A screen with two pixels to
each already draws that fine.

Not covered: terrain under the trees, the detailed stems a still road view draws, haze, and the other engines.

```sh
npx vite --config scripts/map-loading/vite.frozen.config.ts --host 127.0.0.1 --port 42320 --strictPort
node scripts/forestry/shimmer/run.mjs [road] [hillside] [ski]
```

About a minute on a software renderer. `CHROMIUM_PATH` picks the browser and `PGMAPS_SHIMMER_OUT` a folder for each
drawing's first frame: look at them before believing a number.
