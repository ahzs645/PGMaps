import { arcFeatures } from './transport'
import { DAY, latest, text, timestamp, utc, type HazardFeed, type HazardRecord } from './records'

const CHART = 'https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/natl_fcst_wx_chart/MapServer'

/** The WPC chart gives a date (sometimes “Morning”), not an hourly analysis.
 * The UTC day controls the chart selection. Preserve the original label in the card. */
export function chartDay(label: string) {
  const match = label.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\s+(\d{4})\b/i)
  return match ? timestamp(`${match[1]} ${match[2]}, ${match[3]} 00:00:00 GMT`) : undefined
}

export async function fronts(signal: AbortSignal): Promise<HazardFeed> {
  const pages = await Promise.allSettled([2, 14, 26].map((id) => arcFeatures(`${CHART}/${id}`, signal)))
  if (pages.every((page) => page.status === 'rejected')) throw new Error('WPC unavailable')
  const records: HazardRecord[] = []
  const issues: number[] = []
  for (const page of pages) {
    if (page.status === 'rejected') continue
    for (const { geometry, properties: p } of page.value.items) {
      if (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString') continue
      const title = text(p.feat).replace(/\s+Valid$/i, '')
      const subtitle = text(p.popupconte)
      const from = chartDay(subtitle)
      if (!title || from === undefined) continue
      const issued = timestamp(p.idp_filedate)
      if (issued !== undefined) issues.push(issued)
      const cold = /cold/i.test(title),
        warm = /warm/i.test(title),
        stationary = /stationary/i.test(title),
        trough = /trough/i.test(title)
      records.push({
        geometry,
        title,
        subtitle,
        from,
        until: from + DAY,
        label: title,
        color: cold || stationary ? '#5bb8ff' : warm ? '#ff667b' : trough ? '#e6a56a' : '#d28dff',
        line: stationary ? 'stationary' : trough ? 'dashed' : undefined,
        rows: [['Product time', utc(issued)]],
        note: 'Daily forecast chart. Line direction does not indicate motion.',
      })
    }
  }
  return {
    records,
    source: 'NOAA WPC',
    asOf: latest(issues, Date.now()),
    partial: pages.some((p) => p.status === 'rejected' || p.value.partial),
  }
}
