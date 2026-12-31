import type { LegendEntry, LegendSection } from './legend'
import type { SceneLayer } from './projectScene'

export function layerSymbol(style: SceneLayer) {
  if (style.layer.geometry === 'line') return 'line'
  if (style.layer.geometry === 'point') return 'point'
  return style.fillOpacity === 0 && style.lineOpacity > 0 ? 'outline' : 'area'
}

export function layerKey(style: SceneLayer): LegendEntry {
  const symbol = layerSymbol(style)
  const edge = symbol === 'line' || symbol === 'outline'
  return { symbol, label: style.label, color: edge ? style.layer.lineColor : style.layer.fillColor }
}

// Preserve authored categories under their layer. A plain layer already names
// itself, so it gets one swatch instead of a duplicate heading and a swatch.
export function projectLayerSection(style: SceneLayer, entries: readonly LegendEntry[]): LegendSection {
  const plain = !entries.length || (entries.length === 1 && entries[0].label === style.label)
  return {
    title: plain ? '' : style.label,
    entries: entries.length ? entries : [layerKey(style)],
  }
}
