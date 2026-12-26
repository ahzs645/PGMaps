/**
 * What the curbs have flat on the ground: the strip of pale concrete at their foot, and the piece of walk that slopes
 * down where a curb is low, with its joints. `campus-curbs.json` says where. It is loaded with the curbs.
 */
import type { ExpressionSpecification, LayerSpecification, Map as MapGL } from 'maplibre-gl'
import { curbPoints, type Curb, type CurbLook } from './curbPieces'
import type { XY } from './solids'

const SOURCE = 'campus-curb-ground'
const METRE_LAT = 111_300
type Shape = GeoJSON.Feature<GeoJSON.MultiLineString | GeoJSON.MultiPolygon, { kind: 'gutter' | 'ramp' | 'joint' }>

/** The strips as the curbs' own lines, the sloped pieces as shapes, and the joints that fan out over these. */
export function curbGround(curbs: readonly Curb[]): GeoJSON.FeatureCollection<Shape['geometry'], Shape['properties']> {
  const ramps: XY[][][] = []
  const joints: XY[][] = []
  for (const curb of curbs) {
    if (!curb.dips?.some(([, , , , , behind]) => behind)) continue
    const points = curbPoints(curb)
    /** A place on the curb's line, so many metres along it and so many behind it. */
    const place = (along: number, behind = 0): XY => {
      const i = Math.max(1, Math.min(points.length - 1, points.findIndex((point) => point.along >= along) >>> 0))
      const [a, b] = [points[i - 1], points[i]]
      const t = Math.max(0, Math.min(1, (along - a.along) / (b.along - a.along)))
      const [lng, lat] = [0, 1].map((k) => a.at[k] + (b.at[k] - a.at[k]) * t)
      const [east, north] = [0, 1].map((k) => (a.out[k] + (b.out[k] - a.out[k]) * t) * behind)
      return [lng + east / METRE_LAT / Math.cos((lat * Math.PI) / 180), lat + north / METRE_LAT]
    }
    for (const [start, lip, lipEnd, end, , behind] of curb.dips) {
      if (!behind) continue
      const lips = [lip, ...points.map(({ along }) => along).filter((v) => v > lip + 0.05 && v < lipEnd - 0.05), lipEnd]
      const back = lips.map((along) => place(along, behind))
      const front = lips.map((along) => place(along))
      const [left, right] = [place(start), place(end)]
      ramps.push([[left, ...front, right, ...[...back].reverse(), left]])
      joints.push([left, ...back, right], [front[0], back[0]], [front[front.length - 1], back[back.length - 1]])
    }
  }
  const feature = (kind: Shape['properties']['kind'], geometry: Shape['geometry']): Shape => ({
    type: 'Feature',
    properties: { kind },
    geometry,
  })
  return {
    type: 'FeatureCollection',
    features: [
      feature('gutter', { type: 'MultiLineString', coordinates: curbs.filter((c) => c.gutter).map((c) => c.line) }),
      feature('ramp', { type: 'MultiPolygon', coordinates: ramps }),
      feature('joint', { type: 'MultiLineString', coordinates: joints }),
    ],
  }
}

/** Metres on the ground in pixels, at the latitude of campus. */
const metres = (wide: number, least = 0): ExpressionSpecification => {
  const at = (zoom: number) => (wide * 512 * 2 ** zoom) / (40_075_017 * Math.cos((53.8925 * Math.PI) / 180))
  return ['interpolate', ['exponential', 2], ['zoom'], ...[16, 18, 20, 22, 24].flatMap((zoom) => [zoom, Math.sign(at(zoom)) * Math.max(least, Math.abs(at(zoom)))])] as never // prettier-ignore
}
const grow = (from: number, to: number, most = 1): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  from,
  0,
  to,
  most,
]
const tones = {
  simple: { light: { ramp: '#ede5d6', joint: '#b8af9d' }, dark: { ramp: '#605d56', joint: '#99948a' } },
  real: {
    light: { ramp: '#e6e1d5', joint: '#2a2723', gutter: '#c3beb3' },
    dark: { ramp: '#7b766c', joint: '#0d0c0b', gutter: '#5e5b54' },
  },
}
/** Each goes under the first of the map's own layers over it: the walks' edge for the strip, the garden's plots. */
const UNDER = { gutter: 'campus-walks-kerb', ramp: 'campus-garden-plots' }

const GUTTER = 0.3
function layers(look: CurbLook, dark: boolean): [LayerSpecification, under: string][] {
  const { ramp, joint } = tones[look][dark ? 'dark' : 'light']
  const base = { source: SOURCE, minzoom: 17 }
  const kind = (name: string): ExpressionSpecification => ['==', ['get', 'kind'], name]
  const real = tones.real[dark ? 'dark' : 'light']
  /** The line has the curb on its right, so the strip is to its left. */
  const strip = (id: string, colour: string, wide: number, off: number, opacity: ExpressionSpecification) =>
    ({
      ...base,
      id: `${SOURCE}-${id}`,
      type: 'line',
      filter: kind('gutter'),
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': colour,
        'line-width': metres(wide, 0.4),
        'line-offset': metres(-off),
        'line-opacity': opacity,
      },
    }) satisfies LayerSpecification
  return [
    // Simple has no strip: beside every road it is one line more.
    ...(look === 'real'
      ? ([
          [strip('gutter', real.gutter, GUTTER, GUTTER / 2, grow(17, 18)), UNDER.gutter],
          [strip('seam', real.joint, 0.02, GUTTER, grow(18, 19, 0.35)), UNDER.gutter],
        ] as [LayerSpecification, string][])
      : []),
    [
      {
        ...base,
        id: `${SOURCE}-ramp`,
        type: 'fill',
        filter: kind('ramp'),
        paint: { 'fill-color': ramp, 'fill-opacity': grow(17, 18, look === 'real' ? 0.55 : 1) },
      },
      UNDER.ramp,
    ],
    [
      {
        ...base,
        id: `${SOURCE}-joint`,
        type: 'line',
        filter: kind('joint'),
        paint: {
          'line-color': joint,
          'line-width': metres(0.02, look === 'real' ? 0.6 : 1),
          'line-opacity': grow(17.8, 18.8, look === 'real' ? 0.45 : 0.8),
        },
      },
      UNDER.ramp,
    ],
  ]
}

/** Draws them until the function that it returns is called. */
export function addCurbGround(map: MapGL, curbs: readonly Curb[], look: CurbLook, dark: boolean) {
  if (map.getSource(SOURCE)) return () => {}
  map.addSource(SOURCE, { type: 'geojson', data: curbGround(curbs), tolerance: 0 })
  for (const [layer, under] of layers(look, dark)) map.addLayer(layer, map.getLayer(under) ? under : undefined)
  return () => {
    for (const id of map.getLayersOrder()) if (map.getLayer(id)?.source === SOURCE) map.removeLayer(id)
    if (map.getSource(SOURCE)) map.removeSource(SOURCE)
  }
}
