import type { MiniAppLayer, MiniAppManifest } from './miniApp'
import { hikingLimits, hikingScale } from './trailDetails'
import { miniMapEffort, type HikingGroups, type MiniMapRow } from './miniMapIndex'
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'

// The December BC terrain exports kept difficulty on every tile, but
// removed the colour table. Restore only those known editions on read.
// Future exports carry the palette from Trailforks-trail-difficulty-style.csv.
const legacyLayers = new Map([
  ['bc-offline-trailforks', ['offline']],
  ['bc-offline-trails', ['offline', 'restricted', 'trailforks-overview']],
  ['bc-offline-routes', ['routes']],
  ['bc-trails-local', ['trailforks-exact', 'trailforks-overview']],
])

export function restoreTrailPalette(id: string, layer: MiniAppLayer) {
  if (
    !layer.hiking ||
    !legacyLayers.get(id)?.includes(layer.id) ||
    layer.palette?.some((item) => item.label !== 'Chair lift')
  )
    return
  layer.palette = [
    { label: 'Access', color: '#854E85' },
    { label: 'Easiest', color: '#55D11D' },
    { label: 'Easy', color: '#46B414' },
    { label: 'Intermediate', color: '#148CF0' },
    { label: 'Very difficult', color: '#000000' },
    { label: 'Extremely difficult', color: '#BE0014' },
    { label: 'Second access', color: '#9A8B9A' },
    { label: 'Pro line', color: '#FF8500' },
    { label: 'Difficult', color: '#DC1313' },
    { label: 'Severe', color: '#000000' },
    { label: 'Advanced', color: '#0B4B81' },
    { label: 'Chair lift', color: '#666666' },
    { label: 'Easy intermediate', color: '#2E7D0B' },
    { label: 'Unknown', color: '#FF0000' },
  ]
}

export function canChooseRatings(manifest: MiniAppManifest, hiking?: HikingGroups) {
  return manifest.layers.some((layer) => layer.palette?.length && (layer.hiking || hiking?.has(layer.id)))
}

export function miniMapRowColour(
  layer: MiniAppLayer | undefined,
  row: Pick<MiniMapRow, 'difficulty' | 'lengthM' | 'trail'>,
  sourceRatings: boolean,
) {
  return (
    (!sourceRatings ? miniMapEffort(row)?.color : undefined) ??
    miniMapRatingColour(layer, row.difficulty) ??
    layer?.color
  )
}

// MapLibre interpolates on the renderer thread. A zoom changes only paint,
// so the same local tiles, line IDs and generous hit boxes remain in use.
function widths(extra: number): ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    5,
    0.65 + extra,
    9,
    0.9 + extra,
    12,
    1.35 + extra,
    15,
    1.9 + extra,
    18,
    2.3 + extra,
  ]
}
export const trailWidth = widths(0)
export const trailSelectionWidth = widths(3)

// A light casing separates the selected track from other trails of the
// same difficulty. Keep its original colour as a solid line in the centre.
export function trailHighlight(color: string) {
  return [
    { suffix: '-rim', paint: { 'line-width': widths(10), 'line-color': '#ffffff', 'line-opacity': 0.88 } },
    { suffix: '-halo', paint: { 'line-width': widths(7), 'line-color': color, 'line-opacity': 0.47 } },
    { suffix: '', paint: { 'line-width': widths(1.5), 'line-color': color, 'line-opacity': 1 } },
  ]
}
export const trailOpacity: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 5, 0.65, 10, 0.9, 12, 1]

// A light edge keeps black difficulty lines visible over a dark basemap.
export function darkTrailEdge(layer: MiniAppLayer) {
  const labels = layer.palette?.filter((entry) => entry.color === '#000000').map((entry) => entry.label)
  if (!labels?.length) return
  return {
    filter: ['in', ['get', 'difficulty'], ['literal', labels]] as ExpressionSpecification,
    paint: {
      'line-width': widths(1.3),
      'line-color': '#ffffff',
      'line-opacity': 0.78,
      ...(layer.dashed ? { 'line-dasharray': [3, 2] } : {}),
    },
  }
}

// Only an exact palette match represents a rating. A layer's default colour
// may instead describe the provider or the kind of feature.
export function miniMapRatingColour(layer: MiniAppLayer | undefined, difficulty: string | undefined) {
  return layer?.palette?.find((swatch) => swatch.label === difficulty)?.color
}

// Match only validated labels and colours. A package cannot supply arbitrary style expressions.
function sourceColour(layer: MiniAppLayer): string | ExpressionSpecification {
  if (!layer.palette?.length) return layer.color
  const [first, ...rest] = layer.palette
  const fallback = layer.palette.find((c) => c.label === 'Unknown')?.color ?? layer.color
  return [
    'match',
    ['get', 'difficulty'],
    first.label,
    first.color,
    ...rest.flatMap((c) => [c.label, c.color]),
    fallback,
  ]
}

export function miniMapColour(
  layer: MiniAppLayer,
  hiking?: HikingGroups,
  sourceRatings = false,
): string | ExpressionSpecification {
  const original = sourceColour(layer)
  if (sourceRatings) return original
  if (layer.hiking) {
    const product: ExpressionSpecification = ['number', ['get', 'hike_m2'], -1]
    return [
      'case',
      ['<', product, 0],
      original,
      ['<', product, hikingLimits[0]],
      hikingScale[0].color,
      ['<', product, hikingLimits[1]],
      hikingScale[1].color,
      ['<', product, hikingLimits[2]],
      hikingScale[2].color,
      ['<=', product, hikingLimits[3]],
      hikingScale[3].color,
      hikingScale[4].color,
    ]
  }
  const groups = hiking?.get(layer.id)
  if (!groups?.size) return original
  // Use the same stable MVT IDs as the selection highlight. A match needs
  // only one branch per colour, even on a map with many recorded tracks.
  const [[color, ids], ...rest] = [...groups]
  return ['match', ['id'], ids, color, ...rest.flatMap(([ink, members]) => [members, ink]), original]
}

export function miniMapLineLabel(layer: MiniAppLayer, hiking?: HikingGroups, sourceRatings = false) {
  const trail = layer.hiking || !!layer.palette?.length
  return {
    minzoom: trail ? 12.5 : 12,
    layout: {
      'symbol-placement': 'line' as const,
      'symbol-spacing': 360,
      'text-field': ['get', 'name'] as ExpressionSpecification,
      'text-font': ['Open Sans Bold'],
      'text-size': trail ? (['interpolate', ['linear'], ['zoom'], 12.5, 10, 15, 12] as ExpressionSpecification) : 12,
      'text-max-angle': 35,
      'text-offset': [0, -0.65] as [number, number],
      'text-padding': 4,
      'text-keep-upright': true,
    },
    paint: {
      'text-color': miniMapColour(layer, hiking, sourceRatings),
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.6,
    },
  }
}

export function miniMapPalette(manifest: MiniAppManifest) {
  return Array.from(new Map(manifest.layers.flatMap((l) => l.palette ?? []).map((c) => [c.label, c])).values())
}
