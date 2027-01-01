# gq (New Graph Environment) adaptation

`registry.ts` reads the style registry of [gq](https://github.com/NewGraphEnvironment/gq)
("One set of map styles for QGIS field projects, report figures and web maps"), © 2026 New Graph
Environment Ltd., licensed under the MIT License, reviewed at commit
`2e40b8dc38a30190b5a62db74e35186e5cec0a34` (15 December 2026).

What is adapted: the registry's meaning as gq's own R readers give it (`R/gq_mapgl_style.R`,
`gq_mapgl_classes()`, `R/gq_symbol.R`): a layer's `fill`, `stroke`, `mark`, `casing` and `overlay`;
a `classification` whose `__empty__` class is everything else; dash strings such as `"2.5;3.5"`;
widths in QGIS millimetres; and a mark's `radius`, which is its diameter in millimetres.

Changes in this adaptation: TypeScript, no upstream code; the registry is read into PGMaps' style
model (`../model.ts`) rather than tmap or MapLibre arguments; classes with the same legend text and
symbol become one rule; parts the model cannot draw (label expressions, fonts, marker shapes without
a PGMaps icon, rule-based renderers, raster styles) are reported as diagnostics.

Test fixtures: `testdata/mini_registry.json` is gq's `inst/examples/mini_registry.json`, unchanged;
`testdata/reg_main_excerpt.json` is 15 layers of gq's `inst/registry/reg_main.json`, unchanged
apart from the selection. Both are under gq's MIT License:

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

The PGMaps style library loads the full registry from GitHub at the same pinned commit when a
person asks for it (`src/pages/dev-forestry-roads/gqStyles.ts`); nothing else of gq is bundled.
