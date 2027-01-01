import type { MultiLineString } from 'geojson'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { MONTH_SHORT_NAMES } from '@/lib/format'

/** NOAA CPC regions. Use a continuous Pacific longitude span when framing Niño 4. */
export const REGIONS = {
  '1+2': { key: 'Nino_1p2', bounds: [-90, -10, -80, 0], extent: '90–80°W · 10°S–0°' },
  '3': { key: 'Nino_3', bounds: [-150, -5, -90, 5], extent: '150–90°W · 5°S–5°N' },
  '3.4': { key: 'Nino_3.4', bounds: [-170, -5, -120, 5], extent: '170–120°W · 5°S–5°N' },
  '4': { key: 'Nino_4', bounds: [-200, -5, -150, 5], extent: '160°E–150°W · 5°S–5°N' },
} as const

export type Region = keyof typeof REGIONS
export type Index = 'anom' | 'sst' | 'oni' | 'roni'
export type OceanOptions = { enabled: boolean; region: Region; index: Index }
export const DEFAULT_OCEAN: OceanOptions = { enabled: false, region: '3.4', index: 'anom' }

export function outline(region: Region): MultiLineString {
  const [w, s, e, n] = REGIONS[region].bounds
  // Keep the two halves of the dateline crossing open to avoid a false edge at 180°.
  const coordinates =
    w < -180
      ? [
          [
            [180, s],
            [w + 360, s],
            [w + 360, n],
            [180, n],
          ],
          [
            [-180, s],
            [e, s],
            [e, n],
            [-180, n],
          ],
        ]
      : [
          [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
          ],
        ]
  return { type: 'MultiLineString', coordinates }
}

export const NOAA = 'https://www.ncei.noaa.gov/access/monitoring/enso'
export const seasonal = (index: Index) => index === 'oni' || index === 'roni'

export function indexUrl(region: Region, index: Index) {
  if (seasonal(index)) return `${NOAA}/${index}/zingchart-config.js?chartId=${index}Ts`
  return `${NOAA}/nino_sst/zingchart-config.js?chartId=ninoSstTs&region=${REGIONS[region].key}&dataType=${index}`
}

export type Reading = { label: string; centerMonth: string; value: number | null }

const seasons = ['DJF', 'JFM', 'FMA', 'MAM', 'AMJ', 'MJJ', 'JJA', 'JAS', 'ASO', 'SON', 'OND', 'NDJ']

function periodInfo(label: unknown, index: Index) {
  if (typeof label !== 'string' || !/^[A-Za-z]{3} \d{4}$/.test(label)) throw Error('Invalid period')
  const [period, year] = label.split(' ')
  const month = (seasonal(index) ? seasons : MONTH_SHORT_NAMES).indexOf(period)
  if (month < 0) throw Error('Invalid period')
  const centerMonth = year + '-' + String(month + 1).padStart(2, '0')
  if (!seasonal(index)) return { centerMonth, label }
  // The year of an overlapping three-month season belongs to its middle month.
  if (month === 0) return { centerMonth, label: `Dec ${Number(year) - 1}–Feb ${year}` }
  if (month === 11) return { centerMonth, label: `Nov ${year}–Jan ${Number(year) + 1}` }
  return { centerMonth, label: `${MONTH_SHORT_NAMES[month - 1]}–${MONTH_SHORT_NAMES[month + 1]} ${year}` }
}

/**
 * CPC's plain tables lack CORS. NCEI publishes the same series to browsers in
 * the leading JSON object of each chart. Treat the entire response as text,
 * never execute the provider's script, and verify what the numbers describe.
 */
export function readIndex(text: string, region: Region, index: Index): Reading[] {
  const raw = /^\s*var chartConfig(?:ninoSst|oni|roni)Ts\s*=\s*(\{[\s\S]*?\})\s*;/.exec(text)?.[1]
  if (!raw) throw Error('Missing NOAA series')
  const chart = JSON.parse(raw)
  const { labels } = chart.scaleX
  const { values } = chart.series[0]
  const correctIndex = seasonal(index)
    ? region === '3.4' && chart.title.text.endsWith(`(${index.toUpperCase()})`)
    : chart.title.text.startsWith(`Niño ${region} (`) &&
      chart.subtitle.text === (index === 'sst' ? 'Sea Surface Temperatures' : 'Sea Surface Temperature Anomalies')
  if (!correctIndex || !Array.isArray(labels) || !Array.isArray(values) || labels.length !== values.length)
    throw Error('Unexpected NOAA series')

  const history = labels.map((label: unknown, offset) => {
    const value: unknown = values[offset]
    return {
      ...periodInfo(label, index),
      value: typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 50 ? value : null,
    }
  })
  if (!history.slice(-24).some(({ value }) => value !== null)) throw Error('No recent NOAA data')
  return history
}

/** Export the entire source series, including any gaps, regardless of the chart window. */
export function historyCsv(readings: Reading[], region: Region, index: Index) {
  const metric = index === 'anom' ? 'SST anomaly (1991–2020)' : index.toUpperCase()
  return csvRows(
    [
      ['source', 'region', 'index', 'center_month', 'averaging_months', 'period', 'value_C'],
      ...readings.map(({ centerMonth, label, value }) => [
        'NOAA NCEI',
        'Niño ' + region,
        metric,
        centerMonth,
        seasonal(index) ? 3 : 1,
        label,
        value,
      ]),
    ],
    { bom: true },
  )
}
