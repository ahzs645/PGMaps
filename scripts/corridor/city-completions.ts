/**
 * New-build permit completion events. Keep the City's building outlines separate.
 * Contains information licensed under the Open Government License – City of Prince George.
 * node --import tsx scripts/corridor/city-completions.ts --refresh
 * node --import tsx scripts/corridor/city-completions.ts --check
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readArcgisLayer } from '../../vendor/bcdatamapper/datascrapers/lib/arcgis-layer.mjs'
import { normalizeStreet } from '../../src/lib/geo/civicAddress'
import { completionKey, readCompletions, type CompletionData } from '../../src/pages/dev-corridor/city/completions'
import { pgDay } from '../../src/pages/dev-corridor/city/live/pgTime'
import type { PermitRecord } from '../../src/pages/dev-corridor/city/live/readings'
import type { CityData } from '../../src/pages/dev-corridor/city/sceneData'
import { permitSites } from '../../src/pages/dev-corridor/city/state/permitSites'

const dir = resolve(import.meta.dirname, '../../src/pages/dev-corridor/city')
const data: CityData = JSON.parse(readFileSync(join(dir, 'downtown.json'), 'utf8'))
const file = join(dir, 'completions/completed.json')
const layer =
  'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/Building_Permit_Applications/FeatureServer/3'
const categories = new Map([
  ['SFD NEW', 'Single-family'],
  ['MULTI NEW', 'Multi-family'],
  ['DUP NEW', 'Duplex'],
  ['COM-NEW', 'Commercial'],
  ['IND-NEW', 'Industrial'],
  ['INST-NEW', 'Institutional'],
  ['MOBILE NEW', 'Mobile home'],
])

async function compile() {
  const asOf = pgDay(Date.now())
  const fields = ['ESRI_OID', 'FolderNumber', 'DateCompleted', 'ReportCode', 'Address', 'StreetName']
  const source = await readArcgisLayer(layer, {
    name: 'City of Prince George completed new-build permits',
    pageSize: 2000,
    params: {
      f: 'json',
      where: "DateCompleted IS NOT NULL AND Status = 'COMPLETED' AND ReportCode LIKE '%NEW%'",
      outFields: fields.join(','),
      returnGeometry: 'false',
      orderByFields: 'ESRI_OID',
    },
    fetch: (url: string, init: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(45000) }),
  })
  const ids = new Set<number>()
  const files = new Map<string, PermitRecord>()
  for (const { attributes } of source.features) {
    if (!attributes || Object.keys(attributes).some((key) => !fields.includes(key)))
      throw Error('Unexpected City columns.')
    const { ESRI_OID, FolderNumber, DateCompleted, ReportCode, Address, StreetName } = attributes
    if (!Number.isInteger(ESRI_OID) || ids.has(ESRI_OID)) throw Error('Invalid or repeated City record.')
    ids.add(ESRI_OID)
    const folder = typeof FolderNumber === 'string' ? FolderNumber.trim() : ''
    const kind = categories.get(String(ReportCode).trim().replace(/\s+/g, ' '))
    if (!folder || !kind || !Number.isFinite(DateCompleted)) throw Error('Review City completion codes or dates.')
    const day = pgDay(DateCompleted)
    if (day < '2012-01-01' || day > asOf) throw Error('Unexpected completion date.')
    const address =
      Number.isInteger(Address) && Address > 0 && typeof StreetName === 'string' && StreetName.trim()
        ? Address + ' ' + normalizeStreet(StreetName)
        : ''
    const prior = files.get(folder)
    if (prior && (prior.day !== day || prior.kind !== kind || prior.address !== address)) {
      throw Error('Conflicting rows for a City permit.')
    }
    files.set(folder, { file: folder, day, kind, address, value: null })
  }
  // Reuse the exact unit-free, unique civic-label join from the issued permit layer.
  // Discard all identifiers and civic text before writing anything to disk.
  const sites = permitSites(
    data,
    [...files.values()].filter((row) => row.address),
  )
  const records = sites.flatMap(({ index, files }) =>
    files.map(({ day, kind }) => ({ index, year: Number(day.slice(0, 4)), type: kind })),
  )
  records.sort((a, b) => a.year - b.year || a.index - b.index || a.type.localeCompare(b.type, 'en'))
  const sheet: CompletionData = { asOf, citywide: files.size, records }
  return {
    sceneAsOf: data.asOf,
    addresses: data.addresses.length,
    labels: sites.length,
    matched: records.length,
    checksum: completionKey(data, sheet),
    ...sheet,
  }
}

const refresh = process.argv.includes('--refresh')
if (refresh === process.argv.includes('--check')) throw Error('Choose --refresh or --check.')
const raw = refresh ? await compile() : JSON.parse(readFileSync(file, 'utf8'))
const sheet = readCompletions(data, raw)
if (!sheet) throw Error('Completion extract and city sheet do not match.')
if (refresh) {
  // This compact sheet has records rather than a FeatureCollection. Apply the
  // ArcGIS snapshot drop check to both the citywide and matched counts.
  if (existsSync(file) && !process.argv.includes('--allow-drop')) {
    const previous: CompletionData = JSON.parse(readFileSync(file, 'utf8'))
    if (sheet.citywide < previous.citywide * 0.8 || sheet.records.length < previous.records.length * 0.8)
      throw Error('Check the drop in completion coverage before refreshing with --allow-drop.')
  }
  writeFileSync(file + '.tmp', JSON.stringify(raw) + '\n')
  renameSync(file + '.tmp', file)
}
console.log(
  sheet.asOf,
  sheet.citywide,
  'completed new-build permits,',
  sheet.records.length,
  'matches at',
  raw.labels,
  'labels',
)
