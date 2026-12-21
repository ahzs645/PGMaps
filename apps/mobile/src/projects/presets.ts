import { bcDaManifest } from '@/lib/studyArea/bcDa'
import type { LayerDefinition, Measure, ViewChoice } from '@/lib/mapApps/projectScene'
import { cityView } from '@/lib/mapApps/controls'
import { indexMeasure } from '@/lib/mapApps/projectScene'
import { modelFor, type Model } from './model'
import { indexPointLayers } from './indexPoints'
import { hasMobilityGrid, mobilityLayer } from './walkability'
import type { Book, Package } from './book'

import { regions, type AreaLevel } from '@/lib/mapApps/boundaries'
const dimensions: Record<string, string> = {
  composite: 'Composite',
  residentialInstability: 'Residential instability',
  economicDependency: 'Economic dependency',
  situationalVulnerability: 'Situational vulnerability',
}

function addFactor(layers: LayerDefinition[], views: ViewChoice[], { key, label }: Model['factors'][number]) {
  const id = 'factor-' + key
  layers.push({ ...layers[0], id, measure: undefined, selectionDetailProperty: 'factorValue' })
  views.push({ label: 'Factor · ' + label, ids: [id] })
}

/** Append draft-only factor views without changing published IDs or chapter visibility. */
export function withStudyFactors(book: Book, model: Model | undefined): Book {
  if (!book.model || !model || model === book.model || !book.views || !book.workspace.layers.length) return book
  const layers = book.workspace.layers.slice()
  const views = book.views.slice()
  const choices = book.layers.slice()
  for (const factor of model.factors.slice(book.model.factors.length)) {
    addFactor(layers, views, factor)
    const view = views[views.length - 1]
    choices.push({ id: view.ids[0], label: view.label })
  }
  return { ...book, model, views, layers: choices, workspace: { ...book.workspace, layers } }
}

export function presetBook(
  lab: NonNullable<Package['lab']>,
  scenes: Book['scenes'],
  slug: string,
  published?: Package['layers'],
  model = modelFor(slug, lab),
): Book | undefined {
  const level = lab.boundaryLevel
  const regional = level === 'bcDaSimplified'
  if (!level || (!regional && !Object.hasOwn(regions, level))) return
  const region = regional
    ? {
        file: bcDaManifest,
        id: 'boundaryCode',
        name: 'boundaryName',
        label: 'B.C. dissemination areas',
        credit: 'Statistics Canada · Census',
        province: true,
      }
    : regions[level as AreaLevel]
  const layers: LayerDefinition[] = [],
    views: ViewChoice[] = []
  const cimd = level === 'da' && Object.keys(lab.weights ?? {}).some((k) => k.startsWith('cimd'))
  function add(label: string, measure?: Measure) {
    const id = measure?.property ?? 'study-area'
    layers.push({
      id,
      data: region.file,
      idProperty: region.id,
      labelProperty: region.name,
      fillColor: '#0369a1',
      fillOpacity: measure ? 0.77 : 0.26,
      lineColor: '#334155',
      lineOpacity: 0.8,
      lineWidth: 0.8,
      measure,
      cimd,
      attribution:
        region.credit + (measure?.property.startsWith('cimd_') ? ' · Canadian Index of Multiple Deprivation 2021' : ''),
    })
    views.push({ label, ids: [id] })
  }
  if (model) {
    add('Index score', indexMeasure)
    layers[0].selectionDetailProperty = 'indexDetail'
  }
  if (level === 'da' || level === 'ct') {
    add('Population density', { property: 'populationDensity', units: 'people/km²', breaks: [100, 500, 1500, 3000] })
    add('Population', {
      property: 'population',
      units: 'people',
      breaks: level === 'da' ? [300, 500, 750, 1000] : [1000, 3000, 5000, 7000],
    })
    add('Households', {
      property: 'households',
      units: 'households',
      breaks: level === 'da' ? [100, 200, 300, 400] : [500, 1000, 2000, 3000],
    })
    if (cimd)
      for (const [property, label] of Object.entries(dimensions)) {
        if (lab.weights?.['cimd' + property[0].toUpperCase() + property.slice(1)])
          add('CIMD · ' + label, { property: 'cimd_' + property, units: '', breaks: [0.2, 0.4, 0.6, 0.8] })
      }
  } else if (level === 'communityPolygon') {
    add('Park amenities', { property: 'parkAmenityCount', units: 'amenities', breaks: [1, 2, 5, 10] })
    add('Transit stops', { property: 'transitStopCount', units: 'stops', breaks: [1, 5, 10, 20] })
  }
  for (const { key, label } of model?.factors ?? []) {
    if (layers.some((l) => l.measure?.property.replace(/_/g, '').toLowerCase() === key.toLowerCase())) continue
    addFactor(layers, views, { key, label })
  }
  add(region.label)
  const points = published?.find((l) => l.role === 'points')
  const overlays = model && (!published || points) ? indexPointLayers(model) : []
  const pointIds = overlays.map(({ layer }) => layer.id)
  if (model && lab.mapSurface === 'source' && hasMobilityGrid(slug)) {
    overlays.unshift({ label: 'Mobility Index grid', layer: mobilityLayer })
  }
  if (overlays.length) {
    layers.push(...overlays.map(({ layer }) => layer))
    views[0].ids = [...views[0].ids, ...overlays.map(({ layer }) => layer.id)]
  }
  return {
    scenes,
    model,
    views,
    // The published "points" switch can represent multiple native overlays.
    // Keep them available in the layer menu even on a surface-only chapter.
    hiddenByChapter:
      points && pointIds.length
        ? scenes.map((scene, i) =>
            (i === 0 ? points.checked : scene.visibleLayerIds.includes(points.id)) ? [] : pointIds,
          )
        : undefined,
    layers: [
      ...views.map((v) => ({ id: v.ids[0], label: v.label })),
      ...overlays.map(({ label, layer }) => ({ id: layer.id, label })),
    ],
    workspace: {
      layers,
      // City previews open at the shared street scale. Only the wider
      // study areas need to fit the available map pane.
      options: region.province ? undefined : { cameraFit: 'off' },
      map:
        regional && lab.climateHealth?.region === 'vchFh'
          ? { center: [-124.68, 51.2], zoom: 6.2 }
          : region.province
            ? { center: [-125, 54.5], zoom: 4.4 }
            : { center: [cityView.lng, cityView.lat], zoom: cityView.z },
    },
    notice: model
      ? region.label + ' · PGMaps index and source measures.'
      : region.label + ' · Study area only. Open Index Lab on the web for the calculated score and editable weights.',
  }
}

export function joinCimd(fc: GeoJSON.FeatureCollection, rows: Record<string, unknown>[]) {
  const table = new Map(rows.map((row) => [String(row.daCode), row]))
  for (const f of fc.features) {
    const props = f.properties
    if (!props) continue
    const row = table.get(String(props.id))
    for (const key of Object.keys(dimensions)) {
      const value = row?.[key]
      if (typeof value === 'number' && Number.isFinite(value)) props['cimd_' + key] = value
    }
  }
}
