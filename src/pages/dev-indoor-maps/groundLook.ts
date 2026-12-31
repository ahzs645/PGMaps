/**
 * How the ground of campus is drawn: grass, woods, gardens, gravel, roads, lots, walks and crosswalks, from
 * `campus-roads.json`. One list of layers for the web map (`CampusRoads.tsx`) and for PGMaps Field. No DOM and no map.
 */
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl'
import type { GroundTones } from './groundTones'

const only = (...kinds: string[]): ExpressionSpecification => ['in', ['get', 'kind'], ['literal', kinds]]

/** From the ground up. It comes in over half a zoom from `from`: a phone shows the whole of campus from further out. */
export const groundLook = (tones: GroundTones, source: string, from = 14.5): LayerSpecification[] => {
  const base = { source, minzoom: from }
  const fades: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], from, 0, from + 0.5, 1]
  const fill = (id: string, colour: string | ExpressionSpecification, ...kinds: string[]): LayerSpecification => ({
    ...base,
    id,
    type: 'fill',
    filter: only(...kinds),
    paint: { 'fill-color': colour, 'fill-opacity': fades },
  })
  /** Goes under its fills, so it shows round them and not between two that meet. */
  const line = (id: string, colour: string, widths: [far: number, near: number], ...kinds: string[]) =>
    ({
      ...base,
      id,
      type: 'line',
      filter: only(...kinds),
      paint: {
        'line-color': colour,
        'line-opacity': fades,
        'line-width': ['interpolate', ['linear'], ['zoom'], 15, widths[0], 19, widths[1]],
      },
    }) satisfies LayerSpecification
  return [
    fill('campus-grass', tones.grass, 'grass'),
    fill('campus-woods', tones.woods, 'woods'),
    fill('campus-gardens', tones.garden, 'garden'),
    fill(
      'campus-garden-parts',
      ['match', ['get', 'kind'], 'bed', tones.bed, 'water', tones.water, tones.track],
      ...['bed', 'water', 'track'],
    ),
    fill('campus-gravel', tones.gravel, 'gravel'),
    line('campus-roads-case', tones.edge, [0.6, 2.5], 'road', 'parking'),
    fill('campus-roads-fill', tones.asphalt, 'road', 'parking'),
    line('campus-walks-kerb', tones.kerb, [0.4, 2.5], 'walk', 'plaza'),
    fill('campus-plazas', tones.plaza, 'plaza'),
    fill('campus-walks-fill', tones.walk, 'walk'),
    { ...fill('campus-garden-plots', tones.plot, 'plot'), minzoom: 17 },
    { ...fill('campus-crossings', tones.bar, 'crossing'), minzoom: 16.5 },
  ]
}

/** Nearer than this a parking stall is a few pixels wide. */
export const STALL_ZOOM = 16.5
/** The painted lines of the lots, over the map's own ground. */
export const stallColours = { light: '#98a19d', dark: '#7d8f95' } as const
/** Worn white and yellow paint, as in "Real materials". From zoom 19 a line has its own 10 cm. */
export const stallPaint: Record<'light' | 'dark', ExpressionSpecification> = {
  light: ['case', ['get', 'yellow'], '#e9c23f', '#fbfbf8'],
  dark: ['case', ['get', 'yellow'], '#ae9138', '#c4c4bd'],
}
export const stallWidth: ExpressionSpecification = [
  'interpolate',
  ['exponential', 2],
  ['zoom'],
  ...[17, 0.7, 19, 1.2, 21, 4.6],
]
