import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as MapGL } from 'maplibre-gl'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { groundEdge } from './groundEdge'
import { groundLines, type GroundShapes } from './groundLines'
import { GROUND_LEVELS, groundLevels, patches, rgbOf, type GroundKind, type GroundLevel } from './groundTextures'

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
  ['campus-plazas', 'plaza', 'plaza', ['plaza']],
  ['campus-walks-fill', 'concrete', 'walk', ['walk']],
  ['campus-garden-plots', 'plot', 'plot', ['plot']],
] as const satisfies readonly (readonly [string, GroundKind, string, readonly string[]])[]
export type GroundTones = Record<(typeof laid)[number][2], string>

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
export const pattern = (name: string, zoom: number): ExpressionSpecification => {
  const own = `${name}-${zoom}`
  const sides = GROUND_LEVELS.filter((other) => Math.abs(other - zoom) === 1)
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
  const pictures = new Map<string, () => GroundLevel[]>([
    ...laid.map(([, name, tone]) => [own(name), () => groundLevels(name, tones[tone])] as const),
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
  const fills = (name: string, kinds: readonly string[]) =>
    GROUND_LEVELS.map(
      (zoom): LayerSpecification => ({
        id: `${PREFIX}${name}-${zoom}`,
        type: 'fill',
        source,
        minzoom: zoom === 21 ? 20 : zoom - 2,
        ...(zoom < 20 && { maxzoom: zoom + 2 }),
        filter: ['in', ['get', 'kind'], ['literal', [...kinds]]],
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
  const lay = () => {
    for (const [flat, name, , kinds] of laid) over(flat, ...fills(name, kinds))
    // The grass lies under everything else on campus, so its shape is all of the ground.
    over('campus-crossings', ...fills('patches', ['grass']))
  }
  const line = (kind: 'joint' | 'crack', opacity: number, widths: [number, number]): LayerSpecification => ({
    id: PREFIX + kind,
    type: 'line',
    source: LINES,
    minzoom: 17.8,
    filter: ['==', ['get', 'kind'], kind],
    layout: { 'line-join': 'round', 'line-cap': 'butt' },
    paint: {
      'line-color': '#1d1c1a',
      'line-opacity': grow(17.8, 18.8, opacity),
      'line-width': ['interpolate', ['exponential', 2], ['zoom'], 18, widths[0], 21, widths[1]],
    },
  })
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
  const drawLines = (shapes: GroundShapes) => {
    map.addSource(LINES, { type: 'geojson', data: groundLines(shapes), tolerance: 0 })
    over('campus-roads-fill', line('crack', theme === 'dark' ? 0.5 : 0.32, [0.5, 1.6]))
    over('campus-walks-fill', line('joint', theme === 'dark' ? 0.5 : 0.34, [0.5, 1.2]))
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
  const drawn = map.getSource<GeoJSONSource>(source)?.getData() as Promise<GroundShapes> | undefined
  void drawn?.then(
    (shapes) => {
      if (stopped || !map.getSource(source)) return
      work([
        () => drawEdge(shapes),
        ...[...pictures.keys()]
          .filter((name) => !map.hasImage(`${name}-${GROUND_LEVELS[0]}`))
          .map((name) => () => draw(name)),
        lay,
        () => drawLines(shapes),
      ])
    },
    () => undefined,
  )
  return () => {
    stopped = true
    clearTimeout(timer)
    map.off('styleimagemissing', missing)
    for (const id of map.getLayersOrder()) if (id.startsWith(PREFIX)) map.removeLayer(id)
    for (const id of [LINES, EDGE]) if (map.getSource(id)) map.removeSource(id)
  }
}
