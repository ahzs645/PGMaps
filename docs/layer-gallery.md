# Layer gallery

The layer gallery is a catalogue of standard reference layers that a person adds to a map: BEC zones,
tenures, parks, wildlife ranges, streams, CCISS suitability and so on. Each layer is read live from
its publisher and shown for reference only. This guide is the contract for the gallery's catalogue
(`src/lib/layerGallery/`), its shared components (`src/components/layer-gallery/`) and the two maps
that offer it today: the road designer's plan and the visual quality page's plan.

## What it is, and what it never is

- **Display only.** A gallery layer is never a constraint, a route-search input, a run input, a
  figure, part of `sceneFingerprint` or `AnalysisInput`, or a legal fact. _What's here?_ only shows
  what the publisher holds under a click.
- **Kept in this browser.** A map's chosen layers, their order, style, opacity and visibility are
  kept in `localStorage` under `pgmaps-<storage>-layer-gallery` (`road`, `visuals`), never in a
  project, scene, saved file or export.
- **Read live.** Nothing is stored or bundled. DataBC layers are DataBC's WMS
  (`https://openmaps.gov.bc.ca/geo/pub/wms`); CCISS is the CCISS page's own prepared maps, resolved
  through `withBase` like every data URL.

## Adding a layer

A layer is one JSON file in `src/lib/layerGallery/sources/`. `catalogue.ts` reads every file
(`import.meta.glob`) and `parse.ts` checks it by hand (`src/lib/jsonGuards.ts`, no schema library);
`layerGallery.test.ts` fails on a file it cannot read. Never add a reader, picker or map layer for one
dataset: a new kind of host is one more access kind in `types.ts`, `parse.ts` and `GalleryMapLayers`.

```json
{
  "id": "ungulate-winter-range",
  "label": "Ungulate winter range",
  "theme": "wildlife",
  "detail": "What the layer shows, in one or two sentences.",
  "page": "https://catalogue.data.gov.bc.ca/dataset/…",
  "credit": "Province of British Columbia",
  "licence": "Open Government Licence – British Columbia",
  "checked": "2026-12-07",
  "keywords": ["UWR", "deer", "moose"],
  "opacity": 0.6,
  "access": {
    "kind": "wms",
    "layer": "WHSE_WILDLIFE_MANAGEMENT.WCP_UNGULATE_WINTER_RANGE_SP",
    "styles": [{ "id": "", "label": "Approved and proposed" }],
    "minZoom": 6,
    "identify": [{ "field": "UWR_NUMBER", "label": "Unit" }]
  }
}
```

- `checked` is the day the layer was drawn, its legend read and its identify answered from a browser.
  Check every style before adding it: a style that draws everything in one colour (VRI's 5324) is left
  out.
- `styles` are the service's own named styles (`""` is the service's default); never style a layer
  here.
- `minZoom` is where the layer starts to draw: large or detailed layers (VRI, parcels, streams) start
  late so a view never asks the service for the province.
- `identify` lists the only fields _What's here?_ asks for (`PROPERTYNAME`) and shows.

### Fields never read

`identifyFieldAllowed` refuses holder, client, licensee, owner, operator, proponent, consultant,
crew, person, company, address and contact fields, and road, section and stream names (PSCIS, FTEN),
as the visual quality, block planning and road design rules do. `ROAD_NAME_FULL` (the road atlas's
public street name) and `REGION_RESPONSIBLE_NAME` (a region) are the two named exceptions. The parse
fails on a refused field, so a file cannot slip one in.

## Limits

| Limit                         | Value                  | Constant                |
| ----------------------------- | ---------------------- | ----------------------- |
| Gallery layers on one map     | 8                      | `MAX_GALLERY_LAYERS`    |
| Lowest opacity                | 5%                     | `MIN_GALLERY_OPACITY`   |
| WMS tile size                 | 512 px                 | `WMS_TILE_SIZE`         |
| Legend rows shown on the card | 24, then "and N more"  | `LEGEND_MAX_ROWS`       |
| Features read under one click | 5 a layer              | `IDENTIFY_MAX_FEATURES` |
| Identify window               | 101 px round the click | `wmsIdentifyUrl`        |

## On the map

- **Tiles that follow the view.** A WMS layer is a raster tile source (`BBOX={bbox-epsg-3857}`), so
  it loads as the map moves and is never removed because the camera moves. A change of style (a year
  of burn severity, BEC outlines) hands over through `useMapLayerHandoff` + `MapRasterHandoff`,
  never a remount (`docs/map-layer-loading.md`). CCISS draws through `MapCategoricalRaster`, which
  loads its blocks while the camera moves.
- **Where they sit.** The gallery's layers sit together directly under the tool's anchor, first on
  top (`belowAnchorMoves`), and are put back there on every `styledata`:
  - the road plan: under `road-contours` (`SENTINEL_ANCHOR_LAYER_ID`), so over the imagery and the
    plan's overlays and under every engineering layer. Their ids start `road-gallery-`, one of
    `PLAN_OVERLAY_LAYER_PREFIXES`, so the imagery settles under them;
  - the visual quality plan: under the first label (`firstSymbolLayerId`), so over the imagery and
    under the scene's own layers.
- **The card.** `LayerGalleryPanel` lists the map's layers: shown or hidden, style, opacity, legend
  (the service's JSON `GetLegendGraphic`), order, credit and the catalogue page. Closing the card
  keeps the layers drawn; opening the gallery shows it again.
- **What's here?** Holds the map's clicks while on, as a plan tool does: the road plan stands aside
  through `planToolActive`, the visual quality plan through `planReading` (with the measure tool's
  standing). A drawing, a pick, the measure tool or the road view turns it off. Each WMS layer is
  asked with `GetFeatureInfo` (JSON, its listed fields only); CCISS answers from its own pick at the
  click. A new click aborts the last click's reads.
- **Legends.** The road plan lists each shown layer in its legend (`galleryLegendSections`). On the
  visual quality plan the gallery's layers are reference overlays, so they are rows in the map's
  Layers control, not the plan legend.

## Not offered

- **Water rights licences** (`WHSE_WATER_MANAGEMENT.WLS_WATER_RIGHTS_LICENCES_SV`), which the ground
  catalogue reads by WFS: its WMS answered `LayerNotDefined` on some requests and not others on
  7 December 2026, with or without the `pub:` prefix. Add it when the WMS draws it on every request.
- **CCISS for other species and periods.** The gallery offers the two prepared province maps the
  CCISS page builds (`CCISS_PREPARED_MAP_PRODUCTS`); the page itself remains the place to choose a
  species, a period or a site.
- **Layers without a browser-readable host.** A source that sends no CORS headers is not offered,
  never read through a proxy, as for the raster sources (`docs/raster-sources.md`).

## Measuring

The road plan's gallery is measured with `scripts/map-loading/setups/road-gallery.mjs`
(`--layer road-gallery-vri --layer road-gallery-vri-handoff --host openmaps.gov.bc.ca`). A new access
kind is measured the same way before it ships.
