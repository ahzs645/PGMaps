// Build the comparison view from PGMaps' pinned, local census and road snapshots.
// No service calls or extra dependencies are needed for a downloaded demo.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { metric, prepareAtlas, type AtlasData, type Unit } from '../src/model'
import { palettes } from '../src/palettes'

const here = fileURLToPath(new URL('../', import.meta.url))
const mobileFile = resolve(here, 'src/pg.generated.json')
const cli = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (cli && process.argv.includes('--if-missing') && existsSync(mobileFile)) process.exit(0)
const root = resolve(here, '../..')
// Only used in the PGMaps checkout. The standalone download carries the compiled snapshot.
const { createDataSourceResolver } = await import(resolve(root, 'scripts/lib/data-source-path.mjs'))
const sourcePath = createDataSourceResolver(root)
const read = (name: string) => JSON.parse(readFileSync(sourcePath(name), 'utf8'))
const census = (name: string) => read('census/' + name)
const project = JSON.parse(readFileSync(resolve(root, 'public/data/projects/prince-george-census.json'), 'utf8'))
type Definition = [
  id: string,
  title: string,
  group: string,
  description: string,
  lo: number,
  hi: number,
  numerator: number,
  denominatorOrUnit: number | Unit,
]
const definitions: Definition[] = [
  [
    'income',
    'Household income',
    'Income',
    'Median total household income in 2020, in Canadian dollars.',
    45000,
    145000,
    906,
    'money',
  ],
  [
    'degree',
    'Bachelor’s degree+',
    'Education',
    'People aged 15+ in private households with a bachelor’s degree or higher.',
    0,
    40,
    5847,
    5817,
  ],
  ['age', 'Average age', 'People', 'Average age of residents in years.', 32, 50, 386, 'age'],
  ['density', 'Population density', 'People', 'Residents per square kilometre of land.', 0, 4000, 6, 'density'],
  ['single', 'Living alone', 'Households', 'Share of private households with one person.', 10, 55, 444, 443],
  ['children', 'Children under 15', 'People', 'Residents aged 0 to 14 as a share of the population.', 5, 25, 11, 8],
  [
    'transit',
    'Public transit',
    'Travel',
    'Share of commuters whose main mode of travel to work is public transit.',
    0,
    10,
    7644,
    7632,
  ],
  [
    'immigrants',
    'Immigrants',
    'People',
    'People in private households who are or have been landed immigrants or permanent residents.',
    0,
    25,
    4410,
    4404,
  ],
  ['seniors', 'Seniors 65+', 'People', 'Residents aged 65 or older as a share of the population.', 5, 35, 251, 8],
  [
    'low-income',
    'Low income',
    'Income',
    'Prevalence of low income according to the after-tax Low-income measure (LIM-AT), 2020.',
    0,
    25,
    1040,
    'percent',
  ],
  [
    'unemployment',
    'Unemployment',
    'Work',
    'Unemployed people as a share of the labour force aged 15+.',
    0,
    20,
    6513,
    'percent',
  ],
  ['home', 'Work from home', 'Work', 'Employed people aged 15+ who worked at home.', 0, 20, 7605, 7602],
  ['size', 'Household size', 'Households', 'Average number of people per private household.', 1.5, 3, 452, 'decimal'],
  [
    'moving',
    'Moved in past year',
    'People',
    'Share of people aged 1+ who lived at a different address one year earlier.',
    0,
    35,
    5751,
    5745,
  ],
  ['walk', 'Walk to work', 'Travel', 'Share of commuters who mainly walked to work.', 0, 15, 7647, 7632],
  [
    'employment',
    'Employment rate',
    'Work',
    'Employed people as a share of the population aged 15+.',
    40,
    75,
    6510,
    'percent',
  ],
  [
    'population',
    'Population',
    'People',
    'Number of usual residents counted in the 2021 Census.',
    250,
    1100,
    1,
    'count',
  ],
  [
    'dwellings',
    'Private dwellings',
    'Households',
    'Number of private dwellings, including those without usual residents.',
    100,
    450,
    4,
    'count',
  ],
  [
    'occupied',
    'Occupied homes',
    'Households',
    'Share of private dwellings occupied by usual residents.',
    85,
    100,
    5,
    4,
  ],
  ['large', 'Large households', 'Households', 'Share of private households with five or more people.', 0, 20, 448, 443],
  ['family-size', 'Family size', 'Households', 'Average number of people per census family.', 2, 3.5, 497, 'decimal'],
  [
    'one-parent',
    'One-parent families',
    'Households',
    'Share of census families in private households headed by one parent.',
    0,
    40,
    507,
    499,
  ],
  [
    'couples',
    'Married or common-law',
    'Households',
    'Share of residents aged 15+ who are married or living common-law.',
    20,
    75,
    456,
    453,
  ],
  [
    'after-tax',
    'After-tax income',
    'Income',
    'Median household income after tax in 2020, in Canadian dollars.',
    40000,
    120000,
    907,
    'money',
  ],
  [
    'earnings',
    'Employment income',
    'Income',
    'Median 2020 employment income among recipients aged 15+ in private households.',
    30000,
    65000,
    578,
    'money',
  ],
  [
    'personal',
    'Personal income',
    'Income',
    'Median total income in 2020 among recipients aged 15+ in private households.',
    25000,
    65000,
    560,
    'money',
  ],
  [
    'lico',
    'Low income (LICO)',
    'Income',
    'Share below the 2020 after-tax low-income cut-offs (LICO-AT).',
    0,
    15,
    1085,
    'percent',
  ],
  [
    'bilingual',
    'English and French',
    'People',
    'People able to converse in both official languages, excluding institutional residents.',
    0,
    15,
    1153,
    1144,
  ],
  [
    'five-year',
    'Moved in five years',
    'People',
    'People aged 5+ who lived at a different address five years earlier.',
    15,
    75,
    5778,
    5772,
  ],
  [
    'postsecondary',
    'Postsecondary',
    'Education',
    'Residents aged 15+ in private households with a postsecondary certificate, diploma or degree.',
    25,
    80,
    5826,
    5817,
  ],
  [
    'trades',
    'Trades certificate',
    'Education',
    'Residents aged 15+ whose highest credential is an apprenticeship or trades certificate or diploma.',
    0,
    25,
    5832,
    5817,
  ],
  [
    'college',
    'College diploma',
    'Education',
    'Residents aged 15+ whose highest credential is a college, CEGEP or other non-university certificate or diploma.',
    5,
    35,
    5841,
    5817,
  ],
  [
    'no-diploma',
    'No credential',
    'Education',
    'Residents aged 15+ in private households with no certificate, diploma or degree.',
    0,
    35,
    5820,
    5817,
  ],
  [
    'participation',
    'Participation rate',
    'Work',
    'People in the labour force as a share of the population aged 15+.',
    45,
    80,
    6507,
    'percent',
  ],
  [
    'no-fixed',
    'No fixed workplace',
    'Work',
    'Share of employed people aged 15+ with no fixed workplace address.',
    0,
    30,
    7611,
    7602,
  ],
  [
    'car',
    'Car commute',
    'Travel',
    'Share of commuters who mainly used a car, truck or van as a driver or passenger.',
    65,
    100,
    7635,
    7632,
  ],
  ['bike', 'Cycle to work', 'Travel', 'Share of commuters who mainly cycled to work.', 0, 5, 7650, 7632],
  [
    'short',
    'Under 15 minutes',
    'Travel',
    'Share of commuters whose journey to work took less than 15 minutes.',
    20,
    80,
    7659,
    7656,
  ],
  [
    'long',
    '60+ minutes',
    'Travel',
    'Share of commuters whose journey to work took at least an hour.',
    0,
    12,
    7671,
    7656,
  ],
  [
    'local',
    'Work in the city',
    'Travel',
    'People with a usual workplace in Canada who commuted within their census subdivision.',
    75,
    100,
    7620,
    7617,
  ],
]
const metrics = definitions.map(([id, title, group, detail, lo, hi, num, ref], i) => ({
  ...metric(
    title,
    detail,
    'CA21 ' + num + (typeof ref === 'number' ? ' / ' + ref : ''),
    lo,
    hi,
    palettes[i % palettes.length],
    typeof ref === 'number' ? 'percent' : ref,
  ),
  id,
  group,
}))
const lookup = new Map<number, (id: string) => number | null>()
for (const { id } of census('variables/catalog.json').categories) {
  const { vectors, data } = census('variables/da/' + id + '.json')
  vectors.forEach((key: string, i: number) => {
    const code = Number(key.replace('v_CA21_', ''))
    if (!lookup.has(code))
      lookup.set(code, (area) => {
        const value = data[area]?.[i]
        if (value == null) return null
        if (!Number.isFinite(value)) throw Error('Invalid census value for ' + area + ' ' + key)
        return value
      })
  })
}
function column(code: number, area: string) {
  const get = lookup.get(code)
  if (!get) throw Error('Missing census vector ' + code)
  return get(area)
}
const projection: AtlasData['projection'] = [-122.767, 53.917, 14900, 25200]
function path(points: number[][]) {
  const [x, y, kx, ky] = projection
  return points.flatMap(([lon, lat]) => [Math.round((lon - x) * kx), Math.round((y - lat) * ky)])
}
type RawArea = {
  properties: { id: string; parentCsdId: string }
  geometry: { type: string; coordinates: number[][][] }
}
const features = census('prince_george_da.geo.json').features.map(({ properties, geometry }: RawArea) => {
  const { id } = properties
  if (properties.parentCsdId !== '5953023' || geometry.type !== 'Polygon') throw Error('Unexpected geography ' + id)
  const values = definitions.map(([, , , , , , num, ref]) => {
    const v = column(num, id)
    if (typeof ref !== 'number' || v === null) return v
    const total = column(ref, id)
    // Statistics Canada randomly rounds counts. Avoid reporting ratios over 100%.
    return !total || v > total ? null : Math.round((v / total) * 1000) / 10
  })
  return { id, name: id, county: 'Prince George', rings: geometry.coordinates.map(path), values }
})
const roads: number[][][] = [[], []]
for (const { properties, geometry } of read('citypg/roads.geojson').features) {
  const level = properties.RoadClass
  if (level < 2 || level > 4) continue
  for (const line of geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates)
    roads[level === 2 ? 1 : 0].push(path(line))
}
export const source: AtlasData = {
  schema: 'linked-areas-v1',
  title: 'Prince George',
  areaLabel: 'DA',
  areaName: 'dissemination area',
  source: 'Statistics Canada',
  period: '2021 Census',
  attribution:
    'Statistics Canada, 2021 Census of Population, adapted by PGMaps. Each DA is a dissemination area. Income refers to 2020 and is shown in Canadian dollars. Road lines are from the City of Prince George. Place labels are approximate.',
  limitations:
    'Statistics Canada rounds counts and suppresses some results. Shares use the indicated census groups. Commuting mode and duration cover workers aged 15+ with a usual workplace or no fixed workplace.',
  projection,
  startZoom: 1.55,
  city: ['Downtown', -122.746, 53.918],
  places: [
    ['Spruceland', -122.773, 53.922],
    ['Downtown', -122.746, 53.918],
    ['College Heights', -122.784, 53.871],
    ['Hart', -122.78, 53.979],
    ['UNBC', -122.813, 53.894],
    ['Westwood', -122.783, 53.902],
    ['Millar Addition', -122.738, 53.908],
    ['Cranbrook Hill', -122.832, 53.921],
    ['Lakewood', -122.8, 53.922],
    ['Pineview', -122.716, 53.86],
    ['South Fort George', -122.74, 53.898],
    ['North Nechako', -122.798, 53.946],
    ['Blackburn', -122.673, 53.899],
    ['Vanway', -122.823, 53.857],
  ],
  features,
  metrics,
  roads,
  initial: project.workspace.initial,
}
const model = prepareAtlas(source)
if (new Set(model.tracts.map((t) => t.id)).size !== 135 || model.tracts.length !== 135)
  throw Error('Check the geography count')
for (const [place, x, y] of model.places) {
  if (!model.findTract(model.project(x, y))) throw Error('Place outside coverage: ' + place)
}
for (const [i, m] of model.metrics.entries())
  if (!model.tracts.some((a) => a.values[i] != null)) throw Error('Empty dataset ' + m.id)
if (cli) {
  const encoded = JSON.stringify(source)
  writeFileSync(mobileFile, encoded)
  const dir = resolve(root, 'public/data/linked-maps')
  mkdirSync(dir, { recursive: true })
  writeFileSync(resolve(dir, 'prince-george.json.gz'), gzipSync(encoded))
  console.log(
    'Prepared',
    metrics.length,
    'datasets and',
    features.length,
    'areas.',
    encoded.length,
    'bytes uncompressed.',
  )
}
