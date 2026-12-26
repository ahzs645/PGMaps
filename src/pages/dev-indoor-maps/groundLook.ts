/**
 * How the ground of campus is drawn: grass, woods, gardens, gravel, roads, lots, walks and crosswalks, from
 * `campus-roads.json`. One list of layers for the web map (`CampusRoads.tsx`) and for PGMaps Field. No DOM and no map.
 */
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl'

interface Tones {
  grass: string
  woods: string
  garden: string
  bed: string
  water: string
  track: string
  plot: string
  gravel: string
  /** Roads and lots. */
  asphalt: string
  /** The line round roads and lots. */
  edge: string
  /** Concrete sidewalks and paved paths. */
  walk: string
  plaza: string
  /** The line round walks and plazas. */
  kerb: string
  /** A crosswalk's painted bars. */
  bar: string
}

/** Pale, as the rest of the map. */
const simple: { light: Tones; dark: Tones } = {
  light: {
    ...{ grass: '#e4eed9', woods: '#cfe0c3', garden: '#dbe8cc', bed: '#c5d9b2', water: '#b5d2de', track: '#e6dcc4' },
    ...{ plot: '#c9bfa8', gravel: '#e8dab9', asphalt: '#d6dbe0', edge: '#b8bfc7' },
    ...{ walk: '#fbf7ee', plaza: '#f1e8d8', kerb: '#c2b9a7', bar: '#ffffff' },
  },
  dark: {
    ...{ grass: '#24332c', woods: '#1b2923', garden: '#293b31', bed: '#32493b', water: '#1c3a4c', track: '#453f34' },
    ...{ plot: '#5a5547', gravel: '#4a4335', asphalt: '#39414b', edge: '#535d69' },
    ...{ walk: '#6a675f', plaza: '#57524a', kerb: '#837e73', bar: '#aeb6c4' },
  },
}
/** The colours of what the ground is made of. Its textures (`groundTextures.ts`) have the same ones in the middle. */
const real: { light: Tones; dark: Tones } = {
  light: {
    ...{ grass: '#b9cc94', woods: '#94ae78', garden: '#adc389', bed: '#93aa6c', water: '#86abb5', track: '#c9b48e' },
    ...{ plot: '#8f7a5c', gravel: '#cdb88e', asphalt: '#a5a29e', edge: '#85827e' },
    ...{ walk: '#ccc6b9', plaza: '#cbc5b7', kerb: '#a19b8e', bar: '#f6f6f2' },
  },
  dark: {
    ...{ grass: '#33452b', woods: '#22321e', garden: '#3b4e31', bed: '#465a37', water: '#24434e', track: '#574b38' },
    ...{ plot: '#4d402f', gravel: '#5c513d', asphalt: '#424140', edge: '#5a5854' },
    ...{ walk: '#6b675f', plaza: '#69655c', kerb: '#7f7b71', bar: '#b9b9b2' },
  },
}

export const groundTones = { simple, real } as const

const only = (...kinds: string[]): ExpressionSpecification => ['in', ['get', 'kind'], ['literal', kinds]]

/** From the ground up. It comes in over half a zoom from `from`: a phone shows the whole of campus from further out. */
export const groundLook = (tones: Tones, source: string, from = 14.5): LayerSpecification[] => {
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
