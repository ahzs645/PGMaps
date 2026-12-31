# Street fixture display grid

Contains information licensed under the [Open Government License – City of Prince George](https://gishub.princegeorge.ca/portal/sharing/rest/content/items/fd1682fc05e043b39ef39e3c3ee7a31c/data). The municipal open data catalogue lists Water Hydrant, Storm Catch Basin, Sanitary Manhole and Storm Manhole as public point inventories under this licence. PGMaps clips the records to the city scene, combines the two manhole inventories and generalizes every category to a 25 m grid.

| Display category | Source records | Occupied cells |
| ---------------- | -------------: | -------------: |
| Hydrants         |          1,396 |          1,390 |
| Catch basins     |          3,864 |          2,900 |
| Cover sites      |          5,095 |          3,952 |

The 31 December 2026 extract contains 10,355 records in 6,330 distinct cells across the three categories. A symbol represents a square 25 m on each side. Shared cells show colour bands for the visible categories. Only their presence in each cell and totals across the whole scene are retained. The inventories cannot establish visibility at grade or present conditions. Symbols can appear over a different surface than the original feature. Do not use this view to locate equipment.

## Refresh and checks

Build the base city sheet first. With Node 22, the project dependencies and the pinned bcdatamapper submodule, run the first command for a new municipal download. The second command checks the local file against the scene without network access.

```sh
node --import tsx scripts/corridor/city-fixtures.ts --refresh
node --import tsx scripts/corridor/city-fixtures.ts --check
```

The generator uses bcdatamapper’s checked ArcGIS reader. A constant field expression prevents the server from defaulting to a source identifier. The generator projects geometry in memory and writes only the bounded grid summary. Each layer must be nonempty. A fall in records or occupied cells of more than a fifth pauses replacement for review. Use `--allow-drop` only for a verified change. Review the dated counts in the tests and this note after a refresh.

The optional sheet has no visitor place indices, search entries, selection records or labels. One GPU point batch handles all three toggles. The city remains usable if this sheet fails to load or belongs to another edition.
