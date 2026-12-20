# flooded and drift adaptations

The floodplain modules in this folder adapt two R packages by New Graph Environment Ltd., both
MIT-licensed, reviewed as their `main` branches on 20 December 2026:

- [flooded](https://github.com/NewGraphEnvironment/flooded) (commit `89f785d`): the valley
  confinement algorithm (`fl_valley_confine()` and its steps), ported to TypeScript in `vca.ts`.
- [drift](https://github.com/NewGraphEnvironment/drift) (commit `195159d`): transition coding,
  the transition summary and the patch sieve (`dft_rast_transition()`), ported in `transition.ts`.

```
MIT License

Copyright (c) 2026 New Graph Environment Ltd.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

flooded itself adapts code from two sources, whose notices it carries (its `LICENSE.note`) and
which are repeated here because `vca.ts` follows the same method:

1. The Valley Confinement Algorithm of [BlueGeo](https://github.com/bluegeo/bluegeo) (Devin
   Cairns), after the USDA Rocky Mountain Research Station's VCA Toolbox (Nagel et al. 2014).
   MIT License, Copyright 2020 Blue Geosimulation, with the permission notice above.
2. The lateral habitat assembly of [bcfishpass](https://github.com/smnorris/bcfishpass)
   (Simon Norris, Canadian Wildlife Federation, Province of British Columbia, New Graph
   Environment, bcfishpass contributors). The software is licensed under the Apache License,
   Version 2.0 (<http://www.apache.org/licenses/LICENSE-2.0>); its database is ODbL and its
   contents DbCL. No bcfishpass data is included or read here.

Changes in this adaptation: TypeScript, run in a Web Worker; the raster operations flooded takes
from `terra` (slope, distance, cost distance, inverse-distance interpolation, focal filters,
patches, rasterising) are written here (`grid.ts`) from `terra`'s and GDAL's documented behaviour.
`terra` is GPL-licensed: its source was not read and none of it is included. The stream
attributes come from the FWA API rather than a bcfishpass database, the elevation from MRDEM-30,
and waterbodies are not added in the browser run.

## Data

- `fixtures/drift_example_2017.tif`, `fixtures/drift_example_2023.tif`: drift's
  `inst/extdata/example_2017.tif` and `example_2023.tif` (16 KB each), unchanged. Derived from
  Impact Observatory's 10 m Annual Land Use Land Cover (`io-lulc-annual-v02`), CC BY 4.0.
- `fixtures/necr_item.json`: one item of the [stac-floodplains-bc](https://github.com/NewGraphEnvironment/stac_floodplains_bc)
  catalogue, trimmed (its geometry replaced by its bounding box, class tables and checksums
  removed). The catalogue's metadata and products are CC BY 4.0 (New Graph Environment Ltd.,
  2026, _Floodplain Land-Cover Change in British Columbia_), derived from Impact Observatory's
  LULC (CC BY 4.0, modified), MRDEM-30 (Open Government Licence – Canada) and the BC Freshwater
  Atlas (Open Government Licence – British Columbia). The page reads the catalogue's COGs live and
  credits them on the map.
- flooded's own test data (`inst/testdata`) is not copied: the parity test reads it from a local
  checkout named by `FLOODED_REPO`.
