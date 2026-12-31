/**
 * The upstream network as map features, coloured by what bcfishpass models for one species on each
 * piece, and the legend that names the colours. Pure.
 */
import { habitatOf, type HabitatSegment, type HabitatSpecies } from '@/lib/watershed/upstreamHabitat'

export const HABITAT_COLOURS = {
  spawning: '#dc2626',
  rearing: '#2563eb',
  accessible: '#0d9488',
  none: '#94a3b8',
} as const

export const HABITAT_LEGEND = [
  { key: 'spawning', label: 'Spawning (modelled)' },
  { key: 'rearing', label: 'Rearing (modelled)' },
  { key: 'accessible', label: 'Reachable, no habitat modelled' },
  { key: 'none', label: 'Not reachable or not modelled' },
] as const

/** A MapLibre colour expression on the features' `habitat` property. */
export const HABITAT_COLOUR_EXPRESSION = [
  'match',
  ['get', 'habitat'],
  'spawning',
  HABITAT_COLOURS.spawning,
  'rearing',
  HABITAT_COLOURS.rearing,
  'accessible',
  HABITAT_COLOURS.accessible,
  HABITAT_COLOURS.none,
] as const

export function habitatFeatures(
  pieces: readonly HabitatSegment[],
  species: HabitatSpecies,
): GeoJSON.FeatureCollection<GeoJSON.LineString | GeoJSON.MultiLineString> {
  return {
    type: 'FeatureCollection',
    features: pieces.flatMap((p) =>
      p.geometry
        ? [
            {
              type: 'Feature' as const,
              geometry: p.geometry,
              properties: {
                id: p.id,
                habitat: habitatOf(p, species),
                lengthM: Math.round(p.lengthM),
                gradientPercent: p.gradient === null ? null : Math.round(p.gradient * 1000) / 10,
                channelWidthM: p.channelWidthM,
                barriersBelow: p.barriersDownstream.length,
              },
            },
          ]
        : [],
    ),
  }
}
