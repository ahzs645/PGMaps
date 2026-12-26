/**
 * What a page hands over with its map so a saved copy keeps the data itself, not a picture of it (`docs/map-html.md`,
 * **Grids and point clouds**): grids of real values, and point clouds. A page says so once, with `carryWithMap` or
 * `<CarriedWithMap>`; nothing is read until someone saves. No DOM, and no weight on a page that never saves.
 */
import type { RasterStyle } from '@/lib/rasterSources/types'

/** Longitude and latitude of a picture's corners: north-west, north-east, south-east, south-west. */
export type Corners = readonly (readonly [number, number])[]

export interface CarriedGrid {
  /** Unique on its map. */
  id: string
  label: string
  /** One line on where it comes from: a date, a method, a cell size. */
  detail?: string
  /** What it measures. Grids of one quantity and unit share a chart, and are offered for comparison first. */
  quantity?: string
  unit?: string
  /** Layers on the map that draw it, custom ones too: the grid stands in their place. Without one it goes along switched off. */
  layers?: readonly string[]
  /** Offered in the dialog, and left out until the person asks for it. */
  optional?: boolean
  width: number
  height: number
  corners: Corners
  /** A cell's size on the ground, metres across and down. */
  cell: readonly [number, number]
  /** The grid's own coordinate system and its [west, south, east, north] there, for a GeoTIFF. */
  native?: { epsg: number; bounds: readonly number[] }
  style: RasterStyle
  opacity?: number
  /** Who made it, as its source asks to be credited. */
  credit?: string
  /**
   * The cells, row by row from the north-west: `width` times `height` of them. One too large to hold whole may answer
   * with only the cells of `cut`, and says so.
   */
  read(cut: GridCut): CarriedCells | Promise<CarriedCells>
}
/** The cells a file keeps: from column `left` and row `top`, one of `every` each way, the middle one of its block. */
export interface GridCut {
  left: number
  top: number
  width: number
  height: number
  every: number
}
export interface CarriedCells {
  values: ArrayLike<number>
  noData?: number | null
  /** Set when `values` are the cut's own `width` times `height`. */
  cut?: true
}

/** Returns, each column as long as the others. */
export interface CloudReturns {
  lng: ArrayLike<number>
  lat: ArrayLike<number>
  /** Elevation, metres. */
  z: ArrayLike<number>
  /** ASPRS class codes. */
  kind?: ArrayLike<number> | null
  /** Intensity, on any scale. */
  strength?: ArrayLike<number> | null
  /** Red, green, blue for each return, 0 to 255. */
  rgb?: ArrayLike<number> | null
}
export type CloudColouring = 'z' | 'kind' | 'strength' | 'rgb'

export interface CarriedCloud {
  id: string
  label: string
  detail?: string
  /** The custom layers that draw it. With some named and none of them on the map, it goes along switched off. */
  layers?: readonly string[]
  /** Offered in the dialog, and left out until the person asks for it. */
  optional?: boolean
  count: number
  /** The elevation that stands on the flat map, metres; 0 for a cloud at its own elevations on terrain. */
  base: number
  colouring?: CloudColouring
  /** What the three colours of `rgb` stand for, when they are not the ground's own: 'Tree'. */
  rgbLabel?: string
  pointSize?: number
  /** Class codes switched off on the page. */
  hidden?: readonly number[]
  read(): CloudReturns | Promise<CloudReturns>
}

export interface Carried {
  grids?: readonly CarriedGrid[]
  clouds?: readonly CarriedCloud[]
  /** Canvases laid over the map that draw nothing but what is handed over here. */
  canvases?: readonly (object | null | undefined)[]
  /** What to call the map's own layers in the saved page's list, by layer id; '' leaves one out. */
  names?: Readonly<Record<string, string>>
  /** `false` where the page's legend says only what the grids' and clouds' own do. */
  legend?: boolean
}
export type Carrier = () => Carried

const carriers = new WeakMap<object, Set<Carrier>>()

/** Says what goes along when `map` is saved. `give` is asked each time, so it reads the page as it is then. */
export function carryWithMap(map: object, give: Carrier): () => void {
  const own = carriers.get(map) ?? new Set()
  carriers.set(map, own.add(give))
  return () => void own.delete(give)
}

export function carriedBy(map: object) {
  const all = [...(carriers.get(map) ?? [])].map((give) => give())
  return {
    grids: all.flatMap(({ grids = [] }) => grids),
    clouds: all.flatMap(({ clouds = [] }) => clouds.filter(({ count }) => count > 0)),
    canvases: new Set(all.flatMap(({ canvases = [] }) => canvases)),
    legend: all.every(({ legend }) => legend !== false),
    names: Object.assign({}, ...all.map(({ names }) => names)) as Record<string, string>,
  }
}
