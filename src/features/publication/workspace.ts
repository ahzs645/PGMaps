import { rgb } from 'd3'
import { workspaceGeometryFamilies } from '@/lib/geoFileImport'
import { attributeCategory, inferAttributes } from '@/lib/featureAttributes'
import { OTHER_COLOR, type LayerGeometry, type LayerStyle } from '@/lib/layerStyle'
import { effectiveStyle, filteredCollection, type LoadedLayer } from '@/pages/dev-data/layerData'
import type { DataLayer } from '@/pages/dev-data/model'
import type { PublicationSource } from './model'

const labels = { point: 'points', line: 'lines', fill: 'polygons' }

// The table, filters and legend use trimmed keys. MapLibre paints the raw string.
function categoryNote(style: LayerStyle, features: GeoJSON.Feature[]) {
  if (style.type !== 'categories') return
  const colors = new Map(style.categories.map(({ value, color }) => [value, rgb(color).formatHex8()]))
  const other = rgb(style.otherColor ?? OTHER_COLOR).formatHex8()
  const colour = (key: string | null) => (key === null ? other : (colors.get(key) ?? other))
  for (const { properties } of features) {
    const raw = properties?.[style.column]
    if (typeof raw !== 'string') continue
    const key = attributeCategory(raw)
    if (raw !== key && colour(raw) !== colour(key))
      return 'Some colours differ from the interactive map. Print matches the table and ignores leading and trailing spaces in category values.'
  }
}

/** City data and mission workspaces share this adapter after search, time and visibility filters. */
export function workspaceSources(layers: DataLayer[], getLayer: (id: string) => LoadedLayer): PublicationSource[] {
  const ids = new Set(layers.map((l) => l.id))
  return layers.flatMap((layer) => {
    const loaded = getLayer(layer.id)
    if (loaded.status !== 'ready') return []
    const style = effectiveStyle(layer, loaded)
    const { features } = filteredCollection(loaded.collection, layer, style)
    const { source } = layer
    const credit =
      source.kind === 'catalog'
        ? ['City of Prince George', layer.label, source.entry.snapshotDate].filter(Boolean).join(' · ')
        : layer.group === 'Example mission'
          ? `Illustrative example · ${layer.label}`
          : source.fileName
    // An upload can mix survey points, boundaries and routes. Keep the main ID
    // usable by existing sidebars, even when filters leave just one family.
    const groups = new Map<LayerGeometry, GeoJSON.Feature[]>()
    let skipped = source.kind === 'upload' ? source.skipped : 0
    let geometryError: string | undefined
    function add(f: GeoJSON.Feature) {
      const type = f.geometry?.type
      if (type === 'GeometryCollection') {
        const parts = workspaceGeometryFamilies(f)
        geometryError ??= parts.error
        if (!parts.geometries.length && !parts.error) skipped++
        for (const geometry of parts.geometries) add({ ...f, geometry })
        return
      }
      if (typeof type !== 'string') {
        skipped++
        return
      }
      const family = type.endsWith('Point')
        ? 'point'
        : type.endsWith('LineString')
          ? 'line'
          : type.endsWith('Polygon')
            ? 'fill'
            : layer.geometry
      if (!groups.has(family)) groups.set(family, [])
      groups.get(family)!.push(f)
    }
    features.forEach(add)
    if (!groups.size) groups.set(layer.geometry, [])
    const primary = groups.has(layer.geometry) ? layer.geometry : groups.keys().next().value
    return Array.from(groups, ([geometry, subset]) => {
      let id = layer.id
      if (geometry !== primary) {
        id += '-' + geometry
        while (ids.has(id)) id += '-2'
        ids.add(id)
      }
      return {
        id,
        hidden: !layer.visible,
        name: layer.label + (groups.size > 1 ? ' · ' + labels[geometry] : ''),
        geometry,
        features: subset,
        style,
        styleNote: categoryNote(style, subset),
        attributes:
          groups.size > 1 || geometry !== layer.geometry
            ? inferAttributes(subset, layer.attributes)
            : loaded.attributes,
        credit,
        skipped,
        geometryError,
      }
    })
  })
}
