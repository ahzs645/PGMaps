# Trip planner

Open **Dev Library → Trip planner** at `/dev/trip-planner`. It rebuilds the
interaction of three screen recordings of an RV trip planner over British
Columbia, with public data and the site's own systems.

- `/dev/trip-planner` solves the trip leg by leg: a ten-night loop of
  campgrounds from Prince George.
- `/dev/trip-planner?open=search` opens the search over layers and places,
  with a live preview of each.
- `/dev/trip-planner?open=layers` docks the same list beside the map.

`layers=burns,temperature`, `places=camping,cameras` and `basemap=outlined`
turn things on from the address. The trip, vehicle and pins stay in this
browser.

## The trip

Each leg waits its turn, then searches the road network from both ends. The
map draws the roads as the search reaches them, up to three ways are compared,
and the chosen one is rated by its grades. With reduced motion the finished
legs appear without the search. While any data layer is on, the route is a
black and white dashed line, so its colours are not read as the layer's.

Times are estimates from the class of road and the vehicle. The network states
no speed limits, one-way streets or closures, and the page says so. A route
follows mapped roads only. A stop more than 12 km from a road is refused.

| Part | Where |
| --- | --- |
| Search, alternatives and the file format | geo-toolkit `road-search`, `road-network` |
| Vehicles, ratings, dates, answers about the trip | `src/lib/tripPlanner` |
| Grades along a road | `src/lib/routeTools/profile.ts` |
| Layers, places, basemaps and the page's parts | `src/pages/dev-trip-planner` |
| The search box and its preview | `src/components/ui/search-palette.tsx` |

"Ask about this trip" answers a fixed set of questions from the solved legs.
It does not call a language model.

## Data

`public/data/trip-planner/sources.json` names each file's source and licence.

- **Roads** come from the National Road Network (GeoBase, 2018), built by
  `scripts/trip-planner/build-network.mjs`. Do not build them from the Digital
  Road Atlas: its catalogue entry is "Access Only", so nothing derived from it
  may be published. The page may show it live from DataBC's map service.
- **Cameras** come from BC HighwayCams, built by
  `scripts/trip-planner/build-cameras.mjs`. Their pictures are read live.
- **Everything else** is read live when its layer is on: DataBC, DriveBC,
  Environment Canada, NOAA, NASA and OpenStreetMap through OpenFreeMap. The
  cell signal layer uses the site's CRTC coverage file.

Fuel, restaurants and shops come from the basemap's tiles, so they appear from
zoom 14.

Live traffic flow, crash hotspots, airspace, fuel and charging prices, noise,
pollen and scenic routes have no open source for BC. The page says they are not
offered. Do not fill them with invented figures.

## Adding a layer

Add one entry to `TRIP_LAYERS` in `catalogue.ts`. It holds the name, icon, key,
description, source, preview place and how the layer is drawn. The list, the
preview, the legend, the map and the pointer's readout all read that entry.
Timed layers share one time slider, so only one is on at a time
(`toggleLayer`). DataBC layers are drawn in the page's own colours through
`databcStyle.ts`, so a key always matches its map.

Measure it with `scripts/map-loading/setups/trip-planner.mjs`, as
[How map layers load](map-layer-loading.md) describes.
