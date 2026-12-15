import { sceneKey, type Chapter, type SceneLayer } from '@/lib/mapApps/projectScene'
import type { LegendSymbol } from '@/lib/mapApps/legend'
import type { Frame, PaintedLayer, StoryKeyEntry } from './sources'

export function layerSymbol(style: SceneLayer): LegendSymbol {
  if (style.layer.geometry === 'line') return 'line'
  if (style.layer.geometry === 'point') return 'point'
  return style.fillOpacity === 0 && style.lineOpacity > 0 ? 'outline' : 'area'
}

export function layerKey(style: SceneLayer): StoryKeyEntry {
  const symbol = layerSymbol(style)
  const edge = symbol === 'line' || symbol === 'outline'
  return { symbol, label: style.label, color: edge ? style.layer.lineColor : style.layer.fillColor }
}

// Resolve once at the same time as the rendered frame. A retained map keeps its own key while data loads.
export function withStoryKey(scene: Chapter, accent: string | undefined, layers: PaintedLayer[]) {
  const sceneLegend = scene.legend?.filter((entry) => !entry.layerId)
  const keyed = layers.map((layer) => {
    const { style } = layer
    const base = layerKey(style)
    // Ask the same resolver as the browser about this one layer. Labelled highlights
    // have no layerId in its output, so keep them with their source before archiving.
    const entries = sceneKey(scene, [style], accent)
    const own = entries.filter((entry) => entry.layerId === style.layer.id)
    const items = layer.legend ?? own
    const legend: StoryKeyEntry[] = items.length
      ? items.map(({ label, color }) => ({
          label,
          color: !scene.legend && base.symbol === 'outline' && label === base.label ? base.color : color,
          symbol: base.symbol,
        }))
      : layer.raster || layer.legend?.length === 0
        ? []
        : [base]
    if (!scene.legend)
      for (const { layerId, color, label } of entries) {
        if (!layerId) legend.push({ label, color, symbol: 'outline' })
      }
    return { ...layer, legend }
  })
  return { layers: keyed, sceneLegend }
}

export function storyKey(frame: Frame) {
  if (!frame.layers.length) return []
  return [
    ...frame.layers.flatMap(({ style, legend, raster }) => legend ?? (raster ? [] : [layerKey(style)])),
    ...(frame.sceneLegend ?? []),
  ]
}
