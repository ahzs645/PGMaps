import type { SkiMapId } from './skiDestinations'

/** Dated readings of the public operator pages. Never substitute mapped features for an operating count.
 * Append a new observation by hand, retaining one reading per local calendar day. */
export interface SnowReport {
  date: string
  new24Cm: number | null
  baseCm: number | null
  seasonCm: number | null
  surface: string | null
  liftsOpen: number | null
  trailsOpen: number | null
  operationsNote?: string
}

interface Operator {
  reportUrl: string
  operationsUrl: string
  historyUrl?: string
  seasons?: Record<string, number>
  reports: readonly SnowReport[]
}

const resort = 'https://www.revelstokemountainresort.com/mountain/conditions/'
export const operators: Record<SkiMapId, Operator> = {
  otway: {
    reportUrl: 'https://caledonianordic.com/trails-facilities/trails/winter-trails/',
    operationsUrl: 'https://nordic-pulse.com/ski-areas/CA/BC/Caledonia-Nordic',
    reports: [],
  },
  revelstoke: {
    reportUrl: resort + 'snow-report/',
    operationsUrl: resort + 'lifts-grooming/',
    historyUrl: resort + 'historical-snowfall-tracker/',
    // Final non-missing cumulative reading of each of the last three completed winters.
    seasons: { '2023/24': 768, '2024/25': 1100, '2025/26': 1179 },
    reports: [
      {
        date: '2026-12-27',
        new24Cm: 10,
        baseCm: 151,
        seasonCm: 398,
        surface: 'Storm snow',
        liftsOpen: null,
        trailsOpen: null,
        operationsNote: 'The operator listed the Stoke, Stellar and Ripper chairs as open at 01:13 PT.',
      },
    ],
  },
  hart: {
    reportUrl: 'https://www.hartskihill.com/',
    operationsUrl: 'https://www.hartskihill.com/hours.html',
    reports: [],
  },
  troll: {
    reportUrl: 'https://www.trollresort.com/',
    operationsUrl: 'https://www.trollresort.com/',
    reports: [
      { date: '2026-12-26', new24Cm: 0, baseCm: 27, seasonCm: 47, surface: 'Marginal', liftsOpen: 3, trailsOpen: null },
    ],
  },
}
