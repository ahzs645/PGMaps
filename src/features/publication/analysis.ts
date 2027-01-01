import { bisectRight } from 'd3'
import area from '@turf/area'
import IndexedPointInAreaLocator from 'jsts/org/locationtech/jts/algorithm/locate/IndexedPointInAreaLocator.js'
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js'
import Location from 'jsts/org/locationtech/jts/geom/Location.js'
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js'
import { simpleStyle, type LayerGeometry, type LayerStyle } from '@/lib/layerStyle'
import { GAUSSIAN_CUTOFF, gaussianSurface } from './gaussian'
import { readOptions, type FigureOptions, type PublicationSource } from './model'
import { metres, projectedBounds, suggestedDistance, type Bounds, type XY } from './projection'
import { giStar, hexagons, surface, type Sample, type Surface } from './spatial'
import { classIndex, graduated, hotspotStyle, makeKey, type ClassStyle, type KeyEntry, type KeyFormat } from './style'

export interface Vector {
  kind: 'vector'
  geometry: LayerGeometry
  features: GeoJSON.Feature[]
  style: LayerStyle
  polygonOutline?: FigureOptions['polygonOutline']
  labelField: string
}
export interface Raster {
  kind: 'raster'
  grid: Surface
  style: ClassStyle
}
export type MapLayer = (Vector | Raster) & { name: string; key: KeyEntry[]; indices: number[] }
export interface Analysis {
  options: FigureOptions
  fieldLabels: Map<string, string>
  epsg: number
  bounds: Bounds
  geo: Bounds
  result: MapLayer
  observations?: MapLayer & Vector
  context?: MapLayer & Vector
  distance?: number
  count: number
  used: number
  provenance: {
    source: string
    skipped: number
    context?: { name: string; credit: string; count: number; skipped: number }
  }
  caption: string
  warnings: string[]
}

function vector(
  name: string,
  geometry: LayerGeometry,
  features: GeoJSON.Feature[],
  style: LayerStyle,
  labelField = '',
  format: KeyFormat = 'automatic',
): MapLayer & Vector {
  const indices = features.map((f) => classIndex(style, f))
  return {
    kind: 'vector',
    geometry,
    features,
    style,
    name,
    labelField,
    indices,
    key: makeKey(style, name, indices, format),
  }
}

function cleanFeatures(source: PublicationSource): GeoJSON.Feature[] {
  return source.features.map(({ geometry, properties, id }) => ({
    type: 'Feature',
    geometry,
    ...(id === undefined ? {} : { id }),
    properties: Object.fromEntries(Object.entries(properties ?? {}).filter(([k]) => !k.startsWith('__'))),
  }))
}

function unusedField(source: PublicationSource, base: string) {
  const names = new Set(source.attributes.map((a) => a.key.toLowerCase()))
  for (const feature of source.features)
    for (const name of Object.keys(feature.properties ?? {})) names.add(name.toLowerCase())
  while (names.has(base)) base += '_'
  return base
}

// Match the classifier, spatial methods and research plots. A value displayed
// as missing must never affect a break, even with a stale numeric schema.
function measurements(features: GeoJSON.Feature[], field: string): number[] {
  return features.map((f) => f.properties?.[field]).filter((v): v is number => Number.isFinite(v))
}

// Turf subtracts every interior ring, even an orphan hole outside the polygon.
// Check components independently so a valid part cannot mask a nonpositive one.
function polygonAreaKm2(geometry: GeoJSON.Geometry, reader: GeoJSONReader) {
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') throw Error('Area shares require polygons.')
  let total = 0
  for (const rings of geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) {
    if (rings.length > 1) {
      const shell = reader.read({ type: 'Polygon', coordinates: [rings[0]] })
      const locator = new IndexedPointInAreaLocator(shell)
      for (const hole of rings.slice(1)) {
        if (
          !area({ type: 'Polygon', coordinates: [hole] }) ||
          hole.some(([x, y]) => locator.locate({ x, y }) === Location.EXTERIOR)
        )
          throw Error('Check for empty holes or holes outside their polygon before calculating area shares.')
      }
    }
    const size = area({ type: 'Polygon', coordinates: rings })
    if (!Number.isFinite(size) || size <= 0)
      throw Error('Area shares require polygons with positive areas. Check the source geometry.')
    total += size
  }
  return total / 1e6
}

export function analyse(source: PublicationSource, input: FigureOptions, background?: PublicationSource): Analysis {
  const options = readOptions(input, source)
  const { method, field, units, labelField } = options
  const format = options.breaks.length ? 'manual' : 'automatic'
  const graph = ['coordinates', 'ranks', 'regression', 'seasonal'].includes(options.design)
  const fallback = graph ? 'graph' : method === 'layer' || method === 'graduated' ? 'regional' : 'local'
  const { epsg, bounds, geo, contextBounds } = projectedBounds(source, undefined, fallback, background)
  const features = cleanFeatures(source)
  const count = features.length
  let used = count
  const provenance: Analysis['provenance'] = { source: source.name, skipped: source.skipped ?? 0 }
  const warnings: string[] = []
  if (epsg === 4326)
    warnings.push('Wide study area. The companion QGIS map uses longitude and latitude without a distance scale.')
  if (source.styleNote && method === 'layer') warnings.push(source.styleNote)
  if (source.skipped)
    warnings.push(`${source.skipped} rows without usable coordinates or geometry were skipped on import.`)
  const attribute = source.attributes.find((a) => a.key === field)
  const measure = (attribute?.label ?? field) + (units.trim() ? ` (${units.trim()})` : '')
  let observations: Analysis['observations']
  let context: Analysis['context']
  if (options.contextLabelField && !background?.attributes.some((a) => a.key === options.contextLabelField))
    throw Error('Choose a context layer with the selected context label column.')
  if (background && contextBounds) {
    if (background.id === source.id) throw Error('Choose a different context layer.')
    provenance.context = {
      name: background.name,
      credit: background.credit,
      count: background.features.length,
      skipped: background.skipped ?? 0,
    }
    if (background.skipped) warnings.push(`${background.skipped} context rows were skipped on import.`)
    if (
      contextBounds[0] > bounds[2] ||
      contextBounds[2] < bounds[0] ||
      contextBounds[1] > bounds[3] ||
      contextBounds[3] < bounds[1]
    )
      warnings.push('The context layer falls outside the observation bounds. Check the map frame.')
    context = vector(
      background.name,
      background.geometry,
      cleanFeatures(background),
      simpleStyle('#68899c'),
      options.contextLabelField,
    )
  }
  let caption: string, result: MapLayer, distance: number | undefined
  let extent = bounds
  if (method === 'layer' || method === 'graduated') {
    const style = method === 'layer' ? source.style : graduated(field, measurements(features, field), options)
    const name =
      method === 'graduated'
        ? measure
        : style.type === 'simple'
          ? source.name
          : (source.attributes.find((a) => a.key === style.column)?.label ?? style.column)
    caption =
      style.type === 'simple'
        ? { point: 'Observation sites', line: 'Line features', fill: 'Mapped areas' }[source.geometry]
        : style.type === 'categories'
          ? `Categories by ${name}`
          : `${name} · ${style.classification === 'quantile' ? 'Quantiles' : 'Equal intervals'}`
    if (options.breaks.length) caption = `${name} · Custom breaks`
    result = vector(name, source.geometry, features, style, labelField, format)
    if (result.kind === 'vector' && result.geometry === 'fill') result.polygonOutline = options.polygonOutline
    if (style.type === 'range' || style.type === 'size') {
      used = count - (result.key.find((entry) => entry.key === 'missing')?.count ?? 0)
    }
    if (options.areaShare) {
      const totals = result.key.map(() => 0)
      const reader = new GeoJSONReader(new GeometryFactory())
      for (const [index, feature] of features.entries()) {
        totals[result.indices[index]] += polygonAreaKm2(feature.geometry, reader)
      }
      result.key.forEach((entry, index) => {
        entry.areaKm2 = totals[index]
      })
      warnings.push('Spherical area estimates exclude holes. Overlapping polygons contribute separately.')
    }
    if (options.page === 'comparison' && style.type === 'simple')
      throw Error('Choose a thematic style or analysis for side-by-side maps.')
  } else {
    const projection = metres(epsg)
    const samples: Sample[] = []
    features.forEach(({ geometry, properties }, index) => {
      if (geometry.type !== 'Point')
        throw Error('This method needs individual points. Split multipoints into one observation per row.')
      const value = field ? properties?.[field] : 1
      if (typeof value !== 'number' || !Number.isFinite(value)) return
      if (method === 'kde' && value < 0)
        throw Error('KDE weights must be non-negative. Use IDW for measurements such as temperature.')
      const [x, y] = projection.forward(geometry.coordinates as XY)
      samples.push({ x, y, value, index })
    })
    used = samples.length
    if (!samples.length) throw Error('There are no numeric observations to analyse.')
    if (samples.length < count)
      warnings.push(`${count - samples.length} missing measurements excluded from the analysis.`)
    const gaussian = method === 'kde' && options.kernel === 'gaussian'
    distance =
      options.distance ??
      suggestedDistance(bounds, { hex: 0.05, kde: gaussian ? 0.04 : 0.14, idw: 0.25, 'gi-star': 0.2 }[method])
    if (method === 'hex') {
      const cells = hexagons(samples, distance, (p) => projection.inverse(p))
      const column = field ? 'mean' : 'count'
      const style = graduated(
        column,
        cells.map((c) => c.properties![column]),
        options,
      )
      result = vector(field ? `Mean ${measure}` : 'Sites per hexagon', 'fill', cells, style, '', format)
      // Missing values may leave outlying sites outside the occupied hexagons.
      const [w, s, e, n] = projectedBounds({ ...source, features: cells, geometry: 'fill' }, epsg).bounds
      extent = [Math.min(w, bounds[0]), Math.min(s, bounds[1]), Math.max(e, bounds[2]), Math.max(n, bounds[3])]
      caption = `${distance} m hexagon sides · ${cells.length} occupied cells`
    } else if (method === 'gi-star') {
      const scores = giStar(samples, distance)
      const valid = scores.filter((s) => s.z !== null)
      if (!valid.length)
        throw Error('No local comparisons. Choose a distance that includes some, but not all, other sites.')
      const column = unusedField(source, 'gi_z'),
        neighbors = unusedField(source, 'gi_neighbors')
      const byIndex = new Map(scores.map((s) => [s.index, s]))
      const scored = features.map((f, i) => ({
        ...f,
        properties: {
          ...f.properties,
          [column]: byIndex.get(i)?.z ?? null,
          [neighbors]: byIndex.get(i)?.neighbors ?? null,
        },
      }))
      result = vector(
        `Gi* · ${measure}`,
        'point',
        scored,
        hotspotStyle(column, options.design === 'clusters'),
        labelField,
        'hotspot',
      )
      caption = `Getis–Ord Gi* · ${distance} m incl. self · two-sided, unadjusted`
      warnings.push(
        'Exploratory z-scores use binary weights and a normal approximation without a multiple-testing correction.',
      )
      if (samples.length < 30) warnings.push('Fewer than 30 measurements. Treat Gi* patterns with caution.')
      if (valid.length < scores.length)
        warnings.push(`${scores.length - valid.length} isolated or all-neighbour sites have no local comparison.`)
    } else {
      if (method === 'kde' && !samples.some((p) => p.value > 0)) throw Error('KDE needs at least one positive weight.')
      const grid = gaussian ? gaussianSurface(samples, bounds, distance) : surface(samples, bounds, distance, method)
      const { originX, originY, cellSize, width, height } = grid
      extent = [originX, originY - height * cellSize, originX + width * cellSize, originY]
      const supported = (v: number | null): v is number => v !== null && (method === 'idw' || v > 0)
      // A smoothed surface can miss both measured extremes, even becoming
      // constant when several different measurements occupy one site.
      const paired = method === 'idw' && options.page === 'comparison'
      const style = graduated('value', paired ? samples.map((p) => p.value) : grid.values.filter(supported), options)
      if (paired)
        warnings.push('Both panels use the measured values to set class breaks. Shares refer to valid surface pixels.')
      const indices = grid.values.map((value) => (supported(value) ? bisectRight(style.breaks, value) : -1))
      const name = method === 'idw' ? measure : `${field ? measure : 'Sites'} / km²`
      result = {
        kind: 'raster',
        name,
        grid,
        style,
        indices,
        key: makeKey(
          style,
          name,
          indices.filter((i) => i >= 0),
          format,
        ),
      }
      const estimator = gaussian
        ? `Gaussian KDE · σ ${distance} m`
        : `${method === 'kde' ? 'Quartic KDE' : 'IDW · power 2'} · ${distance} m radius`
      caption = `${estimator} · ${Number(cellSize.toPrecision(3))} m pixels`
      if (gaussian)
        warnings.push(
          `Bilinear binning. Gaussian support extends up to ${GAUSSIAN_CUTOFF}σ per axis from each bin. No correction for study boundaries.`,
        )
      if (method === 'kde' && field)
        warnings.push('Weighted density adds mass per area. Use IDW to estimate a local measurement instead.')
    }
  }
  if (options.legendTitle.trim()) result.name = options.legendTitle.trim()
  if (options.classField) {
    if (result.kind !== 'vector' || method !== 'graduated')
      throw Error('Use class labels with a graduated polygon map.')
    const labels = new Map<number, string>()
    result.features.forEach((f, i) => {
      const k = result.indices[i]
      if (result.key[k].key === 'missing') return
      const raw = f.properties?.[options.classField]
      const label = typeof raw === 'string' || Number.isFinite(raw) ? String(raw).trim() : ''
      if (!label || label.length > 60 || (labels.has(k) && labels.get(k) !== label))
        throw Error('Supply one consistent label of at most 60 characters for each class.')
      labels.set(k, label)
    })
    labels.forEach((label, i) => {
      result.key[i].label = label
    })
    if (new Set(result.key.map((entry) => entry.label)).size !== result.key.length)
      throw Error('Use distinct labels for each class.')
  }
  if (options.page === 'comparison' || result.kind === 'raster' || method === 'hex' || method === 'gi-star') {
    const measured =
      options.design === 'clusters'
        ? graduated(field, measurements(features, field), options)
        : result.kind === 'raster' && method === 'idw' && options.page === 'comparison'
          ? { ...result.style, column: field }
          : undefined
    observations = vector(
      measured ? 'Measured values' : source.geometry === 'point' ? 'Observation sites' : 'Source features',
      source.geometry,
      features,
      measured ?? simpleStyle('#243b50'),
      labelField,
      format,
    )
  }
  if (
    result.style.type === 'range' &&
    method !== 'gi-star' &&
    method !== 'layer' &&
    !options.breaks.length &&
    result.style.colors.length < options.classes
  ) {
    warnings.push(
      result.style.min === result.style.max
        ? 'The values are constant. One colour represents all measurements.'
        : 'Tied values reduced the number of distinct classes.',
    )
  }
  return {
    options,
    fieldLabels: new Map(source.attributes.map((a) => [a.key, a.label])),
    epsg,
    geo,
    bounds: extent,
    result,
    observations,
    context,
    distance,
    count,
    used,
    provenance,
    caption,
    warnings,
  }
}

/** Layer order is top to bottom in QGIS. The SVG painter reverses it. */
export function panelLayers(a: Analysis, reference = false) {
  const overlay =
    a.observations &&
    a.options.showPoints &&
    a.options.page !== 'comparison' &&
    (a.result.kind === 'raster' || a.options.method === 'hex')
  const layers: MapLayer[] = reference ? [a.observations!] : overlay ? [a.observations!, a.result] : [a.result]
  if (a.context) {
    const surface = layers.findIndex((layer) => layer.kind === 'raster' || layer.geometry === 'fill')
    const index = a.context.geometry === 'fill' || surface === -1 ? layers.length : surface
    layers.splice(index, 0, a.context)
  }
  return layers
}
