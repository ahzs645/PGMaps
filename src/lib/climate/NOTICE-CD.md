# cd (New Graph Environment) in PGMaps

`climateDeparture.ts` is a TypeScript port of the statistics of the R package **cd**
(https://github.com/NewGraphEnvironment/cd), reviewed on 20 December 2026: `cd_variables()`,
`cd_baseline()`, `cd_anomaly()`, `cd_trend()` and `cd_compare()` (method `mean_diff`, Welch's t).
cd calls R's `Kendall::MannKendall`, `zyp::zyp.sen` and `stats::t.test`; those are written from their
published definitions, not from those packages' code. `cdRaster.ts` ports the area read of
`cd_extract()` and `cd_crop()` (cells whose centres fall inside the area, unweighted mean, 4 places)
for geotiff.js. `distributions.ts` is PGMaps' own.

cd is released under the MIT licence:

> MIT License
>
> Copyright (c) 2026 New Graph Environment Ltd.
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
> associated documentation files (the "Software"), to deal in the Software without restriction,
> including without limitation the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
> NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
> OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
> CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Data

`fixtures/cd-kootenay-lake.json` holds a few series and result rows of cd's published vignette data
(`inst/vignette-data/kootenay_lake.rds`), built from ERA5-Land (ECMWF, Copernicus Climate Change
Service), CC BY 4.0. Contains modified Copernicus Climate Change Service information. ERA5-Land:
Muñoz-Sabater, J., et al. (2021), Earth System Science Data 13, 4349–4383,
https://doi.org/10.5194/essd-13-4349-2021.
