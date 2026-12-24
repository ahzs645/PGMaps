# BC drillhole explorer

Open `/dev/drillholes` from the development library. It shows BC mineral
drillholes, assessment reports whose drilling is not digitized, and coal
boreholes, on a map with a table. A chosen hole opens beside them with every
hole of its report in 3D, and its geology log and assays by depth.

## The data is never in this repository

The provincial sources carry no licence that lets this public site republish
them. The page therefore opens a **data package**: one zip the person has. Never
commit a package, its tables or a fixture cut from them; `package.test.ts` uses
made-up rows. If the Province gives permission, record it here before changing
this.

The package is read on the device and kept in this browser
(`pgmaps-drillholes-v1`, listed in `STORE_CATALOGUE` as work, since the site
cannot fetch it again). **Remove** deletes it, **Open another** replaces it, and
a file that fails to read leaves the open one as it was.

## Package format, version 1

A zip with `manifest.json` (`format: "pgmaps-drillholes"`, `version: 1`, `made`
as an ISO date) and these CSV files, each with a heading row. Extra columns and
files are ignored.

| File                               | Columns read                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------ |
| `collars.csv`                      | `id, ar, name, lon, lat, elev, az, dip, len, date, nl, na` (one row per hole)  |
| `reports.csv`                      | `ar, year, lat, lon, work, holes, files, name` (one row per assessment report) |
| `coal.csv`                         | `year, lat, lon, name, prop, depth, rpt`                                       |
| `logs-00.csv` to `logs-15.csv`     | `id, from, to, group, unit`                                                    |
| `assays-00.csv` to `assays-15.csv` | `id, from, to, Au, Ag, Cu, Mo, Zn, Pb` (parts per million)                     |

- `ar` is the report number. **A hole's log and assays are in part `ar` mod 16**,
  not its own `id` mod 16.
- Bit 1 of `work` means the report describes drilling; `holes` counts its
  digitized holes. _Not digitized yet_ is drilling with no digitized holes.
- `nl` and `na` count a hole's log and assay rows. Lengths, depths and elevations
  are metres; `dip` is negative down.
- `group` is an index into `GROUPS` (`src/lib/drillholes/sites.ts`).
- A record with no coordinates is left out.

Holes are drawn as straight lines from their start direction, since the database
has no downhole surveys.

## Code

- `src/lib/drillholes/package.ts` reads and checks a package, `sites.ts` turns it
  into map records and logs (both free of DOM access), `packageStore.ts` keeps it.
- `src/pages/dev-drillholes/` holds the opening screen, the explorer, the record,
  the log and the 3D scene. The table is `BcerTable`.
- URL: `view` (`reports` or `coal`; holes otherwise) and `hole`, the record's id.
