/** Reflectance ratios are unitless. Clear and total count source cells, never days. */
export interface Sample {
  date: string
  id: string
  clear: number
  total: number
  ndvi: number | null
  nbr: number | null
  nbr2: number | null
}

export const years = [2021, 2022, 2023, 2024, 2025]
export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export type Cover = 'bare' | 'mixed' | 'green' | 'unknown'
export const labels: Record<Cover, string> = {
  bare: 'Possible bare soil',
  mixed: 'Uncertain cover',
  green: 'Green',
  unknown: 'Unknown',
}

// A conservative field screen, applicable only where an agricultural use is known.
// An ambiguous spectrum is different from a missing observation.
export function classify(sample?: Sample): Cover {
  if (!sample || sample.ndvi === null || sample.nbr2 === null) return 'unknown'
  if (sample.ndvi >= 0.5) return 'green'
  if (sample.ndvi >= 0 && sample.ndvi <= 0.3 && sample.nbr2 <= 0.175) return 'bare'
  return 'mixed'
}

export function monthKey(year: number, index: number) {
  return year + '-' + String(index + 1).padStart(2, '0')
}

// One acquisition per calendar month at most. An absent or masked scene leaves
// that entire month unknown. No extrapolation to the rest of the year.
export function summarize(samples: Sample[], period: number[]) {
  const byMonth = new Map(samples.map((s) => [s.date.slice(0, 7), s]))
  const days = { bare: 0, mixed: 0, green: 0, unknown: 0 }
  let usable = 0
  let green = 0
  let winterGreen = 0
  let winterUsable = 0
  for (const year of period) {
    for (let i = 0; i < 12; i++) {
      const state = classify(byMonth.get(monthKey(year, i)))
      days[state] += new Date(Date.UTC(year, i + 1, 0)).getUTCDate()
      if (state === 'unknown') continue
      usable++
      if (state === 'green') green++
      if (i === 11 || i <= 1) {
        winterUsable++
        if (state === 'green') winterGreen++
      }
    }
  }
  return { days, usable, green, winterGreen, winterUsable, greenShare: usable ? (100 * green) / usable : null }
}

// Same-season comparison. Require at least two separate June–August dates
// before displaying a summer median. Never infer the cause from the index.
export function summerNbr(samples: Sample[], year: number) {
  const values = samples
    .flatMap((s) =>
      s.date.startsWith(year + '-') && ['06', '07', '08'].includes(s.date.slice(5, 7)) && s.nbr !== null ? [s.nbr] : [],
    )
    .sort((a, b) => a - b)
  return values.length < 2
    ? null
    : (values[Math.floor(values.length / 2)] + values[Math.floor((values.length - 1) / 2)]) / 2
}
