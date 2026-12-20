# Notice: bcgov/mature_inventory

`ratioOfMeans.ts` in this folder ports the closed-form ratio-of-means estimator, its 95% confidence
limits and the ROPE test from [bcgov/mature_inventory](https://github.com/bcgov/mature_inventory)
(`shiny_app/serverscripts/react.R`, `shiny_app/serverscripts/stat.R`, `shiny_app/global.R`), read on
20 December 2026 (default branch, shallow clone).

Copyright 2019 Province of British Columbia. Licensed under the Apache License, Version 2.0 (the
"License"); you may not use these files except in compliance with the License. You may obtain a copy of
the License at http://www.apache.org/licenses/LICENSE-2.0. Unless required by applicable law or agreed
to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.

Changes made in PGMaps: translated from R (dplyr) to TypeScript; R's `qt` is `studentTQuantile`
(`studentT.ts`, written for PGMaps); one function per variable instead of five copies; the Fraser
TSA's survey-weighted bootstrap path (`svyratio`) is not ported.

`fixtures/mature-inventory-prince-george.json` holds 178 plot pairs (ground and inventory volume,
rounded to 0.001 m³/ha) taken from the repository's `shiny_app/data` (`lead_vol.rds`,
`sample_data.rds`), which compile the province's ground sample data (BC Data Catalogue, Open
Government Licence – British Columbia). No plot location or identifier is kept.
