/**
 * A raster data source as a file: where its cells are, how they are tiled, what the values mean and
 * how to colour them. Every built-in source is one JSON file in `sources/` (`catalogue.ts` lists the
 * folder), and a person can bring their own in the same format (`parse.ts`), or bring a GeoTIFF URL
 * or files, which become a source of kind `cog` or `files`. One reader per access kind (`read.ts`)
 * turns any of them into a `RasterWindow` on the source's own grid, which the map draws, the legend
 * keys and Save for GIS writes. DOM and network free.
 */

/** What a source measures, which groups it in a picker and names its legend. */
export type RasterTheme =
  | 'canopy-height'
  | 'biomass'
  | 'forest-loss'
  | 'land-cover'
  | 'forest-age'
  | 'embedding'
  | 'terrain'
  | 'geophysics'
  | 'other'

export const RASTER_THEME_LABELS: Record<RasterTheme, string> = {
  'canopy-height': 'Canopy height',
  biomass: 'Above-ground biomass',
  'forest-loss': 'Forest loss',
  'land-cover': 'Land cover',
  'forest-age': 'Forest age',
  embedding: 'Satellite embeddings',
  terrain: 'Terrain',
  geophysics: 'Geophysics',
  other: 'Other data',
}

/**
 * How the cells are reached. `cog`: one GeoTIFF at a URL. `cog-tiles`: GeoTIFFs named by a
 * degree tile (`tileNames.ts`). `stac`: a STAC search for items over the area, an asset of each,
 * signed where the host asks (`planetary-computer`). `quadkey-cog`: one COG per Web Mercator
 * quadkey (Meta CHM v2). `esri-tiled-image`: an ArcGIS tiled image service's LERC tiles (ETH 2020).
 * `files`: GeoTIFFs the person picks. `none`: listed, not readable here (`unavailable` says why).
 */
export type RasterAccess =
  | { kind: 'cog'; /** An https link, or a file of this site's own (`/data/…`). */ url: string }
  | {
      kind: 'cog-tiles'
      /** URL with `{NS}`, `{EW}`, `{lat}`, `{lon}` (`{lat:2}`, `{lon:3}` zero-padded) and `{year}`. */
      template: string
      /** Side of a tile, degrees. */
      tileDeg: number
      /** Which corner names a tile. */
      corner: 'nw' | 'sw'
    }
  | {
      kind: 'stac'
      api: string
      collection: string
      asset: string
      /** Planetary Computer hands out a read token per collection. */
      sign?: 'planetary-computer'
    }
  | { kind: 'quadkey-cog'; template: string; zoom: number }
  | { kind: 'esri-tiled-image'; url: string }
  | { kind: 'files' }
  | { kind: 'none' }

/** Heights or amounts by class: a cell is in a class when `min < value <= max`. */
export interface RasterClassStyle {
  kind: 'classes'
  classes: { min?: number; max?: number; color: string | null; label: string }[]
}
/** Codes, each its own colour (land cover). A code not listed is clear. */
export interface RasterCategoryStyle {
  kind: 'categories'
  categories: { value: number; color: string | null; label: string }[]
}
/** A continuous ramp from `min` to `max`, clear below `min` (a source brought with no classes). */
export interface RasterRampStyle {
  kind: 'ramp'
  min: number
  max: number
  /** Evenly spaced stops, low to high. */
  colors: string[]
}
export type RasterStyle = RasterClassStyle | RasterCategoryStyle | RasterRampStyle
/** A style defined elsewhere, named in a source file so its colours live once (the block sheet's). */
export interface RasterPresetStyle {
  kind: 'preset'
  preset: 'block-sheet-canopy'
}

export interface RasterValues {
  /** As a legend and a README state it: `m`, `Mg/ha`, `year`, `class`. */
  unit: string
  /** value = cell × scale + offset (a loss year stored as years since 2000). */
  scale?: number
  offset?: number
  /** Cells that hold no data, beside the file's own no-data. */
  nodata?: number[]
  /** Cell type, for saving: what the file holds. */
  type: 'uint8' | 'uint16' | 'float32'
}

export interface RasterSource {
  /** Stable: saved choices and file names use it. */
  id: string
  label: string
  theme: RasterTheme
  /** Grid, date and method, one line. */
  detail: string
  /** The dataset's own page. */
  page: string
  /** Drawn on the map and written in saved files. */
  credit: string
  licence: string
  /** False where the licence forbids commercial use; the picker says so. */
  commercial?: boolean
  /** The day its access was last checked from a browser. */
  checked?: string
  access: RasterAccess
  /** Years a `{year}` template or a STAC search can take; the last is the default. */
  years?: number[]
  values?: RasterValues
  /** In a file a style may be a preset; `parseRasterSource` resolves it. */
  style?: RasterStyle
  /** Why it is not drawn here, for `access.kind` `none`. */
  unavailable?: string
  /** How to use it instead, where it is not drawn here. */
  instead?: string
  /** Cells this source is drawn from at most for one view; a source with no overviews needs it. */
  maxViewCells?: number
  /** Below this zoom the view is not read. */
  minZoom?: number
}

export const isReadable = (source: RasterSource) => source.access.kind !== 'none'
