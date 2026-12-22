# City poster

`/dev/poster` frames a city, styles its map and saves it as a print, a wallpaper, a social picture or a
short clip of a route. It opens on Prince George.

## One home for the drawing

The styles, painting, exports, routes and storage are the toolkit's own example, "City poster studio"
(`packages/geo-toolkit/examples/toolkit-consumer/src/poster/`), over the package's
`@pgmaps/geo-toolkit/poster`. PGMaps imports that folder as `@pgmaps/poster-studio/*`, an alias kept in
three places: `vite.config.ts`, `vitest.config.ts` and `tsconfig.json`. Change the drawing there, through
the toolkit's repository, never in a copy here.

What is PGMaps' own is the page (`src/pages/DevPoster.tsx`) and its sidebar (`src/pages/dev-poster/`),
built from the shared controls.

## What differs from the toolkit's example

- It opens on Prince George.
- A real city's poster always prints "© OpenStreetMap contributors", after any signature. The map data's
  licence asks for it, so there is no switch. A small sheet on screen leaves the credit to the caption
  under it, where the two would overlap; the exported file always has it.
- Removing a saved poster or a route asks in a popover, not a browser dialog.
- The six-layer view says when its buildings plate is empty: the map data has buildings from zoom 13.

## Address

`?city=`, `?theme=`, `?size=` and `?layout=` choose the start by ID. `?s=` holds a whole design (the
"Copy link" button): the settings, the area shown, the pin, and the light and weather. Routes are not in it.

## What it keeps and what it asks

Saved posters stay in this browser's local storage, and routes in the IndexedDB database
`geo-toolkit-poster-studio` (listed in `src/lib/storage/siteStorage.ts`).

| Service | Used for | Sent |
| --- | --- | --- |
| OpenFreeMap | The map's tiles and lettering | The tiles in view |
| AWS Terrain Tiles | Relief shading | The tiles in view |
| Photon | Finding a city or an address | The words typed, from three letters |
| FOSSGIS OSRM | Planning a route | The two points |

"Willow Bay" is made up and drawn in the browser, so it needs none of them. It is the one to use in a test.

## Checks

`src/pages/dev-poster/settings.test.ts` covers the settings and the credit.
`scripts/map-loading/setups/poster.mjs` measures the map; its figures are in `docs/map-layer-loading.md`.
