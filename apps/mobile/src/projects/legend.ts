import { sceneKey, type Chapter } from '@/lib/mapApps/projectScene'
import { layerKey, projectLayerSection } from '@/lib/mapApps/projectLegend'
import type { LegendSection } from '@/lib/mapApps/legend'
import type { Frame, PaintedLayer, StoryKeyEntry } from './sources'
export { layerKey, layerSymbol } from '@/lib/mapApps/projectLegend'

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
    const items: StoryKeyEntry[] = layer.legend ?? own
    const legend: StoryKeyEntry[] = items.length
      ? items.map(({ label, color, detail, symbol }) => ({
          detail,
          label,
          color: !scene.legend && base.symbol === 'outline' && label === base.label ? base.color : color,
          symbol: symbol ?? base.symbol,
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

export function storySections(frame: Frame): LegendSection[] {
  if (!frame.layers.length) return []
  if (frame.areaFocus?.sections.length) return frame.areaFocus.sections
  const sections: LegendSection[] = []
  for (const { style, legend, raster, legendColumns } of frame.layers) {
    if (legend ? !legend.length : raster) continue
    const group = projectLayerSection(style, legend ?? [])
    if (legendColumns) group.columns = legendColumns
    const last = sections.at(-1)
    if (last && !last.title && !group.title) last.entries = [...last.entries, ...group.entries]
    else sections.push(group)
  }
  if (frame.sceneLegend?.length) sections.push({ title: 'Chapter key', entries: frame.sceneLegend })
  return sections
}

export function storyKey(frame: Frame) {
  return storySections(frame).flatMap((group) => group.entries)
}
