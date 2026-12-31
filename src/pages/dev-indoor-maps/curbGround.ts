/**
 * What the curbs have flat on the ground: the strip of pale concrete at their foot, and the piece of walk that slopes
 * down where a curb is low, with its joints. `campus-curbs.json` says where. It is loaded with the curbs.
 */
import type { ExpressionSpecification, LayerSpecification, Map as MapGL } from 'maplibre-gl'
import { curbPoints, type Curb, type CurbLook } from './curbPieces'
import type { XY } from './solids'

const SOURCE = 'campus-curb-ground'
const METRE_LAT = 111_300
/** Metres across of the strip at a curb's foot, and how long it takes to run out where nothing goes on. */
export const GUTTER = 0.3
const RUN_OUT = 1.2
type Kind = 'gutter' | 'seam' | 'ramp' | 'joint'
type Shape = GeoJSON.Feature<GeoJSON.MultiLineString | GeoJSON.MultiPolygon, { kind: Kind }>

/** The curbs with a strip that go on in one another, each as one list of points. The first is the last of a ring. */
function gutterRuns(curbs: readonly Curb[]) {
  const own = curbs.filter(({ gutter }) => gutter)
  const key = (place: XY) => place.join()
  const starts = new Map(own.map((curb) => [key(curb.line[0]), curb]))
  const ends = new Set(own.map(({ line }) => key(line[line.length - 1])))
  const seen = new Set<Curb>()
  return [...own.filter(({ line }) => !ends.has(key(line[0]))), ...own].flatMap((first) => {
    const run: Curb[] = []
    for (
      let curb: Curb | undefined = first;
      curb && !seen.has(curb);
      curb = starts.get(key(curb.line[curb.line.length - 1]))
    ) {
      seen.add(curb)
      run.push(curb)
    }
    if (!run.length) return []
    return [curbPoints({ ...run[0], dips: [], line: run.flatMap(({ line }, i) => line.slice(i ? 1 : 0)) })]
  })
}

/** The strips with the line along their outer edge. One narrows to nothing at a free end instead of stopping square. */
function gutters(curbs: readonly Curb[]) {
  const strips: XY[][][] = []
  const seams: XY[][] = []
  for (const points of gutterRuns(curbs)) {
    const last = points[points.length - 1]
    const ring = String(points[0].at) === String(last.at)
    const marks = ring ? [] : [0.35, 0.7, 1].flatMap((t) => [t * RUN_OUT, last.along - t * RUN_OUT])
    const all = points.flatMap((point, i) => {
      const before = points[i - 1]
      if (!before) return [point]
      const between = marks
        .filter((mark) => mark > before.along + 0.02 && mark < point.along - 0.02)
        .sort((a, b) => a - b)
        .map((along) => {
          const t = (along - before.along) / (point.along - before.along)
          const mix = (a: XY, b: XY): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
          return { ...point, at: mix(before.at, point.at), out: mix(before.out, point.out), along }
        })
      return [...between, point]
    })
    // The curb is on the high side, so the strip is on the other.
    const outer = all.map(({ at: [lng, lat], out, along }): XY => {
      const t = ring ? 1 : Math.min(1, along / RUN_OUT, (last.along - along) / RUN_OUT)
      const wide = GUTTER * t * (2 - t)
      return [lng - (out[0] * wide) / METRE_LAT / Math.cos((lat * Math.PI) / 180), lat - (out[1] * wide) / METRE_LAT]
    })
    const inner = all.map(({ at }) => at)
    seams.push(outer)
    if (!ring) strips.push([[...inner, ...outer.slice(1, -1).reverse(), inner[0]]])
    else {
      const area = (line: XY[]) =>
        line.slice(1).reduce((sum, [x, y], i) => sum + (line[i][0] - x) * (line[i][1] + y - 2 * line[0][1]), 0)
      const [big, small] = Math.abs(area(inner)) > Math.abs(area(outer)) ? [inner, outer] : [outer, inner]
      // A hole goes round the other way.
      strips.push([big, area(big) > 0 === area(small) > 0 ? [...small].reverse() : small])
    }
  }
  return { strips, seams }
}

/** The strips at the curbs' feet, the sloped pieces as shapes, and the joints that fan out over these. */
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
  const { strips, seams } = gutters(curbs)
  const feature = (kind: Kind, geometry: Shape['geometry']): Shape => ({
    type: 'Feature',
    properties: { kind },
    geometry,
  })
  return {
    type: 'FeatureCollection',
    features: [
      feature('gutter', { type: 'MultiPolygon', coordinates: strips }),
      feature('seam', { type: 'MultiLineString', coordinates: seams }),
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

function layers(look: CurbLook, dark: boolean): [LayerSpecification, under: string][] {
  const { ramp, joint } = tones[look][dark ? 'dark' : 'light']
  const base = { source: SOURCE, minzoom: 17 }
  const kind = (name: string): ExpressionSpecification => ['==', ['get', 'kind'], name]
  const real = tones.real[dark ? 'dark' : 'light']
  return [
    // Simple has no strip: beside every road it is one line more.
    ...(look === 'real'
      ? ([
          [
            {
              ...base,
              id: `${SOURCE}-gutter`,
              type: 'fill',
              filter: kind('gutter'),
              paint: { 'fill-color': real.gutter, 'fill-opacity': grow(17, 18) },
            },
            UNDER.gutter,
          ],
          [
            {
              ...base,
              id: `${SOURCE}-seam`,
              type: 'line',
              filter: kind('seam'),
              paint: {
                'line-color': real.joint,
                'line-width': metres(0.02, 0.4),
                'line-opacity': grow(18, 19, 0.35),
              },
            },
            UNDER.gutter,
          ],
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
