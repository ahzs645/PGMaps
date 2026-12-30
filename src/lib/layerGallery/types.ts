/**
 * The layer gallery: reference layers a person adds to a map from a catalogue (BEC zones, tenures,
 * wildlife ranges, CCISS suitability…). One JSON file a layer in `sources/`, checked by `parse.ts`.
 * Display only everywhere: never a constraint, a search or run input, or part of a scene or project.
 * Contract: docs/layer-gallery.md. DOM and network free.
 */

export const GALLERY_THEME_LABELS = {
  ecology: 'Ecology',
  climate: 'Climate change',
  forest: 'Forest inventory',
  disturbance: 'Harvest, fire and pests',
  'forest-tenure': 'Forest tenures',
  planning: 'Plans and objectives',
  'land-status': 'Land status',
  mining: 'Mines and minerals',
  wildlife: 'Wildlife',
  water: 'Water and fish',
  terrain: 'Terrain',
  access: 'Roads, trails and utilities',
  admin: 'Administrative areas',
} as const

export type GalleryTheme = keyof typeof GALLERY_THEME_LABELS

/** The order themes are listed in. */
export const GALLERY_THEMES = Object.keys(GALLERY_THEME_LABELS) as GalleryTheme[]

/** One way to draw a layer: a WMS style, or a prepared CCISS view. The first is the default. */
export interface GalleryStyle {
  /** The service's style name; empty means the service's own default style. */
  id: string
  label: string
}

/** An attribute shown when a person asks what is under a point. Only listed fields are read or kept. */
export interface IdentifyField {
  field: string
  label: string
}

/** A layer of DataBC's openmaps WMS (`WMS_ENDPOINT`), drawn as map tiles in the service's own styles. */
export interface WmsAccess {
  kind: 'wms'
  /** The BCGW object name, without the `pub:` workspace. */
  layer: string
  styles: GalleryStyle[]
  /** No tile is asked for below this map zoom: a detailed layer drawn province-wide is slow and unreadable. */
  minZoom: number
  identify: IdentifyField[]
  /**
   * Reads asked again when the service answers an error (`wmsRetry.ts`), for a layer DataBC serves from only some
   * of its servers. Absent for every layer that answers reliably.
   */
  retries?: number
}

/** The categorical palettes a prepared block raster can be drawn in (`palettes.ts`). */
export const CATEGORICAL_PALETTE_IDS = ['cciss-suitability', 'cciss-trace', 'cciss-published'] as const
export type CategoricalPaletteId = (typeof CATEGORICAL_PALETTE_IDS)[number]

export interface BlocksStyle extends GalleryStyle {
  /** A `categorical-raster-pyramid-v1` manifest, resolved with `withBase` (its folder may live on a data host). */
  manifest: string
  palette: CategoricalPaletteId
}

/** A prepared categorical raster, drawn block by block (`MapCategoricalRaster`). */
export interface BlocksAccess {
  kind: 'categorical-blocks'
  styles: BlocksStyle[]
  /** What the value under a point is, beside its class: a reconstruction, a measured value… */
  pickNote: string
}

/** One thing a person picks for a tile layer (a species, a site, a period); its id is a placeholder in the url. */
export interface TileChoice {
  id: string
  label: string
  /** The first is the layer's default. */
  options: GalleryStyle[]
}

/**
 * Pictures from a tile server that answers a browser (CORS, checked from one), drawn as they are served: the url
 * holds `{z}`, `{x}`, `{y}` and one `{<choice>}` for each choice. A picture is never read at a point.
 */
export interface TilesAccess {
  kind: 'tiles'
  url: string
  choices: TileChoice[]
  minZoom: number
  /** The server's deepest tiles; past it MapLibre enlarges them. */
  maxZoom: number
  tileSize: 256 | 512
  /** The colours the pictures are drawn in, for the legend. */
  palette: CategoricalPaletteId
  /** What *What's here?* says instead of a value: where a value at a point can be read. */
  readNote: string
}

export interface SnapshotAccess {
  kind: 'snapshot'
  path: string
  /** A named BCDataMapper read offered in Desktop only. */
  live?: string
  styles: GalleryStyle[]
  geometry: 'line' | 'point' | 'polygon'
  color: string
  palette?: 'voltage'
  minZoom: number
  identify: IdentifyField[]
}

export type GalleryAccess = WmsAccess | BlocksAccess | TilesAccess | SnapshotAccess

/** Where a layer's preview card looks: a place where it can be seen, no further out than it draws. */
export interface GalleryPreview {
  place: string
  /** Longitude and latitude. */
  at: [number, number]
  zoom: number
}

export interface GalleryLayer {
  id: string
  label: string
  theme: GalleryTheme
  /** What it shows, in a sentence or two. */
  detail: string
  /** The dataset's catalogue page. */
  page: string
  /** Printed with the map's attribution. */
  credit: string
  licence: string
  /** The day its access was last checked from a browser (YYYY-MM-DD). */
  checked: string
  /** Extra words a search matches. */
  keywords: string[]
  /** The opacity it is added at, 0–1. */
  opacity: number
  /** A caution shown on the layer's row, when it needs one (what it is not). */
  caution?: string
  /** Absent when the publisher's default style draws nothing anywhere: the card then says so. */
  preview?: GalleryPreview
  access: GalleryAccess
}
