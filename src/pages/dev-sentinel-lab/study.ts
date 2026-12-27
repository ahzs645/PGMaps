import config from './study.json'

export const site = config
export const utm = String(site.epsg % 100) + 'N'

/** Earth Search item ids contain the UTC acquisition date. Use full dates for same-year comparisons. */
export function observationDates(first: string, second: string) {
  const dates = [first, second].map((item) => item.split('_')[2])
  const sameYear = dates[0].slice(0, 4) === dates[1].slice(0, 4)
  return dates.map((stamp) => {
    const year = stamp.slice(0, 4)
    const month = stamp.slice(4, 6)
    const day = stamp.slice(6, 8)
    const iso = [year, month, day].join('-')
    const time = new Date(iso + 'T00:00:00Z')
    const label = Number(day) + ' ' + time.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }) + ' ' + year
    return { year, iso, label, value: sameYear ? stamp : year }
  })
}
export const [earlier, later] = observationDates(site.before, site.after)
export const credit =
  'Contains modified Copernicus Sentinel data ' + [...new Set([earlier.year, later.year])].join(', ')
