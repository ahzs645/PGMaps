import type { ProjectSceneDef } from '@/lib/projectPackages'
import { attributeCategory, inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle, type LayerStyle } from '@/lib/layerStyle'
import { MAX_PRINT_FEATURES, MAX_PRINT_VERTICES, type PublicationSource } from '@/features/publication/model'
import type { ResolvedLayer } from './storyScene'
import { storySourceKey, type StorySourceState } from './storySources'

// A single collection often has several story styles. Postpone scanning its
// columns until a dialog or tool asks for them, and release them with the data.
const schemas = new WeakMap<GeoJSON.Feature[], PublicationSource['attributes']>()
function columns(features: GeoJSON.Feature[]) {
  const known = schemas.get(features)
  if (known) return known
  const attributes = inferAttributes(features)
  schemas.set(features, attributes)
  return attributes
}

/** Count positions from part lengths. The publication worker checks each coordinate on export. */
function checkSize(features: GeoJSON.Feature[], geometry: PublicationSource['geometry']) {
  if (!features.length) throw Error('No features match the current scene.')
  if (features.length > MAX_PRINT_FEATURES) throw Error('Too many features for print. Choose a smaller selection.')
  let count = 0
  for (const feature of features) {
    const g = feature?.geometry
    if (geometry === 'point' && g?.type === 'Point') count++
    else if (geometry === 'point' && g?.type === 'MultiPoint') count += g.coordinates.length
    else if (geometry === 'line' && g?.type === 'LineString') count += g.coordinates.length
    else if (geometry === 'line' && g?.type === 'MultiLineString') {
      for (const part of g.coordinates) count += part.length
    } else if (geometry === 'fill' && (g?.type === 'Polygon' || g?.type === 'MultiPolygon')) {
      for (const polygon of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
        for (const ring of polygon) count += ring.length
      }
    } else throw Error('Check the layer geometry before printing.')
    if (count > MAX_PRINT_VERTICES) throw Error('Too many vertices for print. Choose a simpler boundary layer.')
  }
}

function color(value: string) {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw Error('Print styles require six-digit hex colours.')
  return value
}

function printStyle({ category, layer }: ResolvedLayer, features: GeoJSON.Feature[]): LayerStyle {
  if (!category) return simpleStyle(color(layer.geometry === 'line' ? layer.lineColor : layer.fillColor))
  const { property, colors, fallback } = category
  const categories = Object.entries(colors).map(([value, hex]) => ({ value, color: color(hex) }))
  let otherColor = null
  for (const feature of features) {
    const value = feature.properties?.[property]
    const key = attributeCategory(value)
    if (
      key !== value &&
      ((key !== null && Object.prototype.hasOwnProperty.call(colors, key)) ||
        (typeof value === 'string' && Object.prototype.hasOwnProperty.call(colors, value)))
    )
      throw Error('Use exact text values for categorical print colours.')
    if (key !== null && Object.prototype.hasOwnProperty.call(colors, key)) continue
    otherColor = color(fallback)
  }
  if (categories.length + Number(Boolean(otherColor)) > 12) throw Error('Choose a layer with up to 12 print classes.')
  return { type: 'categories', column: property, categories, otherColor }
}

/** Use the scene's live source snapshot, including joins and manual visibility changes. */
export function storyPublicationSources(
  layers: ResolvedLayer[],
  visible: ReadonlySet<string>,
  scene: ProjectSceneDef | undefined,
  data: ReadonlyMap<string, StorySourceState>,
  projectTitle: string,
) {
  const sources: PublicationSource[] = []
  const issues: string[] = []
  const split = scene?.comparison
  for (const resolved of layers) {
    const { layer, label } = resolved
    if (!visible.has(layer.id) || (layer.format && layer.format !== 'geojson')) continue
    if (split && !split.leftLayerIds.includes(layer.id) && !split.rightLayerIds.includes(layer.id)) continue
    const state = data.get(storySourceKey(layer))
    // The observation archive can replace a GeoJSON URL with a sampled tile layer.
    if (state?.status === 'tiles') continue
    if (state?.status !== 'ready') {
      issues.push(`${label} is ${state?.status === 'error' ? 'unavailable' : 'loading'}.`)
      continue
    }
    try {
      let features = state.data.features
      const highlight = scene?.highlights?.find((h) => h.layerId === layer.id)
      // resolveLayer sets a filter only when the remainder is fully hidden.
      // The map's 'in' expression compares typed values without coercion.
      if (resolved.filter) {
        if (!highlight) throw Error('Unsupported story filter.')
        const values = new Set(highlight.values)
        features = features.filter((f) => values.has(f?.properties?.[highlight.property]))
      }
      const geometry = layer.geometry === 'point' || layer.geometry === 'line' ? layer.geometry : 'fill'
      checkSize(features, geometry)
      const style = printStyle(resolved, features)
      const override = scene?.layerOverrides?.[layer.id]
      const opacity = override?.fillOpacity ?? layer.fillOpacity
      const width = override?.lineWidth ?? layer.lineWidth
      // Highlight strokes are temporary. Follow the authored scene boundary,
      // keeping a clear outline when the story itself displays only borders.
      let polygonOutline: PublicationSource['polygonOutline']
      if (geometry === 'fill' && opacity > 0) {
        if (!resolved.lineOpacity || width === 0) polygonOutline = 'none'
        else if (width < 0.4) polygonOutline = 'fine'
      }
      const styleNote = [
        'Print uses story colours with opaque symbols.',
        polygonOutline === 'none' ? 'Polygon outlines are off by default.' : '',
        polygonOutline === 'fine' ? 'Print defaults to fine polygon outlines.' : '',
        geometry === 'fill' && !opacity ? 'This boundary layer prints with filled polygons.' : '',
        highlight && !resolved.filter ? 'Dimmed features are included at full opacity.' : '',
        resolved.filter ? 'Only features matching the scene filter are included.' : '',
      ]
        .filter(Boolean)
        .join(' ')
      sources.push({
        id: layer.id,
        name: label,
        credit: typeof layer.attribution === 'string' && layer.attribution.trim() ? layer.attribution : projectTitle,
        features,
        geometry,
        polygonOutline,
        style,
        styleNote,
        get attributes() {
          return columns(features)
        },
      })
    } catch (error) {
      issues.push(
        `${label} — ${error instanceof Error && !(error instanceof TypeError) ? error.message : 'Check the source data.'}`,
      )
    }
  }
  return { sources, issues }
}
