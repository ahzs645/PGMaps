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

`identifyFieldAllowed` refuses holder, client, licensee, permittee, applicant, owner, operator,
proponent, consultant, crew, person, company, address and contact fields, and road, section and stream names (PSCIS, FTEN),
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
- **Where they are listed.** Each layer has its eye, its style, opacity, legend (the service's JSON
  `GetLegendGraphic`), order, credit and catalogue page (`GalleryLayerSettings`), and _What's here?_
  sits over them (`GalleryIdentifyControl`), all in the **Layer gallery** group of the map's shared
  Layers pane (`GalleryLayerGroup`, `docs/shared-ui.md`, **Layers lists**). Its **+** opens the
  gallery, and the ribbon's _Layer gallery_ opens Layers beside it. _Hide all_ hides them; _Show all_
  leaves them as the person set them, as it does the imagery. Never a card beside the list:
  - the road plan: between the terrain and the base map, the order they draw in
    (`ReferencePanel`'s `gallery`);
  - the visual quality plan: between _Reference_ (the established VQO polygons) and _Base map_, in
    the pane its Layers button and the ribbon's _Layers_ open.

  An access investigation, whose road plan has no Layers list, shows the same settings as a card
  (`LayerGalleryPanel`).

- **What's here?** Holds the map's clicks while on, as a plan tool does: the road plan stands aside
  through `planToolActive`, the visual quality plan through `planReading` (with the measure tool's
  standing). A drawing, a pick, the measure tool, a road plan tool in hand (`galleryReadBlocked`) or
  the road view turns it off, and so does closing the Layers pane. Each WMS layer is
  asked with `GetFeatureInfo` (JSON, its listed fields only); CCISS answers from its own pick at the
  click. A new click aborts the last click's reads.
- **Legends.** The road plan lists each shown layer in its legend (`galleryLegendSections`), whose
  _Layers_ opens the list. On the visual quality plan the gallery's layers are reference overlays,
  listed in the Layers pane, not the plan legend.

## Not offered

Each was looked for on 7 December 2026; add it when what stopped it changes.

- **Water rights licences** (`WHSE_WATER_MANAGEMENT.WLS_WATER_RIGHTS_LICENCES_SP` on the WMS; the
  ground catalogue reads the `_SV` view by WFS). The WMS answers `LayerNotDefined` on some requests
  and not others: 3 of 12 failed through `/geo/pub/wms` and 1 of 8 through the layer's own endpoint.
  A tile that fails at random would leave holes in the map. Its records also carry the licensee's
  name and address, which identify never reads.
- **First Nations consultative areas** (Profiles of Indigenous Peoples). The Province publishes them
  only through its Consultative Areas Database application, not on the WMS, and what the
  application answers is contact information.
- **Site productivity (PSPL 9.0).** The species site index rasters are 400 MB GeoTIFFs on
  `for.gov.bc.ca`, which answers byte ranges but sends no CORS headers. The forest inventory's
  _What's here?_ reads each stand's site index instead (`SITE_INDEX`, `EST_SITE_INDEX`).
- **Avalanche terrain ratings (ATES zones)** are published to government only. The gallery offers
  the public boundaries of the rated recreation areas.
- **Landslide inventories.** DataBC publishes none on the WMS; terrain stability mapping is the
  gallery's landslide layer where a project has mapped it.
- **CCISS for other species and periods.** The gallery offers the prepared province maps the CCISS
  page builds (`CCISS_PREPARED_MAP_PRODUCTS`), which hold lodgepole pine on zonal sites (C4) only;
  the page itself remains the place to choose a species, a period or a site.
- **Layers without a browser-readable host.** A source that sends no CORS headers is not offered,
  never read through a proxy, as for the raster sources (`docs/raster-sources.md`).

## Measuring

Each map's gallery is measured with its own setup in `scripts/map-loading/setups/`, which adds the
forest inventory and changes its style from its row in the map's Layers pane:

- the road plan: `road-gallery.mjs`
  (`--layer road-gallery-vri --layer road-gallery-vri-handoff --host openmaps.gov.bc.ca`);
- the visual quality plan: `visuals-gallery.mjs`
  (`--layer visuals-gallery-vri --layer visuals-gallery-vri-handoff --host openmaps.gov.bc.ca`).

A new access kind, or the gallery on a new map, is measured the same way before it ships.
