import type { LayerDefinition, Measure, ViewChoice } from '@/lib/mapApps/projectScene'
import { indexMeasure } from '@/lib/mapApps/projectScene'
import { modelFor } from './model'
import type { Book, Package } from './book'

type Region = { file: string; label: string; id: string; name: string; credit: string; province?: boolean }
const health = (file: string, label: string, key: string): Region => ({
  file: '/data/boundaries/BCMoH/simplified/' + file + '.json',
  label,
  id: key + '_CODE',
  name: key + '_NAME',
  province: true,
  credit: 'B.C. Ministry of Health',
})
const census = (level: string, label: string): Region => ({
  file: '/data/census/prince_george_' + level + '.geo.json',
  label,
  id: 'id',
  name: 'name',
  credit: 'Statistics Canada · Census',
})
const regions: Record<string, Region> = {
  da: census('da', 'Dissemination areas'),
  ct: census('ct', 'Census tracts'),
  chsa: health('community_health_service_areas', 'Community health service areas', 'CMNTY_HLTH_SERV_AREA'),
  lha: health('local_health_areas', 'Local health areas', 'LOCAL_HLTH_AREA'),
  hsda: health('health_service_delivery_areas', 'Health service delivery areas', 'HLTH_SERVICE_DLVR_AREA'),
  healthAuthority: health('health_authorities', 'Health authorities', 'HLTH_AUTHORITY'),
  elementarySchoolCatchment: {
    file: '/data/boundaries/CityPG/elementary_school_catchments.geojson',
    label: 'Elementary catchments',
    id: 'OBJECTID',
    name: 'SchoolName',
    credit: 'City of Prince George',
  },
  communityPolygon: {
    file: '/data/walkability/community_walkability.geojson',
    label: 'Communities',
    id: 'communityId',
    name: 'communityName',
    credit: 'City of Prince George · PGMaps walkability',
  },
}
const dimensions: Record<string, string> = {
  composite: 'Composite',
  residentialInstability: 'Residential instability',
  economicDependency: 'Economic dependency',
  situationalVulnerability: 'Situational vulnerability',
}

export function presetBook(lab: NonNullable<Package['lab']>, scenes: Book['scenes'], slug: string): Book | undefined {
  const level = lab.boundaryLevel
  if (!level || !Object.hasOwn(regions, level)) return
  const region = regions[level]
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
  const model = modelFor(slug, lab)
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
  add(region.label)
  return {
    scenes,
    model,
    views,
    layers: views.map((v) => ({ id: v.ids[0], label: v.label })),
    workspace: {
      layers,
      map: region.province ? { center: [-125, 54.5], zoom: 4.4 } : { center: [-122.75, 53.914], zoom: 11.3 },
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
