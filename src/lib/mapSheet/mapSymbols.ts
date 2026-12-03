/**
 * MapLibre paints, layouts and images for sheet symbols, read from the same symbol objects the sheet
 * prints, so a map layer and its sheet cannot drift apart. Widths are points converted at 96/72 CSS
 * pixels; hatched and marker-filled areas become `fill-pattern` tiles, and markers along lines become
 * `symbol-placement: line` icons. Images are added through `keepSymbolImages`, which also answers
 * MapLibre's `styleimagemissing`, so they come back after a style reload. Takes the map structurally;
 * no DOM or network access.
 */
import { areaPatternTile, areaSdfHatchColor, areaSdfTile, iconImage, PX_PER_PT, type RgbaImage } from './symbolRaster'
import type { AreaSymbol, LineMarker, LineSymbol, PointSymbol, SheetSymbol } from './symbols'

export { PX_PER_PT }

/** A short stable hash, for image ids that change only when the drawing does. */
function hash(value: unknown): string {
  const text = JSON.stringify(value)
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}

/** Id of an area's pattern tile, or null when the area has no pattern. */
export function areaPatternId(symbol: AreaSymbol): string | null {
  if (!symbol.hatches?.length && !symbol.markerFill && !symbol.organicHatch) return null
  return `sheet-pattern-${hash([symbol.fill, symbol.fillOpacity, symbol.hatches, symbol.markerFill, symbol.organicHatch])}`
}
/**
 * Id of an area's SDF hatch tile, or null when its hatches cannot be one (`areaSdfHatchColor`). It
 * names only the lines' geometry: the colour comes from the layer, so areas hatched alike in
 * different colours share one image.
 */
export function areaSdfPatternId(symbol: AreaSymbol): string | null {
  if (!areaSdfHatchColor(symbol)) return null
  return `sheet-sdf-${hash(symbol.hatches!.map((h) => [h.angleDeg, h.spacing, h.stroke.width, h.phase ?? 0]))}`
}

/** Options for the map's area patterns. */
export interface MapPatternOptions {
  /**
   * Draw an area whose hatches are one colour as an SDF pattern (`areaSdfPatternId`) over its fill
   * as a plain colour, sharp at any size; other patterns stay coloured tiles. A MapLibre layer reads
   * every pattern it draws as SDF or every one as colour, so a layer that picks its pattern per
   * feature keeps the two kinds apart. Pass `mapPatternsUseSdf(devicePixelRatio)`.
   */
  sdf?: boolean
}

/** Screens from this pixel ratio draw one-colour hatches as SDF patterns (`mapPatternsUseSdf`). */
export const SDF_PATTERN_MIN_PIXEL_RATIO = 2

/**
 * Whether a map on a screen of `devicePixelRatio` draws one-colour hatches as SDF patterns.
 * Measured on 45° lines 8 px apart (3 December): at ratio 2 the SDF tile, drawn at the screen's
 * ratio, kept every line even (within 0.9% of its contrast) and its edge about 0.9 device pixels
 * through each whole zoom, where the coloured tile's edge grew from 0.8 to 1.3. At ratio 1 it was
 * the less even of the two: 4% at whole zooms drawn at twice the ratio (2:1 minification without
 * mipmaps leaves specks) and 5% between them drawn at the ratio, against 1–1.5% for the coloured
 * tile at twice the ratio; so a ratio-1 screen keeps the coloured tile.
 */
export function mapPatternsUseSdf(devicePixelRatio: number): boolean {
  return Number.isFinite(devicePixelRatio) && devicePixelRatio >= SDF_PATTERN_MIN_PIXEL_RATIO
}

export const lineMarkerId = (marker: LineMarker) =>
  `sheet-marker-${hash([marker.icon, marker.size, marker.color, marker.secondary])}`
export const pointSymbolId = (symbol: PointSymbol) =>
  `sheet-point-${hash([symbol.icon, symbol.size, symbol.color, symbol.secondary, symbol.halo])}`

/**
 * MapLibre line paints for a line symbol, bottom first. MapLibre dashes are in line widths, so the
 * point dashes are divided by the stroke width.
 */
export function lineSymbolPaint(symbol: LineSymbol) {
  return symbol.layers.map((stroke) => ({
    'line-color': stroke.color,
    'line-width': stroke.width * PX_PER_PT,
    ...(stroke.opacity !== undefined ? { 'line-opacity': stroke.opacity } : {}),
    ...(stroke.dash ? { 'line-dasharray': stroke.dash.map((value) => value / stroke.width) } : {}),
    ...(stroke.offset ? { 'line-offset': stroke.offset * PX_PER_PT } : {}),
  }))
}

/** Line caps and joins of a line symbol's strokes, matching `lineSymbolPaint`. */
export function lineSymbolLayout(symbol: LineSymbol) {
  return symbol.layers.map((stroke) => ({
    'line-cap': stroke.cap ?? 'butt',
    'line-join': stroke.join ?? 'miter',
  }))
}

/**
 * Symbol layers for a line's repeated markers: each icon is drawn along the line every `spacing`
 * points. MapLibre chooses where the first one falls and drops icons at tile edges, so the count
 * and phase can differ from the sheet's; the spacing and orientation match.
 */
export function lineMarkerLayers(symbol: LineSymbol) {
  return (symbol.markers ?? []).map((marker) => ({
    imageId: lineMarkerId(marker),
    layout: {
      'symbol-placement': 'line' as const,
      'symbol-spacing': Math.max(1, marker.spacing * PX_PER_PT),
      'icon-image': lineMarkerId(marker),
      'icon-rotation-alignment': 'map' as const,
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
      'icon-keep-upright': false,
      ...(marker.offset ? { 'icon-offset': [0, marker.offset * PX_PER_PT] as [number, number] } : {}),
    },
  }))
}

/**
 * MapLibre paints for an area symbol: a plain colour fill, or a `fill-pattern` tile with the fill
 * baked in when the symbol is hatched or marker-filled; then the outline strokes. An `inside` casing
 * draws centred on the edge, since MapLibre cannot clip a line to its polygon.
 */
export function areaSymbolPaint(symbol: AreaSymbol, { sdf = false }: MapPatternOptions = {}) {
  const sdfLines = sdf ? areaSdfHatchColor(symbol) : null
  if (sdfLines)
    return {
      fill: symbol.fill ? { 'fill-color': symbol.fill, 'fill-opacity': symbol.fillOpacity ?? 1 } : null,
      pattern: {
        'fill-pattern': areaSdfPatternId(symbol)!,
        'fill-color': sdfLines.color,
        'fill-opacity': sdfLines.opacity,
      } as { 'fill-pattern': string; 'fill-color'?: string; 'fill-opacity'?: number },
      outline: outlinePaint(symbol),
    }
  const pattern = areaPatternId(symbol)
  return {
    fill: !pattern && symbol.fill ? { 'fill-color': symbol.fill, 'fill-opacity': symbol.fillOpacity ?? 1 } : null,
    pattern: pattern
      ? ({ 'fill-pattern': pattern } as { 'fill-pattern': string; 'fill-color'?: string; 'fill-opacity'?: number })
      : null,
    outline: outlinePaint(symbol),
  }
}

function outlinePaint(symbol: AreaSymbol) {
  return symbol.outline.map((stroke) => ({
    'line-color': stroke.color,
    'line-width': stroke.width * PX_PER_PT,
    ...(stroke.opacity !== undefined ? { 'line-opacity': stroke.opacity } : {}),
    ...(stroke.dash ? { 'line-dasharray': stroke.dash.map((value) => value / stroke.width) } : {}),
  }))
}

/** Layout of a point symbol's icon. */
export function pointSymbolLayout(symbol: PointSymbol) {
  return { 'icon-image': pointSymbolId(symbol), 'icon-allow-overlap': true, 'icon-ignore-placement': true }
}

export interface SymbolImage {
  id: string
  image: RgbaImage
  pixelRatio: number
  /** A signed distance field in alpha, added with MapLibre's `sdf` option. */
  sdf?: true
}

/** Every image a symbol needs on the map, drawn at `pixelRatio`. */
export function symbolImages(symbol: SheetSymbol, pixelRatio: number): SymbolImage[] {
  if (symbol.kind === 'area') {
    const tile = areaPatternTile(symbol, pixelRatio)
    return tile ? [{ id: areaPatternId(symbol)!, image: tile, pixelRatio }] : []
  }
  if (symbol.kind === 'line')
    return (symbol.markers ?? []).map((marker) => ({
      id: lineMarkerId(marker),
      image: iconImage(marker.icon, marker.size, { primary: marker.color, secondary: marker.secondary }, pixelRatio),
      pixelRatio,
    }))
  if (symbol.kind === 'point')
    return [
      {
        id: pointSymbolId(symbol),
        image: iconImage(
          symbol.icon,
          symbol.size,
          { primary: symbol.color, secondary: symbol.secondary },
          pixelRatio,
          symbol.halo,
        ),
        pixelRatio,
      },
    ]
  return []
}

/** The parts of a MapLibre map this module uses. */
export interface SymbolImageMap {
  hasImage(id: string): boolean
  addImage(id: string, image: RgbaImage, options?: { pixelRatio?: number; sdf?: boolean }): void
  on(type: 'styleimagemissing', listener: (event: { id: string }) => void): unknown
  off(type: 'styleimagemissing', listener: (event: { id: string }) => void): unknown
}

/** The finest a map's pattern tiles are drawn, device pixels per CSS pixel. */
export const MAP_PATTERN_MAX_PIXEL_RATIO = 4

/**
 * The pixel ratio to draw a `fill-pattern` tile at on a screen of `devicePixelRatio`. MapLibre
 * keeps a pattern's size fixed in the tile of the whole zoom below the view (its `tileZoom`), so
 * between whole zooms the pattern grows on screen up to twice its size and then snaps back: drawn
 * at the screen's own ratio it softens before each whole zoom. Twice the ratio keeps it sharp
 * (`MAP_PATTERN_MAX_PIXEL_RATIO` at most).
 */
export function mapPatternPixelRatio(devicePixelRatio: number): number {
  const ratio = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1
  return Math.min(MAP_PATTERN_MAX_PIXEL_RATIO, 2 * ratio)
}

/**
 * The images a symbol needs on a map shown at `devicePixelRatio`: icons at that ratio, coloured
 * pattern tiles at `mapPatternPixelRatio` of it, and with `sdf` a one-colour hatch as its SDF tile
 * at the screen's own ratio (an SDF stays sharp enlarged, and shrunk 2:1 it specks).
 */
export function mapSymbolImages(
  symbol: SheetSymbol,
  devicePixelRatio: number,
  { sdf = false }: MapPatternOptions = {},
): SymbolImage[] {
  if (symbol.kind !== 'area') return symbolImages(symbol, devicePixelRatio)
  const id = sdf ? areaSdfPatternId(symbol) : null
  const ratio = Math.min(MAP_PATTERN_MAX_PIXEL_RATIO, devicePixelRatio > 0 ? devicePixelRatio : 1)
  const tile = id ? areaSdfTile(symbol, ratio) : null
  return id && tile
    ? [{ id, image: tile, pixelRatio: ratio, sdf: true }]
    : symbolImages(symbol, mapPatternPixelRatio(devicePixelRatio))
}

/** Adds an image as `mapSymbolImages` made it, SDF or not. */
export function addSymbolImage(map: Pick<SymbolImageMap, 'addImage'>, image: SymbolImage) {
  map.addImage(image.id, image.image, { pixelRatio: image.pixelRatio, ...(image.sdf ? { sdf: true } : {}) })
}

/**
 * Adds the symbols' images (`mapSymbolImages`) now and again whenever MapLibre asks for one it
 * lost, as after `setStyle`. Images are drawn once and kept. Returns the function that stops
 * listening.
 */
export function keepSymbolImages(
  map: SymbolImageMap,
  symbols: readonly SheetSymbol[],
  pixelRatio: number,
  options: MapPatternOptions = {},
): () => void {
  const images = new Map<string, SymbolImage>()
  for (const symbol of symbols)
    for (const image of mapSymbolImages(symbol, pixelRatio, options)) images.set(image.id, image)
  const add = (id: string) => {
    const entry = images.get(id)
    if (!entry || map.hasImage(id)) return
    addSymbolImage(map, entry)
  }
  for (const id of images.keys()) add(id)
  const missing = (event: { id: string }) => add(event.id)
  map.on('styleimagemissing', missing)
  return () => {
    map.off('styleimagemissing', missing)
  }
}
