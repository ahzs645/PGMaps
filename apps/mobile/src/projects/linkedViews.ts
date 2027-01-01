import { bucket, comparisonIndices, format, prepareAtlas, selectedIndices, type AtlasData } from '@pgmaps/atlas/model'
import { flightDestinations, type ProjectGlobeMap } from '@/lib/mapApps/projectMaps'
import { greatCircleArc } from '@/lib/geo'
import type { ProjectLinkedMapsWorkspaceDef } from '@/lib/projectTypes'
import type { SceneLayer } from '@/lib/mapApps/projectScene'
import type { PaintedLayer } from './sources'

export type Filters = Record<string, string>
export type Choice = { key: string; title: string; values: string[]; labels: string[]; selected: string }

type Airport = ProjectGlobeMap['airports'][number]
const name = (a: Airport) => a.city + ' (' + a.code + ')'
const coordinate = ({ location: [lat, lon] }: Airport): [number, number] => [lon, lat]

export function flightLayers(config: ProjectGlobeMap, styles: SceneLayer[], filters: Filters): PaintedLayer[] {
  const { airports } = config
  const hub = airports.find((a) => a.code === filters.hub) ?? airports[0]
  const routes = flightDestinations(airports, hub)
  const chosen = routes.find((a) => a.code === filters.destination)
  const targets = chosen ? [chosen] : routes
  const distance = (a: (typeof routes)[number]) => Math.round(a.distance).toLocaleString('en-CA') + ' km'
  const controls: Choice[] = [
    { key: 'hub', title: 'From', values: airports.map((a) => a.code), labels: airports.map(name), selected: hub.code },
    {
      key: 'destination',
      title: 'To',
      values: ['', ...routes.map((a) => a.code)],
      labels: ['All destinations', ...routes.map((a) => name(a) + ' · ' + distance(a))],
      selected: chosen?.code ?? '',
    },
  ]
  return styles.map((style, i) => {
    const features: GeoJSON.Feature[] =
      style.layer.geometry === 'point'
        ? [hub, ...targets].map((a) => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: coordinate(a) },
            properties: {
              id: a.code,
              name: name(a),
              distance: 'distance' in a ? distance(a as (typeof routes)[number]) + ' from ' + hub.code : 'Departure',
            },
          }))
        : targets.map((a) => ({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: greatCircleArc(coordinate(hub), coordinate(a)) },
            properties: { id: a.code, name: hub.city + ' → ' + a.city, distance: distance(a) },
          }))
    return { style, source: { type: 'FeatureCollection', features }, controls: i === 0 ? controls : undefined }
  })
}

// The guide shows two indicators, while the atlas retains the entire ordered selection.
export function atlasIndicators(data: AtlasData, filters: Filters) {
  const order = comparisonIndices(data.metrics, selectedIndices(data.metrics, data.initial), filters.datasets)
  const ids = order.map((i) => data.metrics[i].id)
  const selected = [filters.indicator, filters.compare].filter((id) => data.metrics.some((m) => m.id === id))
  return [...new Set([...selected, ...ids])].slice(0, Math.max(selected.length, ids.length))
}

export function linkedAreas(data: AtlasData, config: ProjectLinkedMapsWorkspaceDef) {
  // The standalone atlas owns validation, order, classification and unit formatting.
  const {
    metrics,
    features,
    projection: [lon, lat, kx, ky],
  } = data
  prepareAtlas({ ...data, initial: config.initial })
  const first = selectedIndices(metrics, config.initial)
  const order = [...first, ...metrics.map((_, i) => i).filter((i) => !first.includes(i))]
  const polygons = features.map(({ rings }) =>
    rings.map((ring) => {
      const coords: GeoJSON.Position[] = []
      for (let i = 0; i < ring.length; i += 2) coords.push([lon + ring[i] / kx, lat - ring[i + 1] / ky])
      if (ring[0] !== ring.at(-2) || ring[1] !== ring.at(-1)) coords.push(coords[0])
      return coords
    }),
  )
  const values = order.map((i) => metrics[i].id)
  const labels = order.map((i) => metrics[i].title)
  return (style: SceneLayer, filters: Filters): PaintedLayer => {
    const [primary, secondary] = atlasIndicators({ ...data, initial: config.initial }, filters)
    const a = order.find((i) => metrics[i].id === primary) ?? first[0]
    const b = order.find((i) => i !== a && metrics[i].id === secondary) ?? order.find((i) => i !== a)
    const metric = metrics[a]
    const comparison = typeof b === 'number' ? metrics[b] : undefined
    const controls: Choice[] = [{ key: 'indicator', title: 'Map colour', values, labels, selected: metric.id }]
    if (comparison)
      controls.push({
        key: 'compare',
        title: 'Compare with',
        values: values.filter((v) => v !== metric.id),
        labels: labels.filter((_, i) => values[i] !== metric.id),
        selected: comparison.id,
      })
    const missing = '#94a3b8'
    const legend = [0, 6, 12, 18, 24].map((n) => ({
      color: metric.ramp[n],
      label: format(metric, metric.lo + ((metric.hi - metric.lo) * n) / 24, true),
    }))
    if (features.some((f) => f.values[a] === null)) legend.push({ color: missing, label: 'No value' })
    return {
      style: { ...style, label: metric.title, fillColor: ['get', 'color'], fillOpacity: 0.82 },
      controls,
      summary: metric.detail,
      credit: data.attribution,
      legend,
      source: {
        type: 'FeatureCollection',
        features: features.map(({ id, name, values }, i) => ({
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: polygons[i] },
          properties: {
            id,
            name: data.areaLabel + ' ' + name,
            color: metric.ramp[bucket(metric, values[a])] ?? missing,
            comparison: [a, b]
              .flatMap((index) =>
                index === undefined ? [] : [metrics[index].title + ' · ' + format(metrics[index], values[index])],
              )
              .join('\n'),
          },
        })),
      },
    }
  }
}
