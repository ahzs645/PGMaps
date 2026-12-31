import { assayEvidence, reportPage, type Evidence } from './evidence'
import { partOf, type DrillholePackage, type Table } from './package'

export type View = 'holes' | 'reports' | 'coal'

/** One dot on the map: a digitized hole, a report whose holes are not digitized, or a coal borehole. */
export interface Site {
  id: string
  view: View
  name: string
  property: string
  lon: number
  lat: number
  year: number | null
  /** Metres. */
  length: number | null
  report: string
  hasLog: boolean
  hasAssay: boolean
  azimuth: number | null
  /** Degrees from horizontal, negative down. */
  dip: number | null
  /** Metres; null when the source has none, whatever number stands in for it. */
  elevation: number | null
  /** Started in a tunnel, so it may point up. */
  underground: boolean
  /** The azimuth was measured from a local grid, not from north. */
  localAzimuth: boolean
  /** The report measured the direction at depth, which the database leaves out. */
  bends: boolean
  /** Data files attached to a report. */
  files: number
  /** Physical page and location qualification supplied with the collar. */
  source?: string
  position?: string
  /** Suppress disputed sites from the report's calculated spatial figures. Keep their depths and assays. */
  excludePosition?: boolean
  /** Only complete recorded UTM coordinates, never inferred from the display dot. */
  grid?: { easting: number; northing: number; zone: string; datum: string }
}

export interface Interval {
  from: number
  to: number
  group: number
  unit: string
  source?: string
}

export interface Assay {
  from: number
  to: number
  /** Parts per million, in the order of `METALS`: 0 is looked for and not detected, null not assayed. */
  values: (number | null)[]
  evidence?: Evidence
}

export interface HoleData {
  /** Source rows with no usable depth interval, and metal fields outside the numeric format. */
  invalidDepths?: number
  invalidGrades?: number
  log: Interval[]
  assays: Assay[]
}

export const METALS = [
  { column: 'Au', label: 'Gold' },
  { column: 'Ag', label: 'Silver' },
  { column: 'Cu', label: 'Copper' },
  { column: 'Mo', label: 'Molybdenum' },
  { column: 'Zn', label: 'Zinc' },
  { column: 'Pb', label: 'Lead' },
] as const

/** Rock groups by the package's `group` code. */
export const GROUPS = [
  { label: 'Overburden or casing', color: '#94a3b8' },
  { label: 'Not grouped', color: '#64748b' },
  { label: 'Sedimentary', color: '#d28e05' },
  { label: 'Volcanic', color: '#16a34a' },
  { label: 'Intrusive', color: '#db2777' },
  { label: 'Metamorphic', color: '#8b7be0' },
  { label: 'Fault or breccia', color: '#2f80e0' },
  { label: 'Vein or mineralized', color: '#dc2626' },
] as const
const NOT_GROUPED = 1

/** Bits of a hole's `flags`, a column early packages lack. */
const NO_ELEVATION = 1
const UNDERGROUND = 2
const MEASURED_AT_DEPTH = 4
const LOCAL_GRID = 8

/** The bit of a report's `work` that says it describes drilling. */
const DRILLING = 1

const numberOf = (value: string | undefined) => {
  if (value === undefined || value.trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

/** Keep the map maxima and the log on the same set of measurements. */
export function intervalOf(row: readonly string[], at: Table['at']) {
  const from = numberOf(row[at.from])
  const to = numberOf(row[at.to])
  return from !== null && from >= 0 && to !== null && to > from ? { from, to } : null
}

export function assayValue(text: string | undefined) {
  const value = numberOf(text)
  return value !== null && value >= 0 ? value : null
}

const reader = ({ at }: Table) => {
  const text = (row: string[], column: string) => row[at[column]] ?? ''
  return { text, number: (row: string[], column: string) => numberOf(text(row, column)) }
}

const NO_HOLE = {
  hasLog: false,
  hasAssay: false,
  azimuth: null,
  dip: null,
  elevation: null,
  underground: false,
  localAzimuth: false,
  bends: false,
  files: 0,
}

export function readSites(data: DrillholePackage): Site[] {
  const reports = data.table('reports')
  const collars = data.table('collars')
  const coal = data.table('coal')
  const report = reader(reports)
  const collar = reader(collars)
  const bore = reader(coal)
  const properties = new Map(reports.rows.map((row) => [report.text(row, 'ar'), report.text(row, 'name')]))
  const sites: Site[] = []
  const add = (site: Omit<Site, 'lon' | 'lat'>, lon: number | null, lat: number | null) => {
    if (lon !== null && lat !== null) sites.push({ ...site, lon, lat })
  }
  for (const row of collars.rows) {
    const number = collar.text(row, 'ar')
    const easting = collar.number(row, 'easting')
    const northing = collar.number(row, 'northing')
    const zone = collar.text(row, 'zone').trim().toUpperCase()
    const datum = collar.text(row, 'datum').trim().toUpperCase()
    const grid =
      easting !== null &&
      northing !== null &&
      easting >= 100000 &&
      easting < 1000000 &&
      northing >= 0 &&
      northing <= 10000000 &&
      /^(?:[1-9]|[1-5][0-9]|60)[NS]$/.test(zone) &&
      ['NAD83', 'NAD27', 'WGS84'].includes(datum)
        ? { easting, northing, zone, datum }
        : undefined
    const flags = collar.number(row, 'flags') ?? 0
    add(
      {
        id: `h${collar.text(row, 'id')}`,
        view: 'holes',
        name: collar.text(row, 'name'),
        property: properties.get(number) || `Report ${number}`,
        year: numberOf(collar.text(row, 'date').slice(0, 4)),
        length: collar.number(row, 'len'),
        report: number,
        grid,
        source: reportPage(number, collar.text(row, 'source')),
        position: collar.text(row, 'position').trim() || undefined,
        excludePosition: collar.text(row, 'spatial').trim().toLowerCase() === 'exclude',
        hasLog: (collar.number(row, 'nl') ?? 0) > 0,
        hasAssay: (collar.number(row, 'na') ?? 0) > 0,
        azimuth: collar.number(row, 'az'),
        dip: collar.number(row, 'dip'),
        elevation: flags & NO_ELEVATION ? null : collar.number(row, 'elev'),
        underground: (flags & UNDERGROUND) > 0,
        localAzimuth: (flags & LOCAL_GRID) > 0,
        bends: (flags & MEASURED_AT_DEPTH) > 0,
        files: 0,
      },
      collar.number(row, 'lon'),
      collar.number(row, 'lat'),
    )
  }
  for (const row of reports.rows) {
    if (!((report.number(row, 'work') ?? 0) & DRILLING) || report.number(row, 'holes')) continue
    const number = report.text(row, 'ar')
    add(
      {
        ...NO_HOLE,
        id: `r${number}`,
        view: 'reports',
        name: `Report ${number}`,
        property: report.text(row, 'name'),
        year: report.number(row, 'year'),
        length: null,
        report: number,
        files: report.number(row, 'files') ?? 0,
      },
      report.number(row, 'lon'),
      report.number(row, 'lat'),
    )
  }
  coal.rows.forEach((row, index) =>
    add(
      {
        ...NO_HOLE,
        id: `c${index}`,
        view: 'coal',
        name: bore.text(row, 'name'),
        property: bore.text(row, 'prop'),
        year: bore.number(row, 'year'),
        length: bore.number(row, 'depth'),
        report: bore.text(row, 'rpt'),
      },
      bore.number(row, 'lon'),
      bore.number(row, 'lat'),
    ),
  )
  return sites
}

/** The geology log and assays of one digitized hole. */
export function readHole(data: DrillholePackage, site: Site): HoleData {
  if (site.view !== 'holes') return { log: [], assays: [] }
  const id = site.id.slice(1)
  const part = partOf(site.report)
  const logs = data.table(`logs-${part}`)
  const assays = data.table(`assays-${part}`)
  const log = reader(logs)
  const withEvidence = [
    'tag',
    'source',
    'certificate',
    'check',
    'recovery',
    'intersection',
    ...METALS.flatMap((x) => ['limit' + x.column, 'certificate' + x.column]),
  ].some((key) => Object.hasOwn(assays.at, key))
  let invalidDepths = 0
  let invalidGrades = 0
  const intervals = <T>(table: Table, read: (row: string[]) => T) =>
    table.rows
      .filter((row) => row[table.at.id] === id)
      .flatMap((row) => {
        const span = intervalOf(row, table.at)
        if (!span) {
          invalidDepths++
          return []
        }
        return [{ ...span, ...read(row) }]
      })
  return {
    log: intervals(logs, (row) => {
      const group = log.number(row, 'group') ?? NOT_GROUPED
      const source = reportPage(site.report, log.text(row, 'source'))
      return {
        ...(source ? { source } : {}),
        group: group in GROUPS ? group : NOT_GROUPED,
        unit: log.text(row, 'unit'),
      }
    }),
    assays: intervals(assays, (row) => {
      const values = METALS.map(({ column }) => {
        const text = row[assays.at[column]]
        const value = assayValue(text)
        if (value === null && text?.trim()) invalidGrades++
        return value
      })
      return withEvidence ? { values, ...assayEvidence(site.report, row, assays.at, values, METALS) } : { values }
    }),
    invalidDepths,
    invalidGrades,
  }
}
