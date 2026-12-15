import type { MiniAppLayer, MiniAppManifest } from './miniApp'
import { hikingLimits, hikingScale } from './trailDetails'
import type { HikingGroups } from './miniMapIndex'
import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'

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

export function miniMapColour(layer: MiniAppLayer, hiking?: HikingGroups): string | ExpressionSpecification {
  const original = sourceColour(layer)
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

export function miniMapLineLabel(layer: MiniAppLayer, hiking?: HikingGroups) {
  return {
    minzoom: 12,
    layout: {
      'symbol-placement': 'line' as const,
      'symbol-spacing': 360,
      'text-field': ['get', 'name'] as ExpressionSpecification,
      'text-font': ['Open Sans Bold'],
      'text-size': 12,
      'text-max-angle': 35,
      'text-offset': [0, -0.65] as [number, number],
      'text-padding': 4,
      'text-keep-upright': true,
    },
    paint: {
      'text-color': miniMapColour(layer, hiking),
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.6,
    },
  }
}

export function miniMapPalette(manifest: MiniAppManifest) {
  return Array.from(new Map(manifest.layers.flatMap((l) => l.palette ?? []).map((c) => [c.label, c])).values())
}
