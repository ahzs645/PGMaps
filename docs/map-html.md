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
| Markers, legend, hover and click cards                      | As they look now, with their styles                                                                                                                               |
| deck.gl and three.js layers, a canvas laid over the map     | One flat picture of the view, when the map is looked at straight down without terrain; otherwise left out with a note                                             |
| The base map and satellite imagery                          | Read online: their terms allow use, not a copy. Without a connection the page's own layers still draw                                                             |

The page's sidebar, time sliders and tools do not go along: the file shows the data as it was when it was saved.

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

Insets, thumbnails, comparison mirrors and the visual-quality road view go without.

## Making a layer save well

- Name it: a layer id such as `parks-fill` reads as _Parks_. Ids made by React read as _Areas_, _Lines_ or _Points_
  until the person renames them.
- Hover and click cards come from `mapLayerCards` in the toolkit (`hover-arbiter.ts`): a layer that gives
  `renderTooltip` or `renderPopup` keeps its cards. One that opens a React panel from `onClick` shows a table of its
  properties instead.
- A legend goes in when it is a `MapLegendPanel` inside the map.

## The code

| File                          | Work                                                                      |
| ----------------------------- | ------------------------------------------------------------------------- |
| `src/lib/mapHtml/model.ts`    | Types and rules, no DOM: grouping, tiles to keep, what must not leave     |
| `src/lib/mapHtml/collect.ts`  | Reads the live map: `surveyMap` for the dialog, `collectMap` for the file |
| `src/lib/mapHtml/freeze.ts`   | Page markup to markup and classes that need no stylesheet                 |
| `src/lib/mapHtml/document.ts` | The HTML: styles, MapLibre and the data, each gzipped inside it           |
| `src/lib/mapHtml/viewer/`     | The saved page itself: plain JavaScript and CSS, put in as it is          |
| `src/lib/mapMarkers.ts`       | Which markers a map has: MapLibre keeps no list                           |

About 0.7 MB of each file is MapLibre. It is imported as text (`?raw`), not by address: the development server
rewrites a module it is asked for. A page opened from a disk has no origin, so MapLibre and its worker start from
blobs. All of it loads only when
someone saves: `manualChunks` in `vite.config.ts` keeps the text out of the `maplibre` chunk every map loads.

Tests: `src/lib/mapHtml/*.test.ts`, and `tests/e2e/map-html.spec.ts`, which saves a map and opens the file from disk.
