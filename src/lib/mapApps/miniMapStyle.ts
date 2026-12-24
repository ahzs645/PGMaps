import { ONLINE_BOLD_LABEL_FONT } from '../fieldNotes/streetStyle'
import type { MiniAppLayer, MiniAppManifest } from './miniApp'
import { hikingLimits, hikingProductRating, hikingScale } from './trailDetails'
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

/**
 * Trail names come in from far out: the longest trails are placed first and MapLibre drops whatever would
 * collide, so a lone trail is named at once and a crowded network fills in as the map gets closer.
 * From far out a trail bends too sharply for text to follow it, and MapLibre then draws none: the name
 * stands level on the trail instead, and follows the line from `trailLabelAlong`.
 */
const trailLabelZoom = 9.5
const trailLabelAlong = 16
const longestFirst: ExpressionSpecification = ['-', ['to-number', ['get', 'length_m'], 0]]
const trailLabelSize: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 12.5, 10, 15, 12]
// Space round a name keeps the overview readable; close up, the names may sit nearer together.
const trailLabelPadding: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 10, 14, 13, 4]

export function miniMapLineLabel(layer: MiniAppLayer, hiking?: HikingGroups, sourceRatings = false) {
  const trail = layer.hiking || !!layer.palette?.length
  return {
    minzoom: trail ? trailLabelZoom : 12,
    layout: {
      'symbol-placement': 'line' as const,
      'symbol-spacing': 360,
      'text-field': ['get', 'name'] as ExpressionSpecification,
      'text-font': ONLINE_BOLD_LABEL_FONT,
      'text-size': trail ? trailLabelSize : 12,
      'text-max-angle': trail ? (['step', ['zoom'], 360, trailLabelAlong, 45] as ExpressionSpecification) : 35,
      ...(trail
        ? {
            'text-rotation-alignment': [
              'step',
              ['zoom'],
              'viewport',
              trailLabelAlong,
              'map',
            ] as unknown as ExpressionSpecification,
          }
        : {}),
      'text-offset': [0, -0.65] as [number, number],
      'text-padding': trail ? trailLabelPadding : 4,
      ...(trail ? { 'symbol-sort-key': longestFirst } : {}),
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

export const ratingOptions = [
  { value: 'source', label: 'Source ratings' },
  { value: 'hiking', label: 'Hiking estimates' },
] as const

type RenderedTrail = {
  id?: string | number
  sourceLayer?: string
  properties: Record<string, unknown> | null
}

type Swatch = { label: string; color: string }
export type TrailKeySection = { title: string; items: Swatch[] }

// Query just the painted lines, never labels, selection halos or the full search index.
// The same trail can cross several tiles. Keep only distinct ratings in palette order.
export function trailLegend(
  manifest: MiniAppManifest,
  hiking: HikingGroups | undefined,
  sourceRatings: boolean,
  hidden: readonly string[] = [],
) {
  const lines = manifest.layers.filter((l) => l.geometry === 'line')
  const choose = canChooseRatings(manifest, hiking)
  const hasEffort = !!hiking?.size || lines.some((l) => l.hiking)
  const estimates = hasEffort && !sourceRatings
  const title = estimates ? ratingOptions[1].label : hasEffort ? ratingOptions[0].label : 'Difficulty'
  const palette = miniMapPalette(manifest)
  const visible = lines.filter(
    (l) => !hidden.includes(l.id) && (l.palette || (estimates && (l.hiking || hiking?.has(l.id)))),
  )
  const layers = new Map(visible.map((l) => [l.id, l]))
  // Older packages use a stable feature ID instead of hike_m2. Invert the
  // colour groups once per mode/layer change, never once per rendered line.
  const legacy = new Map<number, string>()
  if (estimates && hiking) {
    for (const layer of visible) {
      if (layer.hiking) continue
      for (const [color, ids] of hiking.get(layer.id) ?? []) {
        for (const id of ids) legacy.set(id, color)
      }
    }
  }
  function inView(features: readonly RenderedTrail[]) {
    const source = new Set<string>()
    const effort = new Set<string>()
    for (const { id, sourceLayer, properties } of features) {
      const layerId = sourceLayer ?? properties?.layer_id
      const layer = typeof layerId === 'string' ? layers.get(layerId) : visible.length === 1 ? visible[0] : undefined
      if (!layer) continue
      if (estimates) {
        const color = layer.hiking ? hikingProductRating(properties?.hike_m2)?.color : legacy.get(Number(id))
        if (color) {
          effort.add(color)
          continue
        }
      }
      // Match the renderer's source-colour fallback when an estimate is missing.
      if (layer.palette) {
        const swatch = layer.palette.find((entry) => entry.label === properties?.difficulty)
        if (swatch) source.add(swatch.label)
        else if (layer.palette.some((entry) => entry.label === 'Unknown')) source.add('Unknown')
      }
    }
    const sections: TrailKeySection[] = []
    if (effort.size)
      sections.push({ title: ratingOptions[1].label, items: hikingScale.filter((c) => effort.has(c.color)) })
    const items = palette.filter((c) => source.has(c.label))
    if (items.length) sections.push({ title: hasEffort ? ratingOptions[0].label : 'Difficulty', items })
    return sections
  }
  return {
    single: lines.length === 1 && choose ? lines[0].id : undefined,
    choose,
    title,
    layerIds: [...layers.keys()],
    inView,
  }
}
