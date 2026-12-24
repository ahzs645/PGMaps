# Raster data sources

One way for any page to offer raster data (canopy height, biomass, forest loss, land cover, or a
person's own) without writing a reader for it: a **source file** says where the cells are, how they
are tiled, what the values mean and how to colour them; one **reader per access kind** turns any of
them into cells on the source's own grid; and the same **map layer, picker, legend and Save for GIS**
work for every source. The road designer's **Canopy height**, **Forest data** and **Terrain rasters**
layers use it.

| Piece                             | Where                                                                        |
| --------------------------------- | ---------------------------------------------------------------------------- |
| Source format, themes             | `src/lib/rasterSources/types.ts`                                             |
| Built-in sources, one file each   | `src/lib/rasterSources/sources/*.json` (`catalogue.ts`)                      |
| Checking a source file            | `src/lib/rasterSources/parse.ts`                                             |
| Readers (one per access kind)     | `src/lib/rasterSources/read.ts`, `tileNames.ts`                              |
| Cells, clipping, GeoTIFF          | `src/lib/rasterSources/window.ts`                                            |
| Colours, legend, `.clr`, `.qml`   | `src/lib/rasterSources/style.ts`                                             |
| Terrain: relief, hillshade, slope | `src/lib/rasterSources/terrain.ts`                                           |
| Saved files and README            | `src/lib/rasterSources/save.ts`                                              |
| Browser fetch and decode          | `src/components/raster-data/rasterDeps.ts`                                   |
| Map layer (view window)           | `src/components/raster-data/RasterViewLayer.tsx`                             |
| Whole grid, stretched and lit     | `stretch.ts`, `FieldLayer.tsx` ([Geophysics rasters](geophysics-rasters.md)) |
| Picker, Add your own              | `RasterSourcePicker.tsx`, `AddRasterSource.tsx`                              |
| The person's sources              | `src/components/raster-data/myRasterSources.ts`                              |
| Save for GIS                      | `RasterSaveSection.tsx`, `saveRasterForGis.ts`                               |

Everything under `src/lib/rasterSources/` is DOM and network free: fetching, opening a GeoTIFF and
decoding LERC are passed in (`ReadDeps`), so the tests stand in for each.

## A source file

```json
{
  "id": "hansen-loss",
  "label": "Global Forest Change: loss year",
  "theme": "forest-loss",
  "detail": "30 m, the year tree cover was lost, 2001–2025 …",
  "page": "https://glad.earthengine.app/view/global-forest-change",
  "credit": "Forest loss © Hansen/UMD/Google/USGS/NASA …",
  "licence": "CC BY 4.0",
  "checked": "2026-12-02",
  "access": {
    "kind": "cog-tiles",
    "template": "https://storage.googleapis.com/…/Hansen_GFC-2025-v1.13_lossyear_{lat:2}{NS}_{lon:3}{EW}.tif",
    "tileDeg": 10,
    "corner": "nw"
  },
  "values": { "unit": "year", "type": "uint8", "offset": 2000, "nodata": [0] },
  "style": { "kind": "classes", "classes": [{ "min": 2000, "max": 2005, "color": "#ffffb2", "label": "2001 - 2005" }] },
  "minZoom": 11,
  "maxViewCells": 6000000
}
```

- **theme**: `canopy-height`, `biomass`, `forest-loss`, `land-cover`, `forest-age`, `embedding`,
  `terrain`, `geophysics` or `other`. A page offers the themes it wants.
- **access.kind**:
  - `cog`: one GeoTIFF at a link, or a file of this site's own (`/data/…`).
  - `cog-tiles`: GeoTIFFs named by a degree tile (`{NS}`, `{EW}`, `{lat:2}`, `{lon:3}`, `{year}`;
    `corner` is the corner a tile is named by).
  - `stac`: a STAC search over the area, an asset of each item; `"sign": "planetary-computer"` asks
    Planetary Computer for a read token per collection.
  - `quadkey-cog`: one COG per Web Mercator quadkey (Meta CHM v2).
  - `esri-tiled-image`: an ArcGIS tiled image service's LERC tiles (ETH 2020).
  - `files`: GeoTIFFs a person picks.
  - `none`: listed only; `unavailable` says why, `instead` how to use it.
- **values**: the unit as the legend and README state it; `scale` and `offset` (a value is
  `cell × scale + offset`); `nodata` beside the file's own; `type`, the cell type a saved file keeps.
- **style**: `classes` (`min < value <= max`, as the block sheet's), `categories` (exact codes), a
  `ramp` (`min` to `max`), or `{"kind": "preset", "preset": "block-sheet-canopy"}`, so the block
  sheet's canopy colours stay defined once (`CANOPY_HEIGHT_CLASSES`).
- **years**: the years a `{year}` template or a STAC search takes; the picker offers them, the last
  is the default.
- **minZoom**, **maxViewCells**: a source with no overviews (Hansen, ESA CCI: one-row strips) is read
  only from this zoom and within this many cells a view.

**Adding a source is adding a file** to `src/lib/rasterSources/sources/`. `rasterSources.test.ts`
fails on a file `parse.ts` does not read, and every page that offers its theme shows it. Before adding
one, check from a browser that its host answers byte ranges and sends CORS headers (a `GET` with
`Range` and an `Origin`, and the preflight), and date it in `checked`. A host that does not is a
`none` source with the reason; never read it through a proxy.

## Bringing your own

**Add your own** in the picker takes:

- a **GeoTIFF link**: checked before it is kept (the host must answer the page, its CRS must be one
  `crsDefinition` knows), drawn at any zoom when it is cloud-optimized;
- a **source file** in the format above (its id gets `my:`), for a tiled set, a STAC collection or
  a service the person has found;
- **GeoTIFF files** from the computer, read through `Blob` slices.

The person names what it shows and its colours (canopy height classes, or a ramp). Links and source
files are kept in this browser (`pgmaps-raster-sources`); files for the visit only. None reaches a
project file. A link or files are fitted on the map once added.

### Terrain rasters

The `terrain` theme is a person's own bare earth, hillshade or slope (`terrain.ts`). Nothing is built
in: the road plan's **Terrain rasters** card opens on **Add your own**. The person says what the file
holds, which sets its unit, and the unit is how the kind is told apart later (`terrainKind`): `m` a
bare earth, `shade` a hillshade, `%` a slope.

- A **bare earth** is coloured over the range its values mostly fall in: the 1st to 99th percentile
  (`VALUE_RANGE_TAIL`) of its coarsest overview, read once when it is added (`sourceValueRange`, and
  not at all where that overview passes `VALUE_RANGE_MAX_CELLS`, when it takes 0 to 2,500 m and says
  so). The ramp's ends are clamped, so no ground is left clear. It is drawn three ways from the
  window's own cells (`terrainRgba`): **Shaded relief** (the elevation ramp lit by the block sheet's
  hillshade, flat ground keeping its colour, a slope away from the sun darkening to
  `RELIEF_AMBIENT` of it and one facing it brightening to `RELIEF_HIGHLIGHT`), **Hillshade**
  (`hillshadeRgba`) or **Slope classes** (`slopeClassRgba`). Both read the block sheet's preset and
  classes, so the plan and a printed sheet light and class the ground alike.
- A **hillshade** file is drawn grey, 1 dark to 255 light, 0 (GDAL's no data for a hillshade) clear.
- A **slope** file is drawn in the block sheet's slope classes with the last split at its 95 %
  overlay (`TERRAIN_SLOPE_STYLE`).

Shading and slope are measured on the cells drawn: zoomed out, those are the file's averaged
overviews, which read gentler than the 1 m ground. The card says which cells are drawn, and under
**Slope classes** says to zoom in or add the slope file. A slope file's own overviews are averaged
slopes, closer to the ground's at every zoom. The layer is display only: it never changes the
project's terrain, a section, a quantity or a search (**Load 1 m DEM** loads a bare earth to design
on). On the plan it sits under every other overlay (`terrainDataBeforeId`).

## Reading and drawing

`readSourceWindows(source, bounds, { maxCells, targetCellM, year, files }, deps)` returns
`RasterWindow`s: cells on the source's own grid and CRS, never resampled. A COG is read from the
coarsest image no coarser than `targetCellM` within `maxCells`; tiles on one grid are joined into one
window (`joinWindows`); files in different CRSs (two UTM zones) stay separate windows.

`RasterViewLayer` with `useRasterView` follows the map through `useViewWindowRead` (the
`useViewWindow` rule: 1.5 × the view, the next window asked for during the move, the superseded read
aborted, the last picture kept until the next is ready), reads at about 2,400 cells across the window,
and draws each window as one picture at its four corners (`windowCorners`), in the style's colours.
Layer ids are `{idPrefix}-{n}`; a page that orders imagery must count them as overlays (the road
plan's `PLAN_OVERLAY_LAYER_PREFIXES`).

## Saving for GIS

`RasterSaveSection` (areas from the host, the map's view, or an area drawn on the map) reads each
area at the source's own cells within `RASTER_SAVE_MAX_CELLS`, clips it (`clipWindow`: a cell is in
when its centre is), and writes a ZIP: each window a GeoTIFF of the source's cell type in its own
CRS (`windowGeoTiff`, `windowGeoKeys`), with no data outside the area (`SAVE_NODATA`: 255, 65535 or
−9999), an ArcGIS `.clr` for the cells it holds, a QGIS `.qml` (discrete for classes, paletted for
categories, interpolated for a ramp), and a README with the cells' meaning, the source's credit and
licence. Files of a person's source are named by its label.

## The catalogue (checked 2 December 2026)

| Source                                    | Theme         | Access                             | Drawn             |
| ----------------------------------------- | ------------- | ---------------------------------- | ----------------- |
| Meta CHM v2                               | canopy height | quadkey COGs, Source Cooperative   | Yes (map tiles)   |
| ETH Global Canopy Height 2020             | canopy height | Esri Living Atlas LERC tiles       | Yes (map tiles)   |
| ESA CCI Biomass v7, 2015–2024             | biomass       | CEDA, 10° GeoTIFFs, CORS `*`       | Yes               |
| Global Forest Change loss year, 2001–2025 | forest loss   | Google Cloud Storage, 10° GeoTIFFs | Yes               |
| ESA WorldCover 2020, 2021                 | land cover    | Planetary Computer STAC, signed    | Yes               |
| Impact Observatory land cover 2017–2023   | land cover    | Planetary Computer STAC, signed    | Yes               |
| Magnetic field, gravity (BC)              | geophysics    | this site, cut from a USGS release | Yes               |
| Meta CHM v1                               | canopy height | Amazon S3, no CORS                 | No                |
| UMD/GLAD canopy height 2019               | canopy height | GLAD server, no CORS, 5.7 GB       | No                |
| SCANFI v2                                 | canopy height | NRCan, no CORS                     | No                |
| NTEMS canopy height 2022                  | canopy height | NFIS WMS, no CORS                  | No                |
| GEDI and ICESat-2                         | canopy height | tracks, not a surface              | No                |
| Dynamic World                             | land cover    | Earth Engine only                  | No                |
| AlphaEarth Foundations embeddings         | embedding     | Source Cooperative COGs, CORS `*`  | No: needs a model |

Each read was checked against GDAL's read of the same box (ESA CCI and Hansen: the same cells;
Meta CHM v2 and ETH: cell for cell in saved files). ESA WorldCover's own bucket sends no CORS headers;
its Planetary Computer copy does.

## Models, not sources

AlphaEarth's embeddings are readable (64 numbers a cell, 10 m, 2017–2025) but are not a value to draw:
a model has to turn them into heights, biomass or classes. The next step is a BC model fitted to
LidarBC canopy heights and VRI classes and measured against held-out LiDAR, like the bench in
[Open canopy and satellite LiDAR sources](research/open-canopy-and-satellite-lidar-2026-11-18.md);
its predictions would then be a source of kind `cog` like any other. Image models (DINOv3, Prithvi,
DeepForest, Segment Anything) run on imagery on a GPU, not in this page, and TreeSatAI is training
data from Germany; none is a source here.
