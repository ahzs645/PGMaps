import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as MapGL } from 'maplibre-gl'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { groundEdge } from './groundEdge'
import curbs from './campus-curbs.json'
import paving from './campus-paving.json'
import { curbGround } from './curbGround'
import type { CampusCurbs } from './curbPieces'
import { pavingTones } from './groundTones'
import { groundLines, type GroundShapes, type Paving } from './groundLines'
import {
  GROUND_LEVELS,
  GROUND_PERIOD,
  groundLevels,
  patches,
  rgbOf,
  strip,
  STRIP_WIDE,
  type GroundKind,
  type GroundLevel,
} from './groundTextures'

/** Each picture, over which flat layer of the ground it goes, whose colour it has and which shapes it fills. */
const laid = [
  ['campus-grass', 'grass', 'grass', ['grass']],
  ['campus-woods', 'woods', 'woods', ['woods']],
  ['campus-gardens', 'garden', 'garden', ['garden']],
  ['campus-garden-parts', 'bed', 'bed', ['bed']],
  ['campus-garden-parts', 'water', 'water', ['water']],
  ['campus-garden-parts', 'track', 'track', ['track']],
  ['campus-gravel', 'gravel', 'gravel', ['gravel']],
  ['campus-roads-fill', 'asphalt', 'asphalt', ['road', 'parking']],
  ['campus-plazas', 'concrete', 'plaza', ['plaza']],
  ['campus-walks-fill', 'concrete', 'walk', ['walk']],
  ['campus-garden-plots', 'plot', 'plot', ['plot']],
] as const satisfies readonly (readonly [string, GroundKind, string, readonly string[]])[]
export type GroundTones = Record<(typeof laid)[number][2], string>
type Shape = { surface?: 'asphalt' | 'brick'; shade?: number }
/** What is known of whole shapes of the ground, by their names. */
const known = Object.entries(paving.shapes as Record<string, Shape>)
const named = (surface: Shape['surface']): ExpressionSpecification => [
  'in',
  ['get', 'name'],
  ['literal', known.filter(([, shape]) => shape.surface === surface).map(([name]) => name)],
]
const kindIs = (kind: string): ExpressionSpecification => ['==', ['get', 'kind'], kind]
const turned = (turn: number): ExpressionSpecification => ['all', kindIs('pavers'), ['==', ['get', 'turn'], turn]]
/**
 * What is known of the paving, over the flat shapes: its picture, its colour, and what it covers in
 * `campus-paving.json`. The colours keep the differences of photographs, where white paint tells the light.
 */
const paved = [
  ['pavers16', 'pavers', turned(16)],
  ['pavers-15', 'pavers', turned(-15)],
  ['pavers0', 'grey', turned(0)],
  ['old', 'old', kindIs('old')],
  ['stone', 'stone', kindIs('stone')],
] as const satisfies readonly (readonly [GroundKind, string, ExpressionSpecification])[]

const PAVED = 'campus-ground-paving'
const LINES = 'campus-ground-lines'
const EDGE = 'campus-ground-edge'
const PREFIX = 'campus-ground-'
const grow = (from: number, to: number, most = 1): ExpressionSpecification => [
  'interpolate',
  ['linear'],
  ['zoom'],
  from,
  0,
  to,
  most,
]
/** So many metres across, on the map's own ground, at least `least` pixels. */
const metres = (wide: number | ExpressionSpecification, least = 0): ExpressionSpecification => {
  const at = (zoom: number) => {
    const pixels = 256 / GROUND_PERIOD / 2 ** (21 - zoom)
    const across: ExpressionSpecification = ['*', wide, pixels]
    return [zoom, least ? (['max', least, across] as ExpressionSpecification) : across]
  }
  return ['interpolate', ['exponential', 2], ['zoom'], ...[16, 17, 18, 19, 20, 21, 22].flatMap(at)] as never
}
/** One picture shows from its own zoom to the next one's. The first grows out of the flat colour. */
const shown = (zoom: number): ExpressionSpecification =>
  zoom === GROUND_LEVELS[0]
    ? ['interpolate', ['linear'], ['zoom'], zoom, 0, zoom + 0.6, 1, zoom + 0.999, 1, zoom + 1, 0]
    : ['interpolate', ['linear'], ['zoom'], zoom - 0.001, 0, zoom, 1, zoom + 0.999, 1, zoom + 1, 0]

/**
 * The picture of the layer for `zoom`. Past it on either side comes the picture of that zoom, because MapLibre mixes
 * the last zoom's picture into a new one for a moment, and this way both have the same size on the ground. At every
 * whole zoom it is the layer's own: tiles are made at whole zooms, and one of any zoom must hold this picture.
 */
export const pattern = (name: string, zoom: number, first: number = GROUND_LEVELS[0]): ExpressionSpecification => {
  const own = `${name}-${zoom}`
  const sides = GROUND_LEVELS.filter((other) => other >= first && Math.abs(other - zoom) === 1)
  return [
    'step',
    ['zoom'],
    own,
    ...sides.flatMap((other) => [other + 0.001, `${name}-${other}`, other + 1, own]),
  ] as never
}

/**
 * Puts the pictures over the flat ground of `source`, which stays under them and shows further out. They stay with
 * the map's style, for the next time this look is chosen.
 */
export function addGroundTextures(map: MapGL, source: string, tones: GroundTones, theme: 'light' | 'dark') {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const own = (name: string) => `${PREFIX}${theme}-${name}`
  const colours = pavingTones[theme]
  const pictures = new Map<string, () => GroundLevel[]>([
    // The plazas and the walks have the same picture, each in its own colour.
    ...laid.map(([, name, tone]) => [own(tone), () => groundLevels(name, tones[tone])] as const),
    ...paved.map(([name, colour]) => [own(name), () => groundLevels(name, colours[colour])] as const),
    [own('brick'), () => groundLevels('pavers0', colours.brick)],
    [own('dirt'), () => strip('dirt', theme === 'dark' ? '#1b1a17' : '#5c5140')],
    [own('verge'), () => strip('verge', tones.grass)],
    [own('patches'), patches],
  ])
  const draw = (name: string) => {
    for (const { zoom, image, pixelRatio } of pictures.get(name)?.() ?? []) {
      const id = `${name}-${zoom}`
      if (!map.hasImage(id)) addSymbolImage(map, { id, image, pixelRatio })
    }
  }
  // A new style of the map loses them.
  const missing = ({ id }: { id: string }) => draw(id.slice(0, id.lastIndexOf('-')))
  map.on('styleimagemissing', missing)
  /**
   * A layer for each zoom, not one for all. MapLibre gives a tile the pictures of about its own zoom only, and draws
   * any other as whatever it drew last. With 3D ground a view has tiles of many zooms, and a parking lot would show
   * the court's pavers. Here a tile has the layer's picture or no such layer.
   */
  const fills = (name: string, from: string, filter: ExpressionSpecification, id = name) =>
    GROUND_LEVELS.map(
      (zoom): LayerSpecification => ({
        id: `${PREFIX}${id}-${zoom}`,
        type: 'fill',
        source: from,
        minzoom: zoom === 21 ? 20 : zoom - 2,
        ...(zoom < 20 && { maxzoom: zoom + 2 }),
        filter,
        paint: { 'fill-pattern': pattern(own(name), zoom), 'fill-opacity': shown(zoom) },
      }),
    )
  /** On top of a layer and of what is already on it. */
  const over = (id: string, ...layers: LayerSpecification[]) => {
    const order = map.getLayersOrder()
    const at = order.indexOf(id)
    if (at < 0) return
    const next = order.slice(at + 1).find((other) => !other.startsWith(PREFIX))
    for (const layer of layers) if (!map.getLayer(layer.id)) map.addLayer(layer, next)
  }
  const among = (kinds: readonly string[]): ExpressionSpecification => ['in', ['get', 'kind'], ['literal', [...kinds]]]
  const lay = () => {
    for (const [flat, , tone, kinds] of laid) over(flat, ...fills(tone, source, among(kinds)))
    over('campus-walks-fill', ...layPaving())
    // The grass lies under everything else on campus, so its shape is all of the ground.
    over('campus-crossings', ...fills('patches', source, among(['grass'])))
  }
  const line = (id: string, from: string, filter: ExpressionSpecification, minzoom: number, paint: object) =>
    ({
      id: PREFIX + id,
      type: 'line',
      source: from,
      minzoom,
      filter,
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint,
    }) as LayerSpecification
  const dark = theme === 'dark' ? '#0d0c0b' : '#2a2723'
  const strips = (kind: 'dirt' | 'verge', from: string, filter: ExpressionSpecification) =>
    GROUND_LEVELS.filter((zoom) => zoom > 18).map((zoom) =>
      line(`${kind}-${zoom}`, from, filter, zoom === 21 ? 20 : zoom - 0.5, {
        'line-pattern': pattern(own(kind), zoom, 19),
        'line-width': metres(STRIP_WIDE),
        'line-opacity':
          zoom === 19 ? ['interpolate', ['linear'], ['zoom'], 18.5, 0, 19.3, 1, 20, 1, 20.001, 0] : shown(zoom),
      }),
    )
  /** The pavers and the old concrete, their bands, joints and cracks. */
  const layPaving = (): LayerSpecification[] => {
    const flat = (
      id: string,
      from: string,
      filter: ExpressionSpecification,
      colour: string | ExpressionSpecification,
    ) =>
      ({
        id: `${PREFIX}flat-${id}`,
        type: 'fill',
        source: from,
        minzoom: 16,
        filter,
        paint: { 'fill-color': colour, 'fill-opacity': grow(16, 16.8), 'fill-antialias': false },
      }) satisfies LayerSpecification
    /** A little darker or lighter, by so many hundredths. */
    const shade = (by: number) => `rgba(${by < 0 ? '0,0,0' : '255,255,255'},${Math.abs(by) / (by < 0 ? 100 : 40)})`
    const shaded = known.filter(([, shape]) => shape.shade)
    const wide: ExpressionSpecification = ['get', 'wide']
    return [
      flat('path', source, named('asphalt'), tones.asphalt),
      ...fills('asphalt', source, named('asphalt'), 'path'),
      flat('brick', source, named('brick'), colours.brick),
      ...fills('brick', source, named('brick')),
      ...paved.flatMap(([name, colour, filter]) => [
        flat(name, PAVED, filter, colours[colour]),
        ...fills(name, PAVED, filter),
      ]),
      flat('shade', source, ['in', ['get', 'name'], ['literal', shaded.map(([name]) => name)]], [
        'match',
        ['get', 'name'],
        ...shaded.flatMap(([name, shape]) => [name, shade(shape.shade!)]),
        'rgba(0,0,0,0)',
      ] as never),
      flat('patch', PAVED, kindIs('patch'), [
        'case',
        ['<', ['get', 'by'], 0],
        ['rgba', 0, 0, 0, ['/', ['get', 'by'], -100]],
        ['rgba', 255, 255, 255, ['/', ['get', 'by'], 40]],
      ]),
      // Where the wheels go.
      line('worn', PAVED, kindIs('worn'), 16.5, {
        'line-color': '#000000',
        'line-width': metres(wide),
        'line-blur': metres(['/', wide, 2.2]),
        'line-opacity': grow(16.5, 17.5, 0.05),
      }),
      line('band', PAVED, kindIs('band'), 16.5, {
        'line-color': colours.band,
        'line-width': metres(wide),
        'line-opacity': grow(16.5, 17.5),
      }),
      // The band's own pavers: across it every 10 cm, and a joint along its middle.
      line('band-across', PAVED, kindIs('band'), 19, {
        'line-color': dark,
        'line-width': metres(wide),
        'line-dasharray': [0.035, 0.203],
        'line-opacity': grow(19, 20.5, 0.14),
      }),
      line('band-middle', PAVED, kindIs('band'), 19, {
        'line-color': dark,
        'line-width': metres(0.015, 0.4),
        'line-opacity': grow(19, 20.5, 0.3),
      }),
      ...strips('dirt', PAVED, kindIs('seam')),
      line('slabs', PAVED, kindIs('joint'), 17.8, {
        'line-color': dark,
        'line-width': metres(0.02, 0.5),
        'line-opacity': grow(17.8, 18.8, 0.34),
      }),
      line('crack', PAVED, kindIs('crack'), 17.8, {
        'line-color': dark,
        'line-width': metres(['coalesce', wide, 0.02], 0.5),
        'line-opacity': grow(17.8, 18.8, 0.5),
      }),
      // The yellow line along the middle of Campus Ring Road.
      line('centre', PAVED, kindIs('centre'), 16.5, {
        'line-color': colours.centre,
        'line-width': metres(wide, 0.6),
        'line-opacity': grow(16.5, 17.5, 0.85),
      }),
    ]
  }
  /** Under the flat ground and the basemap's roads, so it shows outside only and leaves University Way its lines. */
  const drawEdge = (shapes: GroundShapes) => {
    const { image, corners } = groundEdge(shapes, rgbOf(tones.grass), rgbOf(tones.woods))
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    canvas.getContext('2d')!.putImageData(new ImageData(image.data, image.width, image.height), 0, 0)
    map.addSource(EDGE, { type: 'canvas', canvas, coordinates: corners, animate: false })
    const order = map.getLayersOrder()
    const flat = order.indexOf('campus-grass')
    const road = order.findIndex((id) => map.getLayer(id)?.type === 'line' && /road|tunnel|street/.test(id))
    map.addLayer(
      {
        id: EDGE,
        type: 'raster',
        source: EDGE,
        minzoom: 14.5,
        paint: { 'raster-opacity': grow(14.5, 15), 'raster-fade-duration': 0 },
      },
      order[road >= 0 && road < flat ? road : flat],
    )
  }
  let slabs: ReturnType<typeof curbGround>
  let lines: ReturnType<typeof groundLines>
  const drawLines = () => {
    map.addSource(LINES, { type: 'geojson', data: lines, tolerance: 0 })
    const joint = line('joint', LINES, kindIs('joint'), 17.8, {
      'line-color': dark,
      'line-width': metres(0.02, 0.5),
      'line-opacity': grow(17.8, 18.8, 0.34),
    })
    over('campus-walks-fill', joint, ...strips('verge', LINES, kindIs('verge')))
  }
  /** What there is to do, in pieces of some milliseconds with a pause between them, so that the page never waits. */
  const work = (jobs: (() => void)[]) => {
    const next = () => {
      const until = performance.now() + 8
      do jobs.shift()?.()
      while (jobs.length && performance.now() < until)
      if (jobs.length) timer = setTimeout(next, 8)
    }
    timer = setTimeout(next, 0)
  }
  /** The flat ground comes first. Until its tiles are there, nothing of this may lie over the basemap. */
  const drawn = new Promise<void>((done) => {
    const look = () => {
      if (!stopped && !map.isSourceLoaded(source)) return
      map.off('sourcedata', look)
      done()
    }
    map.on('sourcedata', look)
    look()
  })
  void Promise.all([map.getSource<GeoJSONSource>(source)?.getData() as Promise<GroundShapes>, drawn]).then(
    ([shapes]) => {
      if (stopped || !map.getSource(source)) return
      work([
        ...[...pictures.keys()]
          .filter((name) => !map.hasImage(`${name}-${GROUND_LEVELS[0]}`))
          .map((name) => () => draw(name)),
        () => map.addSource(PAVED, { type: 'geojson', data: paving as Paving, tolerance: 0 }),
        lay,
        () => (slabs = curbGround((curbs as unknown as CampusCurbs).curbs)),
        () => (lines = groundLines(shapes, paving as Paving, slabs)),
        drawLines,
        () => drawEdge(shapes),
      ])
    },
    () => undefined,
  )
  return () => {
    stopped = true
    clearTimeout(timer)
    map.off('styleimagemissing', missing)
    for (const id of map.getLayersOrder()) if (id.startsWith(PREFIX)) map.removeLayer(id)
    for (const id of [PAVED, LINES, EDGE]) if (map.getSource(id)) map.removeSource(id)
  }
}
