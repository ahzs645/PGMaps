import { inferAttributes } from '@/lib/featureAttributes'
import { workspaceGeometryFamilies } from '@/lib/geoFileImport'
import { buildRangeStyle, simpleStyle, type LayerGeometry, type LayerStyle } from '@/lib/layerStyle'
import type { PublicationSource } from '@/features/publication/model'
import { classIndex, makeKey } from '@/features/publication/style'
import {
  interpolateStyleColor,
  matchesStyleComparison,
  vectorStyleFor,
  type StyleSymbol,
  type VectorStyle,
} from './vectorRules'
import type { VectorData } from './workspace'

/** Split mixed collections by geometry, retaining feature IDs and the original typed values. */
function families(data: GeoJSON.FeatureCollection, visible: VectorStyle['geometry']) {
  const result = new Map<LayerGeometry, GeoJSON.Feature[]>()
  let skipped = 0
  let geometryError: string | undefined
  function add(feature: GeoJSON.Feature) {
    const geometry = feature.geometry
    if (geometry?.type === 'GeometryCollection') {
      // Keep one observation per family even when a collection has several sites.
      const parts = workspaceGeometryFamilies(feature)
      geometryError ??= parts.error
      if (!parts.geometries.length && !parts.error) skipped++
      for (const geometry of parts.geometries) add({ ...feature, geometry })
      return
    }
    if (typeof geometry?.type !== 'string' || !geometry.coordinates?.length) {
      skipped++
      return
    }
    const type = geometry.type.endsWith('Point') ? 'point' : geometry.type.endsWith('LineString') ? 'line' : 'fill'
    // Match the geometry visibility check in PortalVectors for mixed sources.
    if (visible !== 'any' && visible !== (type === 'fill' ? 'polygon' : type)) return
    const group = result.get(type) ?? []
    group.push({
      type: 'Feature',
      geometry,
      properties: feature.properties,
      ...(feature.id === undefined ? {} : { id: feature.id }),
    })
    result.set(type, group)
  }
  data.features.forEach(add)
  // Keep even a wholly malformed layer selectable so the preview can explain the error.
  if (geometryError && !result.size)
    result.set(visible === 'polygon' ? 'fill' : visible === 'line' ? 'line' : 'point', [])
  return { result, skipped, geometryError }
}

/** Preserve the portal's typed comparisons even when QGIS infers one field type for a mixed column. */
function snapshot(
  features: GeoJSON.Feature[],
  categories: { value: string; color: string }[],
  otherColor: string,
  indexOf: (feature: GeoJSON.Feature) => number,
  note: string,
) {
  let column = 'map_class'
  const keys = new Set<string>()
  for (const feature of features) for (const key of Object.keys(feature.properties ?? {})) keys.add(key.toLowerCase())
  while (keys.has(column)) column += '_'
  const style: LayerStyle = { type: 'categories', column, categories, otherColor }
  return {
    features: features.map((f) => ({
      ...f,
      properties: { ...f.properties, [column]: categories[indexOf(f)]?.value ?? 'Other' },
    })),
    style,
    styleNote: `${note} Class labels are stored in ${column}.`,
  }
}

function printStyle(style: VectorStyle, geometry: LayerGeometry, features: GeoJSON.Feature[]) {
  const colour = (symbol: StyleSymbol) => (geometry === 'line' ? symbol.strokeColor : symbol.fillColor)
  const base = simpleStyle(colour(style.base))
  if (style.mode === 'single') return { features, style: base }
  if (style.mode === 'gradient') {
    const { stops, property, channel } = style
    const primary = geometry === 'line' ? 'stroke' : 'fill'
    if (channel !== 'both' && channel !== primary)
      return {
        features,
        style: base,
        styleNote: `The gradient only changes the ${channel}. Print uses the base ${primary} colour.`,
      }
    const numeric = (f: GeoJSON.Feature) => Number.isFinite(f.properties?.[property])
    if (!features.some(numeric))
      return {
        features,
        style: base,
        styleNote: 'This geometry has no numeric gradient values. Using the base colour.',
      }
    const range = buildRangeStyle(
      property,
      stops.map((stop) => stop.value),
      { classes: 5, classification: 'equal-interval' },
    )
    if (
      range?.type !== 'range' ||
      range.breaks.length !== 4 ||
      range.breaks.some((v, i) => !Number.isFinite(v) || v <= (range.breaks[i - 1] ?? range.min) || v >= range.max)
    )
      return {
        features,
        style: base,
        styleNote: 'The gradient cannot form five distinct intervals. Using the base colour.',
      }
    range.colors = range.colors.map((_, i) =>
      interpolateStyleColor(stops, range.min + (range.max - range.min) * ((i + 0.5) / range.colors.length)),
    )
    const styleNote = 'The continuous workspace gradient is sampled into five print classes.'
    if (features.every(numeric)) return { features, style: range, styleNote }
    return snapshot(
      features,
      makeKey(range, property, []).map(({ label, color }) => ({ value: label, color })),
      colour(style.base),
      (f) => classIndex(range, f),
      `${styleNote} Missing and nonnumeric values use the base colour.`,
    )
  }
  const rules = style.rules.filter((rule) => rule.enabled)
  if (!rules.length) return { features, style: base }
  if (rules.length > 9)
    return {
      features,
      style: base,
      styleNote: 'More than nine active style rules. Using the base colour for this print layout.',
    }
  return snapshot(
    features,
    rules.map((r, i) => ({ value: `${i + 1}. ${r.name}`, color: colour(r.symbol) })),
    colour(style.base),
    (f) => rules.findIndex((rule) => matchesStyleComparison(rule.condition, f.properties)),
    'Workspace rules are exported as a snapshot.',
  )
}

/** WMS images, tiles, hidden vectors and original service documents are not analytical sources. */
export function portalPublicationSources(vectors: VectorData[]): PublicationSource[] {
  return vectors
    .filter((v) => v.visible)
    .flatMap((vector) => {
      const style = vectorStyleFor(vector)
      const { result, skipped, geometryError } = families(vector.data, style.geometry)
      return Array.from(result, ([geometry, features]) => {
        const prepared = printStyle(style, geometry, features)
        const suffix = result.size > 1 ? ' · ' + { point: 'points', line: 'lines', fill: 'polygons' }[geometry] : ''
        return {
          ...prepared,
          id: geometry + '-' + vector.id,
          name: vector.name + suffix,
          credit: vector.name,
          geometry,
          skipped,
          geometryError,
          attributes: inferAttributes(prepared.features),
        }
      })
    })
}
