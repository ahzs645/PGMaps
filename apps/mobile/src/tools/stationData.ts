import { parseCsvRows } from '@/lib/parseCsv'
import type { Place } from '@/lib/mapApps/places'
import type { Reading } from '@/lib/mapApps/insights'
import type { Reader } from '../maps/source'

export type Hours = Map<string, number>
export function hourlyValues(csv: string): Hours {
  const [head, ...rows] = parseCsvRows(csv)
  const headers = head?.map((h) => h.trim().toLowerCase()) ?? []
  const pst = headers.indexOf('date_pst')
  const date = pst >= 0 ? pst : headers.indexOf('date'),
    value = headers.indexOf('pm25')
  const data: Hours = new Map()
  for (const row of rows) {
    const v = row[value]?.trim()
    const stamp = row[date]?.trim()
    if (pst >= 0) {
      // The B.C. archive's DATE_PST is fixed UTC minus eight, even in summer.
      if (v && Number.isFinite(Number(v)) && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(stamp)) {
        const t = Date.parse(stamp.replace(' ', 'T') + ':00-08:00')
        if (Number.isFinite(t)) data.set(new Date(t).toISOString().slice(0, 13), Number(v))
      }
      continue
    }
    if (!v || !Number.isFinite(Number(v)) || !/^\d{12}$/.test(stamp)) continue
    const key = stamp.slice(0, 4) + '-' + stamp.slice(4, 6) + '-' + stamp.slice(6, 8) + 'T' + stamp.slice(8, 10)
    if (Number.isFinite(Date.parse(key + ':00:00Z'))) data.set(key, Number(v))
  }
  return data
}
export function stationPath(p: Place) {
  const site = p.facts?.station
  if (!site || !/^[a-zA-Z0-9_-]+$/.test(site.id)) return
  if (site.network === 'BC ENV')
    return 'https://www.env.gov.bc.ca/epd/bcairquality/aqo/csv/Hourly_Raw_Air_Data/Station/' + site.id + '.csv'
  const prefix =
    site.network === 'FEM'
      ? 'agency/'
      : site.network === 'PA'
        ? 'purpleair/sensor_'
        : site.network === 'EGG'
          ? 'aqegg/sensor_'
          : null
  if (prefix) return 'https://aqmap.ca/aqmap/data/plotting/' + prefix + site.id + '_recent_hourly.csv'
}
export async function history(r: Reader, p: Place) {
  const url = stationPath(p)
  if (!url) throw Error('No hourly archive for this station.')
  const data = hourlyValues(await (await r.get(url)).text())
  if (!data.size) throw Error('No hourly PM2.5 observations available for ' + p.title + '.')
  return data
}
export function windowed(a: Hours, b: Hours | undefined, days: number) {
  const last = [...a.keys(), ...(b?.keys() ?? [])].sort().at(-1)!
  // Both archives now use the same UTC hour keys.
  const end = Date.parse(last + ':00:00Z')
  const dates = Array.from({ length: days || 24 }, (_, i) =>
    new Date(end - ((days || 24) - i - 1) * (days ? 24 : 1) * 3600000).toISOString().slice(0, days ? 10 : 13),
  )
  function series(data: Hours): Reading[] {
    return dates.map((d) => {
      if (!days) return data.get(d) ?? null
      let total = 0,
        n = 0
      for (let i = 0; i < 24; i++) {
        const v = data.get(d + 'T' + String(i).padStart(2, '0'))
        if (v !== undefined) {
          n++
          total += v
        }
      }
      return n ? total / n : null
    })
  }
  return { first: series(a), second: b && series(b), dates: dates.map((d) => (days ? d : d.replace('T', ' ') + ':00')) }
}
