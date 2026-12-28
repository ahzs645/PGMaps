import type { BylawLink } from './sources'

const openData = 'https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services'
const commonFields = ['FolderNumber', 'Type', 'Status', 'Address', 'StreetName', 'DateCompleted']
const sources = {
  permit: {
    label: 'Building permits',
    service: 'Building_Permit_Applications/FeatureServer/3',
    fields: [...commonFields, 'DateIssued', 'DateApproved', 'DateExpired'],
  },
  planning: {
    label: 'Planning applications',
    service: 'Current_Planning_Applications/FeatureServer/1',
    fields: [...commonFields, 'ApplicationDate'],
  },
  subdivision: {
    label: 'Subdivisions',
    service: 'Subdivision_Permits/FeatureServer/2',
    fields: [...commonFields, 'ApplicationDate', 'DistrictLot', 'Lot', 'Block', 'PlanNumber'],
  },
} as const
type RecordKind = keyof typeof sources
type Attributes = Record<string, unknown>
type Address = { number: number; street: string; unit?: string }
export interface CivicParcelCandidate {
  pid: string
  aliases: string[]
  match: 'unit and civic address' | 'civic address'
}
export type LegalParcel = { lot: string; block?: string; districtLot: string; plan: string }
export interface ParcelRecord {
  kind: RecordKind
  id: string
  type: string
  status: string | null
  date: string | null
  events: { label: string; date: string }[]
  address: string
  basis: 'legal-description' | 'civic-address'
  source: BylawLink
}
export interface ParcelRecordFeed {
  kind: RecordKind
  label: string
  source: string
  version: string | null
  readAt: string
  status: 'read' | 'unavailable' | 'no-key'
  records: ParcelRecord[]
}

export const CITY_PROPERTY_RECORDS: BylawLink = {
  label: 'Prince George historical property records',
  url: 'https://www.princegeorge.ca/city-hall/maps-access-information/historical-property-records',
}

const asText = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : '')
const safeValue = (value: string) => "'" + value.replace(/'/g, "''") + "'"

const streetWords: Record<string, string> = {
  STREET: 'ST',
  ROAD: 'RD',
  AVENUE: 'AVE',
  DRIVE: 'DR',
  CRESCENT: 'CRES',
  CR: 'CRES',
  PLACE: 'PL',
  BOULEVARD: 'BLVD',
  HIGHWAY: 'HWY',
  COURT: 'CRT',
  CT: 'CRT',
  LANE: 'LN',
  TERRACE: 'TER',
  CLOSE: 'CL',
  CIRCLE: 'CIR',
  WAY: 'WAY',
  NORTH: 'N',
  SOUTH: 'S',
  EAST: 'E',
  WEST: 'W',
}

function normalizeStreet(value: string) {
  const words = value.toUpperCase().trim().replace(/\./g, '').split(/\s+/)
  const last = words.length - 1
  for (const i of [last - 1, last]) {
    if (i > 0 && streetWords[words[i]]) words[i] = streetWords[words[i]]
  }
  return words.join(' ')
}

function streetVariants(street: string) {
  const words = street.split(' ')
  const final = words.length - 1
  const choices = words.map((word, i) =>
    i > 0 && i >= final - 1
      ? [word, ...Object.keys(streetWords).filter((alias) => streetWords[alias] === word && alias !== word)]
      : [word],
  )
  return choices.reduce<string[]>(
    (paths, next) => paths.flatMap((path) => next.map((word) => [path, word].filter(Boolean).join(' '))),
    [''],
  )
}

export function parseCivicAddress(value: string): Address | null {
  const match = value
    .toUpperCase()
    .trim()
    .replace(/[, ]+PRINCE GEORGE(?:[, ]+B\.?C\.?)?(?:\s+[A-Z]\d[A-Z] ?\d[A-Z]\d)?$/, '')
    .match(
      /^(?:(?:UNIT|APT|SUITE|STE|#)\s*([A-Z0-9]+)\s*[- ]+|(\d+[A-Z]?)\s*(?:-\s*|\s+(?=\d+\s)))?(\d+)\s+([A-Z0-9][A-Z0-9 .'-]*)$/,
    )
  if (!match || Number(match[3]) === 0) return null
  const unit = match[1] || match[2]
  return { number: Number(match[3]), street: normalizeStreet(match[4]), ...(unit ? { unit } : {}) }
}

function matchesAddress(a: Address, b: Address) {
  return a.number === b.number && a.street === b.street && (!a.unit || !b.unit || a.unit === b.unit)
}

export async function readCivicCandidates(
  values: string[],
  signal: AbortSignal,
  read = fetch,
): Promise<CivicParcelCandidate[]> {
  const keys = values.map(parseCivicAddress).filter((address) => address != null)
  const clauses = new Set(
    keys.flatMap(({ number, street }) =>
      streetVariants(street).map(
        (variant) => `UPPER(CivicAddress) LIKE ${safeValue('%' + number + ' ' + variant + '%')}`,
      ),
    ),
  )
  if (!clauses.size) return []
  const source = 'https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Cadastre/FeatureServer/6'
  const params = new URLSearchParams({
    where: [...clauses].join(' OR '),
    outFields: 'ParcelID,CivicAddress',
    f: 'json',
    returnGeometry: 'false',
  })
  const result: Record<string, CivicParcelCandidate> = {}
  // Filter City free-text aliases again as complete street and house-number keys.
  const response = await read(`${source}/query?${params}`, { signal, credentials: 'omit' })
  if (!response.ok) throw new Error('City civic address lookup failed.')
  const page = await response.json()
  if (!Array.isArray(page.features) || page.exceededTransferLimit) throw new Error('Incomplete civic lookup.')
  for (const { attributes } of page.features as { attributes: Attributes }[]) {
    const pid = asText(attributes.ParcelID)
    if (!/^\d{9}$/.test(pid)) continue
    for (const alias of asText(attributes.CivicAddress)
      .split(';')
      .map((value) => value.trim())) {
      const address = parseCivicAddress(alias)
      const matches = address && keys.filter((key) => matchesAddress(key, address))
      if (!address || !matches || !matches.length) continue
      const match =
        address.unit && matches.some((key) => key.unit === address.unit) ? 'unit and civic address' : 'civic address'
      const prior = result[pid]
      result[pid] = {
        pid,
        aliases: [...new Set([...(prior?.aliases ?? []), alias])],
        match: prior?.match === 'unit and civic address' ? prior.match : match,
      }
    }
  }
  return Object.values(result).sort((a, b) => a.pid.localeCompare(b.pid))
}

export function cityLegalParcel(row: Attributes): LegalParcel | null {
  const lot = asText(row.LotID)
  const districtLot = asText(row.DistrictLotID)
  const plan = asText(row.LegalPlanID)
  const block = asText(row.BlockID)
  return lot && districtLot && plan ? { lot, districtLot, plan, ...(block ? { block } : {}) } : null
}

const legalClause = (site: LegalParcel) =>
  [
    ['Lot', site.lot],
    ['DistrictLot', site.districtLot],
    ['PlanNumber', site.plan],
    ['Block', site.block],
  ]
    .map(([field, value]) => (value ? `UPPER(${field}) = ${safeValue(value)}` : `(${field} IS NULL OR ${field} = '')`))
    .join(' AND ')

function legalMatch(row: Attributes, site: LegalParcel) {
  return (
    asText(row.Lot) === site.lot &&
    asText(row.DistrictLot) === site.districtLot &&
    asText(row.PlanNumber) === site.plan &&
    asText(row.Block) === (site.block ?? '')
  )
}

function cityDate(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'America/Vancouver' }).format(value)
  }
  if (typeof value !== 'string' || !value.trim()) return null
  const date = Date.parse(value.trim().replace(/\s+\d{1,2}:\d{2}\s*[AP]M$/i, '') + ' UTC')
  return Number.isFinite(date) ? new Date(date).toISOString().slice(0, 10) : null
}

function rowRecord(kind: RecordKind, row: Attributes, addresses: Address[], legal: LegalParcel[]): ParcelRecord | null {
  const id = asText(row.FolderNumber)
  const street = normalizeStreet(asText(row.StreetName))
  const unit = asText(row.Unit)
  const description = kind === 'subdivision' && legal.some((site) => legalMatch(row, site))
  const civic = addresses.some((a) => matchesAddress(a, { number: Number(row.Address), street, unit }))
  if (!id || (!description && !civic)) return null
  const events = [
    ['Applied', row.ApplicationDate],
    ['Approved', row.DateApproved],
    ['Issued', row.DateIssued],
    ['Completed', row.DateCompleted],
    ['Expiry listed', row.DateExpired],
  ]
    .flatMap(([label, value]) => {
      const date = cityDate(value)
      return typeof label === 'string' && date ? [{ label, date }] : []
    })
    .sort((a, b) => a.date.localeCompare(b.date))
  // A listed expiry remains visible, but should not move an active record past a later observed event.
  const date = events.filter((event) => event.label !== 'Expiry listed').at(-1)?.date ?? null
  const params = new URLSearchParams({
    where: `FolderNumber = ${safeValue(id)}`,
    outFields: sources[kind].fields.join(','),
    returnGeometry: 'false',
    f: 'pjson',
  })
  return {
    kind,
    id,
    date,
    events,
    type: asText(row.Type) || sources[kind].label,
    status: asText(row.Status) || null,
    address: [row.Address, street].filter(Boolean).join(' '),
    basis: description ? 'legal-description' : 'civic-address',
    source: { label: 'City record', url: `${openData}/${sources[kind].service}/query?${params}` },
  }
}

export async function readParcelRecords(
  civicAddresses: string[],
  legal: LegalParcel[],
  signal: AbortSignal,
  read = fetch,
): Promise<ParcelRecordFeed[]> {
  const parsed = civicAddresses.flatMap((value) => {
    const address = parseCivicAddress(value)
    return address ? [address] : []
  })
  const readAt = new Date().toISOString()
  return Promise.all(
    (Object.keys(sources) as RecordKind[]).map(async (kind): Promise<ParcelRecordFeed> => {
      const { label, service, fields } = sources[kind]
      const source = `${openData}/${service}`
      const empty: ParcelRecordFeed = { kind, label, source, version: null, readAt, status: 'unavailable', records: [] }
      const clauses = new Set(
        parsed.map(
          (a) =>
            `(Address = ${a.number} AND UPPER(StreetName) IN (${streetVariants(a.street).map(safeValue).join(',')}))`,
        ),
      )
      if (kind === 'subdivision') for (const site of legal) clauses.add(`(${legalClause(site)})`)
      if (!clauses.size) return { ...empty, status: 'no-key' }
      const params = new URLSearchParams({
        where: [...clauses].join(' OR '),
        f: 'json',
        outFields: [...fields, 'ESRI_OID', ...(kind === 'planning' ? [] : ['Unit'])].join(','),
        returnGeometry: 'false',
        orderByFields: 'ESRI_OID',
        resultRecordCount: '200',
      })
      async function get(url: string) {
        const response = await read(url, { signal, credentials: 'omit' })
        if (!response.ok) throw new Error(`City records returned HTTP ${response.status}`)
        return response.json()
      }
      const version = get(`${source}?f=json`)
        .then((meta) => {
          const stamp = meta.editingInfo?.lastEditDate
          return typeof stamp === 'number' && Number.isFinite(stamp) ? new Date(stamp).toISOString() : null
        })
        .catch(() => null)
      const records: ParcelRecord[] = []
      const seen = new Set<number>()
      try {
        for (let offset = 0; ; ) {
          params.set('resultOffset', String(offset))
          const page = await get(`${source}/query?${params}`)
          if (!Array.isArray(page.features) || (page.exceededTransferLimit && !page.features.length))
            throw new Error('Incomplete City records')
          for (const { attributes } of page.features as { attributes: Attributes }[]) {
            const id = attributes?.ESRI_OID
            if (typeof id !== 'number' || seen.has(id)) throw new Error('Unexpected City record identifier')
            seen.add(id)
            const record = rowRecord(kind, attributes, parsed, legal)
            if (record) records.push(record)
          }
          if (!page.exceededTransferLimit) break
          offset += page.features.length
        }
        const unique = new Map<string, ParcelRecord>()
        for (const row of records) {
          const previous = unique.get(row.id)
          if (!previous || (previous.basis !== 'legal-description' && row.basis === 'legal-description'))
            unique.set(row.id, row)
        }
        return { ...empty, version: await version, status: 'read', records: [...unique.values()] }
      } catch {
        return empty
      }
    }),
  )
}
