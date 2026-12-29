import { fmt, ignition, type FireSize, type Point, type Site } from '../model'

export type StatusReport = {
  year: number
  code: string
  status: string
  title: string
  cause: string | null
  area: number | null
  at: number[] | null
  start?: string
}
export type FireSeason = {
  year: number
  asOf: string
  reports: [
    code: string,
    at: Point | null,
    status: string,
    cause: string | null,
    area: number | null,
    title: string,
    start: string,
  ][]
}

/** The bundled file includes closed fires. Never pass it to the live-status validator. */
export function seasonReports({ year, reports }: FireSeason): StatusReport[] {
  return reports.map(([code, at, status, cause, area, title, start]) => ({
    year,
    code,
    at,
    status,
    cause,
    area,
    title,
    start,
  }))
}

const colours: Record<string, string> = {
  Out: '#8b9eae',
  'Under Control': '#71dfba',
  'Being Held': '#ffce71',
  'Out of Control': '#ff795e',
}

const fine = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 3 })
export function reportedSize(area: number | null) {
  if (area === null) return 'Area unavailable'
  if (area > 0 && area < 0.001) return '<0.001 ha'
  return (area < 10 ? fine.format(area) : fmt(area)) + ' ha'
}

export function reportSites(reports: StatusReport[], read: string): Site[] {
  return reports
    .flatMap<Site>(({ code, year, title, cause, area, at, status, start }) =>
      at
        ? [
            {
              id: year + '-' + code,
              name: title,
              at: [at[0], at[1]],
              group: status,
              tint: colours[status] ?? '#bbc6d7',
              reading: reportedSize(area),
              value: area ?? '',
              radius: Math.min(14, (status === 'Out' ? 2.5 : 5) + Math.sqrt(area ?? 0) / 60),
              details: [
                ['Fire number', code],
                ['Fire year', year],
                ['Status', status],
                ['Reported cause', cause],
                ['Ignition', start ? ignition(start, year) : null],
                ['BCWS', read],
              ],
            },
          ]
        : [],
    )
    .sort((a, b) => (b.value === '' ? -1 : Number(b.value)) - (a.value === '' ? -1 : Number(a.value)))
}

/** Count reports before excluding rows without a usable location. */
export function seasonTotals(reports: StatusReport[], omitted: string[]) {
  let sum: number | null = null
  let count = 0,
    unlocated = 0,
    missing = 0,
    open = 0,
    small = 0
  for (const { area, status, at } of reports) {
    if (omitted.includes(status)) continue
    count++
    if (!at) unlocated++
    if (status !== 'Out') open++
    if (area === null) {
      missing++
      continue
    }
    if (area < 10) small++
    sum = (sum ?? 0) + area
  }
  const total = sum === null ? 'Area unavailable' : reportedSize(sum < 10 ? sum : Math.round(sum)) + ' reported'
  const heading = count ? fmt(count) + (count === 1 ? ' fire · ' : ' fires · ') + total : 'No matching fires'
  return { count, open, small, sum, missing, unlocated, heading }
}

/** Every base record has at least 100 ha. Supplements span [10, 100) only. */
export function includeSmaller<T>(base: T[] | null, extra: T[] | null, size: FireSize, area: (row: T) => number) {
  if (!base || !extra || size === '100') return base
  return base.concat(size === '10' ? extra : extra.filter((row) => area(row) > 10))
}
