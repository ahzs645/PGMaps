# Climate-Based Seed Transfer (CBST) adaptation

`cbst.ts` and `source.ts` adapt the seedlot selection of
[bcgov/nr-seedtransfer-map](https://github.com/bcgov/nr-seedtransfer-map), the BC Ministry of Forests'
CBST seedlot selection tool (<https://bcgov.github.io/nr-seedtransfer-map/>), reviewed at commit
`a1c629bf1a85418e7e954714c977b8998f5872af` (18 December 2026). The upstream code is Copyright the
Province of British Columbia and licensed under the Apache License, Version 2.0
(<https://www.apache.org/licenses/LICENSE-2.0>).

What is adapted (from `main.js`, `speciesStore.js` and `becStore.js`):

- the species list with each species' minimum predicted height (percent of local);
- the ordered list of 218 BEC variants whose position keys the tool's point tables;
- the cutblock query: a seed variant is acceptable where its predicted height at the site is at
  least the species' minimum; for several site variants, the seed variants all of them accept;
  registered seedlots are those whose seed variant is acceptable;
- the file names and layout of the tool's published FlatGeobuf tables under `Version_7_0/`.

Changes in this adaptation: TypeScript, no upstream code copied; DOM-free; the seedlot list is ranked
(genetic class A before B, then genetic worth, then predicted height) where the tool lists it in file order for the user to sort;
CCISS species codes are mapped to CBST's (`cbstSpeciesFor`). `fgb.ts` is a reader written from the
published FlatGeobuf format specification; no code from the `flatgeobuf` package (BSD-2-Clause) is
included.

Data: nothing from the tool's data is copied into PGMaps. The page reads the tool's published files
from `bcgov.github.io` at run time with HTTP range requests (BEC 10 variants, April 2022 areas of use,
seedlot data of 18 August 2025). The repository states no separate licence for those tables; they are
BC Government data published with the tool. The test fixtures (`fixtures/*.fgb`) are synthetic, made by
`scripts/forestry/seed-transfer/make-fgb-fixtures.py`; `fixtures/cbst-live-tool.json` records what the
live tool listed for four queries (seedlot numbers and seed variants), for comparison.
