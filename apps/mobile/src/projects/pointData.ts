import type { Book } from './book'
import { yieldToNavigation } from '../maps/source'

// MapLibre serializes the entire collection on every render. Large observation
// layers only need styling fields and a pointer back to the full tap record.
// Keep the original collection for offline saves and discard both together.
const encoded = new WeakMap<GeoJSON.FeatureCollection, string>()
const row = '__pgmapsRow'

export async function preparePoints(book: Book, source: GeoJSON.FeatureCollection, url: string, signal: AbortSignal) {
  if (source.features.length < 10000 || encoded.has(source) || book.explorer || book.model) return
  const layers = book.workspace.layers.filter((l) => l.data === url)
  if (!layers.length || layers.some((l) => l.geometry !== 'point' || l.measure || l.webMap)) return
  const fields = new Set<string>()
  for (const layer of layers) {
    if (layer.category) fields.add(layer.category.property)
    for (const scene of book.scenes) {
      const category = scene.layerOverrides?.[layer.id]?.category
      if (category) fields.add(category.property)
      for (const match of scene.highlights ?? []) if (match.layerId === layer.id) fields.add(match.property)
    }
  }
  if (fields.has(row)) return
  const parts: string[] = []
  let since = performance.now()
  for (let start = 0; start < source.features.length; start += 1024) {
    if (signal.aborted) throw Error('Cancelled')
    const chunk = source.features.slice(start, start + 1024).map(({ geometry }, i) => {
      const index = start + i
      const p = source.features[index].properties
      const properties: Record<string, unknown> = { [row]: index }
      for (const key of fields) properties[key] = p?.[key]
      return { type: 'Feature', geometry, properties }
    })
    parts.push(JSON.stringify(chunk).slice(1, -1))
    if (performance.now() - since > 14) {
      await yieldToNavigation(signal)
      since = performance.now()
    }
  }
  encoded.set(source, '{"type":"FeatureCollection","features":[' + parts.join(',') + ']}')
}

export function mapData(source: GeoJSON.FeatureCollection) {
  return encoded.get(source) ?? source
}

export function selectedProperties(source: GeoJSON.FeatureCollection | undefined, props: GeoJSON.GeoJsonProperties) {
  const index = props?.[row]
  if (!source || !encoded.has(source)) return props
  return Number.isInteger(index) ? source.features[index]?.properties : undefined
}
