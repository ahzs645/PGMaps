import { useEffect, useMemo } from 'react'
import type { FilterSpecification, GeoJSONSource } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { registerMapLayerOrder } from '@/components/ui/map-layer-order'
import { MapLineLayer } from '@/components/ui/map-layers'
import { mapPopupHtml, mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { addSymbolImage } from '@/lib/mapSheet/mapSymbols'
import { snowColours, snowCovers, snowPriorities, type SnowLines as Lines } from './snow'
import type { SnowPriority } from './pathEditsFile'
import { useDark } from './useDark'

type Filter = readonly unknown[] | null
const colour = ['match', ['get', 'priority'], ...snowPriorities.flatMap((p) => [p, snowColours[p].line]), '#64748b']
const widths = (extra: number) => ['interpolate', ['linear'], ['zoom'], 14, 2.5 + extra, 17, 5 + extra, 20, 9 + extra]
const about = (properties: Record<string, unknown>) => {
  const priority = Number(properties.priority) as SnowPriority
  return {
    title: 'Snow clearing: Priority ' + priority,
    subtitle: String(properties.name),
    lines: [snowCovers[priority]],
  }
}

/** The snow clearing priorities along the paths, each with its colour and its number. */
export function SnowLayers({
  data,
  only,
  order = 23,
  quiet = false,
}: {
  data: Lines
  /** One of the four, or all of them. */
  only?: SnowPriority
  order?: number
  /** Only to look at: a tap goes to what is under it. */
  quiet?: boolean
}) {
  const dark = useDark()
  const filter = useMemo<Filter>(() => (only ? ['==', ['get', 'priority'], only] : null), [only])
  // Not kept on the ground as the parking stalls are: the paths are not either, and would cover them.
  const shared = { data, sourceKey: 'snow-clearing', sourceTolerance: 0, filter, opacity: 1 } as const
  return (
    <>
      <MapLineLayer
        {...shared}
        layerOrder={order}
        color={dark ? '#0b1f22' : '#ffffff'}
        width={widths(3)}
        interactive={false}
      />
      <MapLineLayer
        {...shared}
        layerOrder={order + 1}
        color={colour}
        width={widths(0)}
        interactive={!quiet}
        hoverHtml={quiet ? undefined : (properties) => mapTooltipHtml(about(properties))}
        clickHtml={quiet ? undefined : (properties) => mapPopupHtml(about(properties))}
      />
      <SnowNumbers data={data} filter={filter} order={order + 13} />
    </>
  )
}

/** A small P1 to P4 sign. The colours alone are not enough to tell four lines apart. */
function sign(priority: SnowPriority) {
  const [width, height, scale] = [24, 16, 3]
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const context = canvas.getContext('2d')!
  context.scale(scale, scale)
  const { line, text } = snowColours[priority]
  context.beginPath()
  context.roundRect(1, 1, width - 2, height - 2, 5)
  context.fillStyle = line
  context.fill()
  context.lineWidth = 1.5
  context.strokeStyle = '#ffffff'
  context.stroke()
  context.fillStyle = text
  context.font = '700 10.5px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText('P' + priority, width / 2, height / 2 + 0.5)
  return { image: context.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: scale }
}
function SnowNumbers({ data, filter, order }: { data: Lines; filter: Filter; order: number }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded) return
    const id = 'snow-numbers'
    const signs = new Map(snowPriorities.map((p) => [id + '-' + p, { id: id + '-' + p, ...sign(p) }]))
    const add = ({ id: name }: { id: string }) => {
      const image = signs.get(name)
      if (image && !map.hasImage(name)) addSymbolImage(map, image)
    }
    for (const image of signs.values()) add(image)
    // Another basemap drops them, and asks for them again.
    map.on('styleimagemissing', add)
    map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0 })
    map.addLayer({
      id,
      type: 'symbol',
      source: id,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 15, 110, 19, 260],
        'icon-image': ['concat', id + '-', ['to-string', ['get', 'priority']]],
        'icon-size': ['interpolate', ['linear'], ['zoom'], 14, 0.75, 17, 1],
        'icon-rotation-alignment': 'viewport',
        'icon-pitch-alignment': 'viewport',
        'icon-padding': 6,
        // The more urgent one keeps its sign where two are close.
        'symbol-sort-key': ['get', 'priority'],
      },
    })
    const unregister = registerMapLayerOrder(map, [id], order)
    return () => {
      unregister()
      map.off('styleimagemissing', add)
      if (!map.getStyle()) return
      if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(id)) map.removeSource(id)
      for (const name of signs.keys()) if (map.hasImage(name)) map.removeImage(name)
    }
  }, [map, isLoaded, order])
  useEffect(() => {
    if (!map || !isLoaded) return
    const source = map.getSource<GeoJSONSource>('snow-numbers')
    source?.setData(data)
    if (map.getLayer('snow-numbers')) map.setFilter('snow-numbers', filter as FilterSpecification | null)
  }, [map, isLoaded, order, data, filter])
  return null
}
