/**
 * The BCER wells read for the map's tab, kept free of React and the DOM so the tab's state atom
 * (`state/bcer.ts`) can call it. The files are BCER Data Viewer exports (`src/lib/bcer/`).
 */
import { wellOrientation, type BcerOrientation } from '@/lib/mapApps/wellLegend'
import { DEFAULT_LOCALE, formatNumber, MONTH_SHORT_NAMES } from '@/lib/format'

export type { BcerOrientation }
export type BcerOrientationFilter = 'all' | BcerOrientation
export type BcerProductionFilter = 'all' | 'producing'

// Shape of each row in wells/search.json.gz (subset of the BCER WellSearchResult).
export interface BcerWellRecord {
  waNum: number
  wellName: string | null
  operator: string | null
  operatorAbbr: string | null
  uwiList: string[] | null
  areaCode: number | null
  areaDesc: string | null
  formCode: number | null
  formDesc: string | null
  spudMon: number | null
  rigRelMon: number | null
  firstProdMon: number | null
  orientation: string | null
  surfLat: number | null
  surfLon: number | null
  gasProd3Yr: number
  gasProd5Yr: number
}

export interface BcerDashboard {
  totalWells: number
  totalHorizontal: number
  totalVertical: number
  dataCurrentTo: string
  topAreas: Array<{ areaDesc: string; count: number }>
  topFormations: Array<{ formDesc: string; count: number }>
}

export interface BcerMeta {
  sourceAgency?: string
  sourceWebsite?: string
  dataCurrentTo?: string
  importTimestamp?: string
}

export interface BcerWellProperties {
  waNum: number
  name: string
  operator: string
  // Joined Unique Well Identifier(s); empty string when the source has none.
  uwi: string
  orientation: BcerOrientation
  area: string
  formation: string
  gas3Yr: number
  gas5Yr: number
  // Three distinct activity dates the source tracks separately ('Unknown' when absent).
  spud: string
  rigRelease: string
  firstProd: string
  // Source YYYYMM, so the table sorts first production by date rather than by month name.
  firstProdMon: number | null
  weight: number
}

export type BcerWellFeature = GeoJSON.Feature<GeoJSON.Point, BcerWellProperties>
export type BcerWellCollection = GeoJSON.FeatureCollection<GeoJSON.Point, BcerWellProperties>

export function formatYearMonth(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return 'Unknown'
  const year = Math.floor(value / 100)
  const month = value % 100
  if (year < 1800) return 'Unknown'
  if (month < 1 || month > 12) return String(year)
  return `${MONTH_SHORT_NAMES[month - 1]} ${year}`
}

export function toFeature(well: BcerWellRecord): BcerWellFeature {
  const orientation = wellOrientation(well.orientation)
  const gas5Yr = Number.isFinite(well.gasProd5Yr) ? well.gasProd5Yr : 0
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [well.surfLon as number, well.surfLat as number] },
    properties: {
      waNum: well.waNum,
      name: well.wellName?.replace(/\s+/g, ' ').trim() || `WA #${well.waNum}`,
      operator: well.operator?.trim() || 'Unknown operator',
      uwi: (well.uwiList ?? [])
        .map((uwi) => uwi.trim())
        .filter(Boolean)
        .join(', '),
      orientation,
      area: well.areaDesc?.trim() || 'Unassigned area',
      formation: well.formDesc?.trim() || 'Unassigned formation',
      gas3Yr: Number.isFinite(well.gasProd3Yr) ? well.gasProd3Yr : 0,
      gas5Yr,
      spud: formatYearMonth(well.spudMon),
      rigRelease: formatYearMonth(well.rigRelMon),
      firstProd: formatYearMonth(well.firstProdMon),
      firstProdMon: well.firstProdMon,
      // Log scale keeps a handful of very high producers from washing out the heatmap.
      weight: gas5Yr > 0 ? Math.log10(gas5Yr + 1) : 0,
    },
  }
}

/** What the tab shows once read: every well with a surface location, and the two summaries. */
export interface BcerWells {
  wells: BcerWellFeature[]
  dashboard: BcerDashboard | null
  meta: BcerMeta | null
}

/**
 * Reads the three files; the dashboard and metadata are optional, as the tab only labels with them.
 * `readJson` resolves a data path for this deploy (`fetchJson` in the browser).
 */
export async function readBcerWells(
  readJson: <T>(path: string, signal?: AbortSignal) => Promise<T>,
  base: string,
  signal?: AbortSignal,
): Promise<BcerWells> {
  const [search, dashboard, meta] = await Promise.all([
    readJson<BcerWellRecord[]>(`${base}/wells/search.json.gz`, signal),
    readJson<BcerDashboard>(`${base}/dashboard.json.gz`, signal).catch(() => null),
    readJson<BcerMeta>(`${base}/meta.json.gz`, signal).catch(() => null),
  ])
  const wells = search
    .filter(
      (well) =>
        typeof well.surfLat === 'number' &&
        typeof well.surfLon === 'number' &&
        Number.isFinite(well.surfLat) &&
        Number.isFinite(well.surfLon),
    )
    .map(toFeature)
  return { wells, dashboard, meta }
}

// One shared formatter: the table's search index formats every well's gas values.
const GAS_FORMAT = new Intl.NumberFormat(DEFAULT_LOCALE, { maximumFractionDigits: 0 })

export function formatGas(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0'
  return GAS_FORMAT.format(value)
}

export const BCER_ORIENTATION_OPTIONS: Array<{ value: BcerOrientationFilter; label: string }> = [
  { value: 'all', label: 'All wells' },
  { value: 'horizontal', label: 'Horizontal' },
  { value: 'vertical', label: 'Vertical' },
]

export const BCER_PRODUCTION_OPTIONS: Array<{ value: BcerProductionFilter; label: string }> = [
  { value: 'all', label: 'All wells' },
  { value: 'producing', label: 'Producing (5-yr gas > 0)' },
]

export type WellFacts = Pick<BcerWellProperties, 'waNum' | 'area' | 'orientation' | 'gas5Yr' | 'weight'>
export type BcerFilters = { orientation: BcerOrientationFilter; production: BcerProductionFilter; area: string }
export const allWells: BcerFilters = { orientation: 'all', production: 'all', area: 'all' }
export function matchesBcerWell(well: WellFacts, { orientation, area, production }: BcerFilters) {
  return (
    (orientation === 'all' || well.orientation === orientation) &&
    (area === 'all' || well.area === area) &&
    (production === 'all' || well.gas5Yr > 0)
  )
}
export function wellAreas(areas: Iterable<string>) {
  const counts = new Map<string, number>()
  for (const area of areas) counts.set(area, (counts.get(area) ?? 0) + 1)
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1])
  return [
    { value: 'all', label: 'All areas' },
    ...sorted.map(([area, count]) => ({ value: area, label: area + ' (' + formatNumber(count) + ')' })),
  ]
}

export function wellDetails(props: BcerWellProperties) {
  return [
    { label: 'WA number', value: String(props.waNum) },
    props.uwi ? { label: 'UWI', value: props.uwi } : false,
    { label: 'Orientation', value: props.orientation },
    { label: 'Area', value: props.area },
    { label: 'Formation', value: props.formation },
    props.spud !== 'Unknown' && { label: 'Spud', value: props.spud },
    props.rigRelease !== 'Unknown' && { label: 'Rig release', value: props.rigRelease },
    props.firstProd !== 'Unknown' && { label: 'First production', value: props.firstProd },
    { label: '3-yr gas', value: formatGas(props.gas3Yr) },
    { label: '5-yr gas', value: formatGas(props.gas5Yr) },
  ].filter((row) => typeof row === 'object')
}

export const bcerDensity = {
  intensityStops: [
    [0, 0.5],
    [6, 1.1],
    [10, 1.6],
  ],
  radiusStops: [
    [0, 5],
    [6, 16],
    [10, 28],
  ],
  opacity: 0.75,
  colorRamp: [
    [0, 'rgba(249, 115, 22, 0)'],
    [0.2, '#fdba74'],
    [0.45, '#fb923c'],
    [0.7, '#f97316'],
    [1, '#b91c1c'],
  ],
} as const
