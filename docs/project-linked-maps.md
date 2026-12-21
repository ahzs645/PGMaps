# Linked maps in PGMaps Projects

Open **Projects → Prince George Census Atlas → Enter** or go to
`/projects/prince-george-census`. A linked map project compares different
numeric indicators for the same set of areas. The indicators, boundaries,
labels and attribution all come from the package's data file.

The Prince George project also appears on Home and in global search. Old
`/dev/atlas` links open this project. The 16 default maps come from 40
Statistics Canada 2021 Census indicators. Income figures refer to 2020.

The desktop sidebar lists the current area's values. Choose a measure to expand
its map. On phones the same controls are in the bottom sheet. A phone
normally shows four maps per page and keeps the marker when you change
pages. Open **Table** to compare all 135 areas with the chosen columns.
Select a row to pin the marker inside that area's boundary or download a
CSV from the table options. The table and picker use the PGMaps theme.

## Create another project

1. Copy `public/data/projects/prince-george-census.json`. Give the package a unique slug and replace all descriptive text, counts and sources.
2. Write an adapter that produces a `linked-areas-v1` snapshot. See `standalone/atlas/scripts/build-census.ts` for an example. Join on stable area identifiers and keep nulls. Put the data preparation in the build, outside the renderer.
3. Supply a workspace like the one below. The file path is local to the PGMaps deployment. The initial list is ordered and must contain 1–16 distinct indicator IDs present in the snapshot. A package can offer more than 16 indicators.
4. Generate the data before the site build. For the example, `npm run projects:linked` uses PGMaps' pinned bcdatamapper checkout. Register new builders in `projects:build`. Regenerate the catalog with `npm run projects:index`, audit the package and test the route on desktop and mobile.

```json
{
  "workspace": {
    "type": "linked-maps",
    "schema": "linked-maps-v1",
    "data": "/data/linked-maps/prince-george.json.gz",
    "initial": ["income", "low-income", "single", "size"]
  }
}
```

The loader accepts JSON or gzip JSON in `/data/linked-maps/` with a lowercase
filename using letters, numbers and hyphens. A failed fetch or invalid payload
offers a retry. A stale `?datasets=` query falls back to project defaults.
Applying a selection preserves other query parameters and stores the ordered
IDs in the URL. The camera and pointer stay local to the open view.

## Snapshot contract

The TypeScript definition is `AtlasData` in `standalone/atlas/src/model.ts`.
Use these fields for the first schema version.

| Field | Meaning |
| --- | --- |
| `schema` | `linked-areas-v1` |
| `title`, `areaLabel`, `areaName` | Compact location name, short area identifier prefix and singular area name |
| `source`, `period`, `attribution`, `limitations` | Short footer and full methodology text for the help panel |
| `metrics` | Ordered definitions with unique lowercase IDs, group, title, detail, source table or vector, unit, numeric limits and 25 hex colours |
| `initial` | Standalone defaults. PGMaps supplies its own list from the workspace. |
| `features` | One record per area with unique string `id`, `name`, parent region `county`, polygon `rings` and one value per metric in the same order |
| `projection` | Central longitude and latitude, followed by positive x and y units per degree |
| `startZoom` | Optional starting zoom from 0.65 to 8, displayed as 100% |
| `city`, `places` | A central label and a list of place tuples in name, longitude, latitude order. The first place sets the starting marker. |
| `roads` | Two line groups from thinner to thicker. Use `[[], []]` for none. |

The `metric` helper interpolates a ramp from space-separated RGB hex stops.
Set the unit to `percent`, `age`, `money`, `count`, `density`, `year` or `decimal`.
Store percentages in points, such as 14.5. Use null for unavailable values.
Colour limits clamp the fill only. Each numeric readout shows the area's value.

Every card uses the same legend component with the selected metric's own
`ramp`, `lo` and `hi`. These limits stay fixed while you move, zoom or change
the grid. The PGMaps host supplies `MapGradientLegendItem` with
`variant="overlay"` and uses `variant="bar"` in the picker. The standalone
React Native renderer takes the same legend properties from
`standalone/atlas/src/drawing.ts`, including a full description for screen
readers. A compact dollar label such as $45k is read as $45,000.

Coordinates are in a local plane with x increasing east and y increasing south.
Use x = (longitude − central longitude) × x scale and y = (central latitude −
latitude) × y scale. Flatten each ring or line as consecutive x,y pairs.
Rings use even–odd filling. Centre the data near the origin within the pan
limits of ±3700 horizontally and ±3100 vertically. The reference view spans
up to 3240 by 3000 units at zoom 1. These local display coordinates are
intended for comparisons over a city or similar area. Reproject or aggregate
incompatible layers to the same geography before linking them.

## Run and verify

```sh
npm run projects:linked
npm run projects:index:check
node .agents/skills/pgmaps-project-builder/scripts/audit-project-package.mjs public/data/projects/prince-george-census.json
npx vitest run src/lib/projectPackages.test.ts src/lib/projectCollections.test.ts src/spaRoutes.test.ts src/maps/project-linked/
npx playwright test tests/e2e/project-linked-maps.spec.ts
```

Use the regular PGMaps development server or serve the Vite production build.
In `standalone/atlas`, install the standalone dependencies with `npm ci`, run
`npm run check`, `npm test` and `npm run build`. To exercise the host as well,
point `ATLAS_URL` at the running project route when running
`npm run test:browser`. The standalone README covers Expo and offline use.

The PGMaps workspace loads this view lazily through
`src/maps/project-linked/ProjectLinkedMaps.tsx`. React Native components,
camera, gestures, data validation and selection are shared. React Native Web
uses canvas on desktop and mobile web. Expo uses native responders and SVG
paths. See `standalone/atlas/PERFORMANCE.md` for measured browser results and
the limits of the native checks.
