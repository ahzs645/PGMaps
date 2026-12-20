import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import type { GeoJSONSource, Map as MapLibreMap, LayerSpecification, FilterSpecification } from 'maplibre-gl'
import { RIPARIAN_KEY as key, type RiparianSymbol } from '../../lib/watershed/riparianPlan'

const source = 'road-riparian'
const styles = ['management', 'reserve', 'S1–S4', 'S5–S6', 'drainage', 'unknown', 'sensitive'] as const
export const RIPARIAN_LAYER_IDS = [
  ...styles.flatMap((s) =>
    s === 'management' || s === 'reserve' ? [source + '-' + s, source + '-' + s + '-edge'] : [source + '-' + s],
  ),
  source + '-end',
  source + '-labels',
  source + '-break',
]

function artwork(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  draw(ctx)
  return ctx.getImageData(0, 0, w, h)
}
const cache = new WeakMap<MapLibreMap, GeoJSON.FeatureCollection>()
/** Use local icons so the road plan can also be read on a style without a glyph server. */
export function drawRiparian(map: MapLibreMap, plan: GeoJSON.FeatureCollection, labels: boolean) {
  const active = map.getSource(source) as GeoJSONSource | undefined
  if (active && cache.get(map) === plan && map.getLayer(source + '-labels')) {
    map.setLayoutProperty(source + '-labels', 'visibility', labels ? 'visible' : 'none')
    return
  }
  const register = (id: string, image: ImageData, options?: { pixelRatio: number }) =>
    addSymbolImage(map, { id, image, pixelRatio: options?.pixelRatio ?? 1 })
  const used = new Set<string>()
  const data = {
    ...plan,
    features: plan.features.map((f) => {
      const props = f.properties
      if (props?.role !== 'reach' || !props.code) return f
      const text =
        String(props.label).length <= 24 ? props.label : props.code + (props.basis === 'provisional' ? '?' : '')
      const icon = source + '-name-' + text
      used.add(icon)
      if (!map.hasImage(icon)) {
        const w = 18 * text.length + 22
        register(
          icon,
          artwork(w, 40, (c) => {
            c.font = 'bold 24px sans-serif'
            c.textAlign = 'center'
            c.lineJoin = 'round'
            c.lineWidth = 7
            c.strokeStyle = 'white'
            c.fillStyle = key[props.symbol as RiparianSymbol].color
            c.strokeText(text, w / 2, 29, w - 8)
            c.fillText(text, w / 2, 29, w - 8)
          }),
          { pixelRatio: 2 },
        )
      }
      return { ...f, properties: { ...props, icon } }
    }),
  }
  if (active) active.setData(data)
  else map.addSource(source, { type: 'geojson', data })
  cache.set(map, plan)
  for (const id of map.listImages()) if (id.startsWith(source + '-name-') && !used.has(id)) map.removeImage(id)
  const add = (layer: LayerSpecification) => {
    if (!map.getLayer(layer.id)) map.addLayer(layer)
  }
  for (const s of styles) {
    const id = source + '-' + s
    const color = key[s].color
    const filter: FilterSpecification = ['==', ['get', 'symbol'], s]
    if (s === 'reserve' || s === 'management') {
      if (!map.hasImage(id))
        register(
          id,
          artwork(8, 8, (c) => {
            c.fillStyle = color + '16'
            c.fillRect(0, 0, 8, 8)
            c.fillStyle = color
            c.fillRect(3, 3, 2, 2)
          }),
        )
      add({ id, type: 'fill', source, filter, paint: { 'fill-pattern': id, 'fill-opacity': 0.86 } })
      add({
        id: id + '-edge',
        source,
        type: 'line',
        filter,
        paint: { 'line-color': color, 'line-width': 0.8, 'line-opacity': 0.7 },
      })
    } else {
      add({
        id,
        type: 'line',
        source,
        filter,
        paint: {
          'line-color': color,
          'line-width': s === 'sensitive' ? 4 : 2.4,
          ...(s === 'drainage' || s === 'unknown' ? { 'line-dasharray': [2, 2] } : {}),
        },
      })
    }
  }
  add({
    id: source + '-end',
    source,
    type: 'circle',
    filter: ['==', ['get', 'role'], 'end'],
    paint: { 'circle-color': key.sensitive.color, 'circle-radius': 4 },
  })
  const tick = source + '-break'
  if (!map.hasImage(tick))
    register(
      tick,
      artwork(36, 54, (c) => {
        c.beginPath()
        c.moveTo(24, 4)
        c.bezierCurveTo(-12, 16, 48, 38, 12, 50)
        c.strokeStyle = 'white'
        c.lineWidth = 10
        c.stroke()
        c.strokeStyle = key.break.color
        c.lineWidth = 5
        c.stroke()
      }),
      { pixelRatio: 2 },
    )
  add({
    id: source + '-labels',
    source,
    type: 'symbol',
    filter: ['has', 'icon'],
    layout: {
      'symbol-placement': 'line-center',
      'icon-image': ['get', 'icon'],
      'icon-offset': [0, -11],
      'icon-rotation-alignment': 'map',
      'icon-keep-upright': true,
    },
  })
  map.setLayoutProperty(source + '-labels', 'visibility', labels ? 'visible' : 'none')
  add({
    id: tick,
    source,
    type: 'symbol',
    filter: ['==', ['get', 'symbol'], 'break'],
    layout: { 'icon-image': tick, 'icon-allow-overlap': true },
  })
}
