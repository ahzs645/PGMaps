# Saving a map as a web page

_Save as a web page…_ turns the map on screen into one `.html` file a reader opens in any browser: from a disk, an
email or a web host, with no PGMaps and no server behind it. They can pan and zoom it, switch layers and base map,
point at and click features, read the legend, measure, and download a layer as GeoJSON.

Every map with the map essentials has it (`docs/shared-ui.md`, **Map essentials**): the last button of the status bar,
and the right-click menu (a long press on a phone, where there is no status bar). The status bar steps aside on a
narrow map, so the menu is the way in that is always there.

## What the person chooses

`src/components/ui/map-save-html-dialog.tsx`: a title (the page's name to begin with), the base map it opens on (Map,
Satellite, None) and whether readers can change it, which layers go in and what they are called, the legend, the
details on a feature, the GeoJSON download, and only the features in the current view. After saving, the dialog lists
what could not be taken along, and the file's own card says the same.

## What is in the file, and what is not

| On the page                                                 | In the file                                                                                                                                                       |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GeoJSON layers                                              | All their features (or those in view), at 7 decimals                                                                                                              |
| Vector, raster and PMTiles layers, canvas and image sources | The tiles for the view and two finer levels, within a limit. An `https` source goes on reading online past them; one on this site stops there, and a note says so |
| Terrain and hillshade                                       | Read online                                                                                                                                                       |
| Grids and point clouds the page hands over                  | Their own values and returns, thinned past a limit (below)                                                                                                        |
| Markers, legend, hover and click cards                      | As they look now, with their styles                                                                                                                               |
| deck.gl and three.js layers, a canvas laid over the map     | One flat picture of the view, when the map is looked at straight down without terrain; otherwise left out with a note                                             |
| The base map and satellite imagery                          | Read online: their terms allow use, not a copy. Without a connection the page's own layers still draw                                                             |

The page's sidebar, time sliders and tools do not go along: the file shows the data as it was when it was saved.

## Grids and point clouds

A LiDAR map is worked with, not only looked at. A page that has real values behind its picture (a canopy model, a
ground model, a cloud of returns) hands them over, and the saved page then has:

- **The value under the pointer**, for every grid that is on.
- **Figures** in the legend: hectares and percent by class, mean, median and range, for the whole grid or for an area
  drawn with the measure tool. Other colours, such as the block map sheet's classes, are one choice away.
- **Compare two layers**: two linked maps side by side with a crosshair and a value on each, then _Difference_, the
  second less the first, with its own classes and how closely the two agree. Grids of two cell sizes are compared on
  the coarser one. Clouds can stand side by side too.
- **A profile** along a measured line, through every grid of one unit and the returns within a chosen distance, with
  the figures as CSV.
- **The returns in 3D**, coloured by height, class, intensity or their own colours, with classes switched on and off.
- **Downloads**: each grid as a GeoTIFF in its own coordinate system.

These pages hand theirs over: the data page (imported GeoTIFFs and the LAZ, LAS, COPC or EPT that is loaded), canopy,
trees, volume and structure, canopy vs maps, compare surveys, canopy from your tiles, the regional layers, the model
comparisons and the forest inventory. The three.js walk (`/dev/lidar/walk`) has no map to save.

**To hand over data**, render `<CarriedWithMap give={() => ({ grids, clouds })} />` inside the map
(`src/components/ui/map-carried.tsx`), or call `carryWithMap(map, give)` where there is no React child. `give` is asked
only when someone opens the dialog, and a grid's `read` only when they save. In `src/lib/mapHtml/carried.ts`:

- `layers` names the layers that draw the grid or cloud. It then stands in their place; with none of them on the map it
  goes in switched off.
- `optional` offers it in the dialog without ticking it.
- `quantity` and `unit` decide what shares a chart and what is compared first. Leave them out rather than guess.
- `credit` is the source's own words. A source in `NOT_SAVED` stays out as a grid too.
- `names` says what the map's own layers are called, by layer id; `''` leaves out one that is nothing to a reader, such
  as an empty anchor layer. `canvases` lists the canvases that draw only what is handed over.
- `legend: false` leaves the page's legend out where the figures already say it.

`crsGrid.ts` places a grid from its EPSG code and bounds (`gridOnCrs`) and joins tiles or windows, reading only the
pieces a view touches (`gridOfPieces`, `gridOfWindows`).

A file holds at most 4.2 million cells a grid, 20 million in all, and a million returns (`collectData.ts`). Past that a
grid keeps one real cell of every few, not an average, and the file says so; saving only the current view keeps them
all. Values are kept in 16-bit steps, returns to about a centimetre over a few hundred metres.

## What never goes in

- A source whose terms keep it on this site: `NOT_SAVED` in `model.ts` (Avalanche Canada). **Add a source there when
  its terms forbid copies**; it is matched by source id or by credit, so give the source an `attribution`.
- An address that carries a key (`carriesSecret`): the layer's tiles for the view go in, its address does not.
- Where the person stands: the location dot (`sourceKey={MY_LOCATION}`) and a marker whose label says so
  (`marksPerson`). A new "you are here" marker needs one of the two.
- Attributes nobody will see: with details and downloads both off, only the properties the style reads are kept.

The dialog reminds the person to check each source's terms before they send the file on.

## A map without the essentials

- A full map with its own controls (`controls={null}`): render `<MapMenu />` inside it (`map-essentials.tsx`). It
  adds the menu and no other chrome. The corridor maps do.
- A page with its own row of map buttons: `<MapSaveHtmlButton />`, or `useMapSaveHtml()` for `{ open, dialog }`
  (`map-save-html.tsx`). The walking-distance map and AQmap do.
- A page that offers its own export, or whose map must not leave it: `essentials={{ saveHtml: false }}`.
- A map outside the shared `Map` component: `useSaveHtmlOf(map)` gives the same `{ open, dialog }` for a MapLibre map in
  hand. The LiDAR survey comparison does.

Insets, thumbnails, comparison mirrors and the visual-quality road view go without.

## Making a layer save well

- Name it: a layer id such as `parks-fill` reads as _Parks_. Ids made by React read as _Areas_, _Lines_ or _Points_
  until the person renames them.
- Hover and click cards come from `mapLayerCards` in the toolkit (`hover-arbiter.ts`): a layer that gives
  `renderTooltip` or `renderPopup` keeps its cards. One that opens a React panel from `onClick` shows a table of its
  properties instead.
- A legend goes in when it is a `MapLegendPanel` inside the map. Beside other maps, only the map's own does.

## The code

| File                             | Work                                                                      |
| -------------------------------- | ------------------------------------------------------------------------- |
| `src/lib/mapHtml/model.ts`       | Types and rules, no DOM: grouping, tiles to keep, what must not leave     |
| `src/lib/mapHtml/collect.ts`     | Reads the live map: `surveyMap` for the dialog, `collectMap` for the file |
| `src/lib/mapHtml/carried.ts`     | What a page hands over: grids, clouds, names. No DOM, no weight           |
| `src/lib/mapHtml/crsGrid.ts`     | Placing and joining grids in their own coordinate system                  |
| `src/lib/mapHtml/collectData.ts` | Cuts, thins and packs grids and clouds, no DOM                            |
| `src/lib/mapHtml/freeze.ts`      | Page markup to markup and classes that need no stylesheet                 |
| `src/lib/mapHtml/document.ts`    | The HTML: styles, MapLibre and the data, each gzipped inside it           |
| `src/lib/mapHtml/viewer/`        | The saved page itself: plain JavaScript and CSS, put in as it is          |
| `src/lib/mapMarkers.ts`          | Which markers a map has: MapLibre keeps no list                           |

About 0.7 MB of each file is MapLibre. It is imported as text (`?raw`), not by address: the development server
rewrites a module it is asked for. A page opened from a disk has no origin, so MapLibre and its worker start from
blobs. All of it loads only when
someone saves: `manualChunks` in `vite.config.ts` keeps the text out of the `maplibre` chunk every map loads.

The viewer's scripts (`page.js`, `grids.js`, `clouds.js`, `analysis.js`, `viewer.js`) are joined into one, so they import
only from each other and no two top-level names may be alike; a test checks it. `grids.js` and `clouds.js` have no DOM
and are used by the saver too.

Tests: `src/lib/mapHtml/**/*.test.ts`, `src/pages/dev-lidar/carried.test.ts`, and two that save a map and open the file
from disk: `tests/e2e/map-html.spec.ts` and `tests/e2e/lidar-save-html.spec.ts`.
