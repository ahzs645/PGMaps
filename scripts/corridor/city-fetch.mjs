/** Fetch the public inputs for city.py into a local cache. Use a new directory for a new edition.
 *  node scripts/corridor/city-fetch.mjs CACHE
 *
 * City of Prince George, Open Government Licence. Only display attributes, never service
 * laterals, ownership, operational, control, condition, risk or maintenance information.
 */
import console from 'node:console'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import { readArcgisLayer } from '../../vendor/bcdatamapper/datascrapers/lib/arcgis-layer.mjs'
import { createDataSourceResolver } from '../lib/data-source-path.mjs'

const cache = process.argv[2]
if (!cache) throw Error('Usage: node scripts/corridor/city-fetch.mjs CACHE')
await mkdir(cache, { recursive: true })

const open = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_'
const city = 'https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/'
const roads = city + 'Transportation_Infrastructure/FeatureServer/'
const gravity = 'OBJECTID,Material,InstallDate,NominalSize,CrossSectionShape'
const active = "LifeCycleStatus = 'ACT'"
const layers = [
  [
    'addresses',
    open + 'Address/FeatureServer/4',
    'OBJECTID,AddrNumber,AddrPrefix,AddrSuffix,StrName,StrPrefix,StrType,StrSuffix,PointType',
    // Both spellings occur in municipal domains. Address labels only, never individual units.
    "LifeCycleStatus = 'ACT' AND PointType IN ('Bulding', 'Building', 'Parcel')",
  ],
  [
    'buildings',
    open + 'Cadastre/FeatureServer/7',
    'OBJECTID,Name,BuildingType,BuildingHeight,GroundElevation',
    'hide = 0 AND BuildingType < 14',
  ],
  [
    'water',
    open + 'WaterInfrastructure/FeatureServer/21',
    'OBJECTID,material,installdate,diameter,ASSETGROUP,ASSETTYPE',
    'lifecyclestatus = 8',
  ],
  ['sanitary', open + 'SanitaryInfrastructure/FeatureServer/16', gravity, active],
  ['storm', open + 'StormInfrastructure/FeatureServer/15', gravity, active],
  ['rail', roads + '6', 'OBJECTID'],
  ['lights', roads + '19', 'ESRI_OID,OBJECTID', "LampLCStatus = 'ACT'"],
  ['rivers', city + 'Hydrography/FeatureServer/0', 'OBJECTID,LAYER'],
  ['parks', city + 'Parks/FeatureServer/23', 'OBJECTID,ParkName,ParkClassification', active],
  ['trails', city + 'Parks/FeatureServer/13', 'OBJECTID,TrailName', active],
  ['zones', city + 'Land_Use_Planning/FeatureServer/1', 'OBJECTID,ZONECODE'],
]

async function write(file, data) {
  await writeFile(file + '.partial', JSON.stringify(data) + '\n')
  await rename(file + '.partial', file)
}

// The remaining municipal layers already have pinned snapshots. Read them in place.
const root = fileURLToPath(new URL('../../', import.meta.url))
const resolve = createDataSourceResolver(root)
const snapshots = [
  'roads',
  'parks_public_art',
  'transit_bus_stops',
  'ocp_2025_community_facilities',
  'parks_playing_areas',
  'ocp_2025_flood_hazard',
  'civic_facility_buildings',
  'parks_trees',
]
await write(
  path.join(cache, 'sources.json'),
  Object.fromEntries(snapshots.map((name) => [name, path.relative(root, resolve('citypg/' + name + '.geojson'))])),
)

for (const [name, url, outFields, where = '1=1'] of layers) {
  const file = path.join(cache, name + '.json')
  const id = outFields.split(',')[0]
  const params = {
    where,
    outFields,
    orderByFields: id,
    // Slightly wider than the 4 km square. Exact clipping is in local metres in city.py.
    geometry: '-122.778,53.897,-122.714,53.935',
    geometryType: 'esriGeometryEnvelope',
    spatialRel: 'esriSpatialRelIntersects',
    inSR: '4326',
    outSR: '4326',
    geometryPrecision: '7',
    returnZ: 'false',
    f: 'geojson',
  }
  if (existsSync(file)) {
    const previous = JSON.parse(await readFile(file, 'utf8'))
    if (previous.url !== url || JSON.stringify(previous.params) !== JSON.stringify(params))
      throw Error(name + ' query changed, use a fresh cache')
    continue
  }
  console.log('Reading', name)
  const response = await globalThis.fetch(url + '?f=json', { signal: globalThis.AbortSignal.timeout(60000) })
  if (!response.ok) throw Error(name + ' metadata HTTP ' + response.status)
  const metadata = await response.json()
  if (metadata.error || metadata.objectIdField !== id || !Number.isInteger(metadata.maxRecordCount))
    throw Error(name + ' has unexpected metadata')
  for (const key of outFields.split(',')) {
    if (!metadata.fields.some((field) => field.name === key)) throw Error(name + ' no longer publishes ' + key)
  }
  const domains = Object.fromEntries(
    metadata.fields
      .filter((field) => outFields.split(',').includes(field.name) && field.domain?.codedValues)
      .map((field) => [field.name, Object.fromEntries(field.domain.codedValues.map((v) => [v.code, v.name]))]),
  )
  if (name === 'water') {
    // ASSETTYPE codes are local to their asset group. The top-level field has no such legend.
    const main = metadata.subtypes?.find((s) => s.code === 1 && s.name === 'Water Main')
    const domain = main?.domains?.ASSETTYPE
    if (metadata.subtypeField !== 'ASSETGROUP' || domain?.type !== 'codedValue' || !Array.isArray(domain.codedValues))
      throw Error('Review the City Water Main subtype and its ASSETTYPE domain.')
    const types = Object.fromEntries(domain.codedValues.map((v) => [v.code, v.name]))
    if (
      Object.keys(types).length !== domain.codedValues.length ||
      types[1] !== 'Transmission Main' ||
      types[2] !== 'Distribution Main'
    )
      throw Error('Review the City water main class codes.')
    domains.waterMainTypes = types
  }

  const { type, features } = await readArcgisLayer(url, {
    name,
    params,
    // The lights view numbers its synthetic ESRI_OID from one in every page. Never combine
    // pages for that view. The shared reader also rejects repeated IDs on a future overflow.
    pageSize: Math.min(2000, metadata.maxRecordCount),
    fetch: (request, options) => {
      const query = new URL(request)
      // GIS Hub rejects an ORDER BY in an aggregate query. Keep the order for every feature page.
      if (query.searchParams.has('returnCountOnly')) query.searchParams.delete('orderByFields')
      return globalThis.fetch(query, { ...options, signal: globalThis.AbortSignal.timeout(90000) })
    },
  })
  if (type !== 'FeatureCollection' || !features.length) throw Error(name + ' empty feature layer')
  for (const key of new Set([id, 'OBJECTID'])) {
    const keys = features.map((feature) => feature.properties?.[key])
    if (!keys.every(Number.isInteger) || new Set(keys).size !== keys.length)
      throw Error(name + ' invalid or duplicate ' + key)
  }
  await write(file, { url, params, date: new Date().toISOString().slice(0, 10), domains, features })
  console.log(name, features.length)
}
