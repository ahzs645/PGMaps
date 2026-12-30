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
- **Sources.** The gallery reads DataBC's WMS and CCISS's prepared maps. It also draws
  [BCDataMapper snapshots](#geojson-snapshots). All local data paths respect the deploy base.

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
  "preview": { "place": "Smithers", "at": [-127.17, 54.78], "zoom": 9 },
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
- `minZoom` is where the layer starts to draw. It is never further out than its first style draws: DataBC's
  styles are blank outside the scales they were made for (BEC below zoom 11, the road atlas below 13), and a
  map that asks sooner stays empty without saying why. `node scripts/layer-gallery/check-zooms.mjs [id…]`
  reads it for every style from the layer's `preview`, and `--write` raises a `minZoom` that is too low (48
  of them on 23 December 2026). Large or detailed layers (parcels) may start later still, so a view never
  asks the service for the province.
- `identify` lists the only fields _What's here?_ asks for (`PROPERTYNAME`) and shows.
- `retries` (1 to 4, optional) is for a layer DataBC serves from only some of its servers: its tiles,
  legend and identify are asked again while the service answers an error instead of a picture or JSON
  (`wmsRetry.ts`; tiles through the `pgmaps-wms-retry://` protocol, `wmsRetryProtocol.ts`). The water
  rights licences need it: on 7 December 2026 the `_SP` layer answered `LayerNotDefined` on 7 of 30
  first tries and every tile within two retries, while the `_SV` view the WFS reads answered
  `LayerNotDefined` on 53 of 60 GetMaps. Leave it out for every layer that answers reliably; never
  retry an aborted read.

- `preview` is where the layer's card pictures it (**The preview card**).

### The preview card

Where the dialog has room (640 px of list), a card beside the search shows the layer pointed at or
focused, the first one otherwise: a small live map, what it shows, its licence and its legend. It is
geo-toolkit's `LayerCard`, the same card as the trip planner's search, so a new fact or a layout change
goes there. The map stays mounted from one layer to the next and draws through `GalleryMapLayers`, in the
layer's first style. Narrower than that, each row says it all and no map is built.

`preview` is a place in British Columbia and a whole zoom, at or above `minZoom`, where that first style has
something to see. `node scripts/layer-gallery/pick-previews.mjs [id…]` finds one for a WMS layer: it asks
the service for pictures of 25 towns, closer and closer in, and keeps the clearest. Look at the card
afterwards. Without `preview` the card says there is nothing to draw: only for a layer that is empty at its
source (special purpose areas held no features on 23 December 2026).

A style can filter on codes the data no longer holds (grizzly units by conservation concern, all pests by
severity), so the first style is one seen to draw.

### GeoJSON snapshots

Use `kind: "snapshot"` for a single-geometry GeoJSON file in `/data/` with a `.geojson.gz`
suffix. Set `geometry` to `point`, `line` or `polygon`, plus `color`, `minZoom` and the
same `identify` list as a WMS entry. The optional voltage palette uses the precomputed
`BAND` value and leaves unclassified lines in the base colour. See `power-lines.json`.
Each layer waits for its display zoom before it reads the file. Identify reads only
listed fields from rendered features at the pointer. Multiple tile fragments of the same
record produce one result. Changing opacity leaves the source in place.

Search for **BC power** in the gallery on the road, visual quality, block planning,
relief and LiDAR maps. A page that already reserves clicks, including LiDAR, keeps
its existing identify policy. The [BC Power project](bc-power.md) uses the same
entries. Its initial list applies only before the first local edit.

### Tiles with choices

A tile server that answers a browser (CORS, checked from one) is the `tiles` kind: pictures drawn as
they are served, with `choices` the person picks from (a species, a site, a period) in place of
styles. The `url` holds `{z}`, `{x}`, `{y}` and one `{<choice>}` for each choice, and its host must be
one of `TILE_HOSTS` (`parse.ts`). The stored style is the picks (`species=Sx&site=C4&period=2041_2060`,
`tileChoices.ts`), a pick the layer no longer has falling back to its first option. A picture is never
read at a point: _What's here?_ says `readNote` instead. The legend is a `palette` the pictures are
drawn in (`palettes.ts`), checked against a served tile's own colours.

```json
"access": {
  "kind": "tiles",
  "url": "https://tileserver.thebeczone.ca/data/NewFeas_{period}_{site}_{species}/{z}/{x}/{y}.webp",
  "choices": [{ "id": "species", "label": "Species", "options": [{ "id": "Pl", "label": "Lodgepole pine (Pl)" }] }],
  "minZoom": 5,
  "maxZoom": 12,
  "tileSize": 256,
  "palette": "cciss-published",
  "readNote": "Where a value at a point can be read instead."
}
```

CCISS Spatial's published suitability maps (`cciss-published.json`) are this kind: 16 species, three
sites and seven periods from the tile server the CCISS page reads, so any of the 336 maps is one pick,
with no prepared copy. The prepared lodgepole pine layer (`cciss-suitability.json`) stays for its
numeric download and its _What's here?_.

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
| Retries for a listed layer    | at most 4              | `WMS_MAX_RETRIES`       |
| Wait before the n-th retry    | n × 150 ms             | `WMS_RETRY_STEP_MS`     |

## On the map

- **Tiles that follow the view.** A WMS layer is a raster tile source (`BBOX={bbox-epsg-3857}`), so
  it loads as the map moves and is never removed because the camera moves. A change of style (a year
  of burn severity, BEC outlines) hands over through `useMapLayerHandoff` + `MapRasterHandoff`,
  never a remount (`docs/map-layer-loading.md`). A `tiles` layer is a raster tile source the same
  way, handed over when a pick changes. The prepared CCISS layer draws through
  `MapCategoricalRaster`, which loads its blocks while the camera moves.
- **Where they sit.** The gallery's layers sit together directly under the tool's anchor, first on
  top (`belowAnchorMoves`), and are put back there on every `styledata`:
  - the road plan: under `road-contours` (`SENTINEL_ANCHOR_LAYER_ID`), so over the imagery and the
    plan's overlays and under every engineering layer. Their ids start `road-gallery-`, one of
    `PLAN_OVERLAY_LAYER_PREFIXES`, so the imagery settles under them;
  - the visual quality plan: under the first label (`firstSymbolLayerId`), so over the imagery and
    under the scene's own layers.
  - the LiDAR maps: directly over `RELIEF_ANCHOR` (`lidarGalleryAnchor`), so over the imagery and the
    regional relief and under every LiDAR product; a map without the anchors (the coverage and tile
    maps) takes them under its first label. Their ids start `lidar-gallery-`.
  - the block planner's map: under the first label (`firstSymbolLayerId`), so over the imagery and
    under the plan's own layers. Their ids start `planning-gallery-`.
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
  - the LiDAR maps: between the map's own switches and _Terrain_, in the pane the map's Layers button
    opens (`LidarLayersControl`). One choice for every LiDAR tool, kept in this browser
    (`pgmaps-lidar-layer-gallery`); each side-by-side panel of _Canopy vs maps_ draws them too. They
    offer only tiles (`lidarDrawsGalleryLayer`, the dialog's `offers`): a prepared raster draws
    through the application's deck.gl, the LiDAR plugin brings a deck.gl of its own version, and
    deck.gl refuses a second on one page, which stopped `/dev/lidar/data/` loading at all. So
    `GalleryMapLayers` loads `MapCategoricalRaster` only when one is shown; never import it there
    eagerly.
  - the block planner's map: between _Plan_ and _Base map_, in the pane View → _Layers_ opens
    (`pgmaps-block-planning-layer-gallery`; `docs/forestry-patch-scenarios.md`, **The map's Layers**).

  An access investigation, whose road plan has no Layers list, shows the same settings as a card
  (`LayerGalleryPanel`).

- **What's here?** Holds the map's clicks while on, as a plan tool does: the road plan stands aside
  through `planToolActive`, the visual quality plan through `planReading` (with the measure tool's
  standing). A drawing, a pick, the measure tool, a road plan tool in hand (`galleryReadBlocked`) or
  the road view turns it off, and so does closing the Layers pane. The LiDAR maps keep it off: their
  clicks pick tiles, trees and samples, and the group says so. On the block planner's map it holds
  the block and crossing clicks, and a drawing turns it off. Each WMS layer is
  asked with `GetFeatureInfo` (JSON, its listed fields only); CCISS answers from its own pick at the
  click. A new click aborts the last click's reads.
- **Legends.** The road plan lists each shown layer in its legend (`galleryLegendSections`), whose
  _Layers_ opens the list. On the visual quality plan the gallery's layers are reference overlays,
  listed in the Layers pane, not the plan legend.

## Not offered

Each was looked for on 7 December 2026; add it when what stopped it changes.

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
- **Direct web reads without CORS.** Use a licensed snapshot where available. The optional
  Desktop reader accepts a fixed list of BCDataMapper source names. It never accepts a URL.

## Measuring

Each map's gallery is measured with its own setup in `scripts/map-loading/setups/`, which adds the
forest inventory and changes its style from its row in the map's Layers pane:

- the road plan: `road-gallery.mjs`
  (`--layer road-gallery-vri --layer road-gallery-vri-handoff --host openmaps.gov.bc.ca`);
- the visual quality plan: `visuals-gallery.mjs`
  (`--layer visuals-gallery-vri --layer visuals-gallery-vri-handoff --host openmaps.gov.bc.ca`);
- the block planner's map: `planning-gallery.mjs`
  (`--layer planning-gallery-vri --layer planning-gallery-vri-handoff --host openmaps.gov.bc.ca`).

Two layers have setups of their own on the road plan, because each reads differently:

- the water rights licences, read through the retry protocol: `road-gallery-water.mjs`
  (`--layer road-gallery-water-licences --layer road-gallery-water-licences-handoff
--host openmaps.gov.bc.ca`, at zoom 13);
- CCISS's published tiles, changing species and period: `road-gallery-cciss.mjs`
  (`--layer road-gallery-cciss-published --layer road-gallery-cciss-published-handoff
--host tileserver.thebeczone.ca`, at zoom 9).

The figures are in `docs/map-layer-loading.md`, **What was measured**.

A new access kind, or the gallery on a new map, is measured the same way before it ships.
