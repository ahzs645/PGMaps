# BCER well explorer

Open `/dev/bcer` from the development library, or from `/misc?tab=bcer`
(the sidebar link, or "Open well record" on a well). The page brings
the [BCER Data Viewer](https://projects.ahmadjalil.com/BCER/) into PGMaps with
the same layout as `/dev/water-temperature`: underline tabs across the top, a
map and list on the left, the chosen record on the right. The `/misc?tab=bcer`
map stays as it was; it links into this page.

## Data

Everything is read from the viewer's static export,
`https://projects.ahmadjalil.com/BCER/data/<path>.json.gz` (plain gzip JSON,
CORS open), through `src/lib/bcer/load.ts`. Each file is read once per page
load and kept; a failed read is not kept, so Retry reads it again.

| File                                 | Used for                                           |
| ------------------------------------ | -------------------------------------------------- |
| `meta`                               | "Data current to" and the credit line              |
| `wells/search` (about 39,600 wells)  | The map, the well list and table, the operator list |
| `wells/detail/manifest`, `batch-{n}` | One well's full record                             |
| `dashboard`, `aggregate-production`  | Dashboard tiles and charts                         |
| `production-explorer`                | Dashboard production explorer                      |
| `operators/{id}`                     | Operator profile                                   |
| `areas/index`, `areas/{code}`        | Area list and profile                              |
| `formations/index`, `formations/{code}` | Formation list and profile                      |

`operators/index` lists only the top 25, so the Operators list is built from
`wells/search` and covers every operator.

Gas is stored in 000 m³. The gas unit choice (000 m³, MCF, 000 MCF) is kept in
`localStorage` (`pgmaps-bcer-gas-unit`); 1 000 m³ = 35.3147 MCF. Liquids follow
it: m³ with 000 m³, barrels with MCF.

## Views and URL

| Tab        | Parameters                | What it shows                                                                                       |
| ---------- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| Wells      | `well`, `table=wells`     | Clustered map or table of every well, colour by orientation, production, first production decade, operator or formation, optional production heatmap; search with `%`/`*` wildcards, area, formation, operator, orientation, producing only, WA range, UWI and month ranges; CSV of the matches. The chosen well's record on the right. |
| Dashboard  | `view=dashboard`          | Totals, average daily and monthly gas by month from first production, gas by production and fiscal year, production explorer, top areas and formations, recent wells and top producers. |
| Operators  | `view=operators&operator` | Every operator, ranked chart, profile with area, formation and orientation breakdowns and its wells. |
| Areas      | `view=areas&area`         | Area codes, profile with fiscal-year gas, top operators, formations, orientation and wells.         |
| Formations | `view=formations&formation` | The same for formation codes.                                                                     |

A well record has nine sections: overview, production (monthly and yearly
gas, oil, condensate, days on production), peers and decline, completions,
gas analysis, drilling, casings, pay zones and abandonment. Every table
exports CSV, and Print prints the record.

## Differences from the BCER Data Viewer

- **Units on the dashboard.** The viewer labels its aggregate charts "000 MCF"
  but plots MCF. Here the charts plot in the chosen unit and say which.
- **Month-12 peer percentile.** The viewer ranks a well's month-12 gas against
  peers' fiscal-year values. That comparison is dropped; the well is ranked
  against its peers on 3-yr and 5-yr gas only. Peak month and month-12
  retention are shown for the well itself.
- **Production snapshot.** The export pads fiscal years past a well's last
  production with zeros; the snapshot shows the last year with any volume.

## Code

- `src/lib/bcer/` — types, DOM-free calculations (`data.ts`, unit tested in
  `data.test.ts`) and the cached reads (`load.ts`).
- `src/pages/DevBcer.tsx` — the page and tabs.
- `src/pages/dev-bcer/` — one file per view, the well record, charts and
  map colours.
- `src/maps/pgdata/bcer.tsx` — the `/misc?tab=bcer` map and its links here.
