/** Dated cross-country conditions, shared by the trail list, map and charts. */
import type { LegendSection } from '@/lib/mapApps/legend'
import type { SkiHill } from './skiHill'
import { AGE_BANDS, type Age, type Grooming, type NordicReport } from './nordicPulse'

export const NORDIC_COLOURS = [
  { value: 'groomed', label: 'Groomed' },
  { value: 'trackset', label: 'Trackset' },
  { value: 'status', label: 'Status' },
  { value: 'difficulty', label: 'Difficulty' },
] as const
export type NordicColour = (typeof NORDIC_COLOURS)[number]['value']
export const STATUS = {
  open: { label: 'Open', color: '#008868' },
  closed: { label: 'Closed', color: '#c52637' },
  unknown: AGE_BANDS.unknown,
}

const zone = 'America/Vancouver'
const date = new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'short', day: 'numeric', year: 'numeric' })
const time = new Intl.DateTimeFormat('en-US', {
  timeZone: zone,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})
export const snapshotDate = (report: NordicReport) => date.format(new Date(report.updated))
export function groomingTime(value: string | null, report: NordicReport) {
  if (!value) return 'Unreported'
  const at = new Date(value)
  // Preserve the year on old observations so a previous season cannot look current.
  return date.format(at).slice(-4) === snapshotDate(report).slice(-4) ? time.format(at) : date.format(at)
}

export function distanceShares({ shares }: Grooming) {
  const reported = Object.values(shares).reduce((sum, value) => sum + value, 0)
  const gap = reported < 99.9 ? 100 - reported : 0
  return (Object.keys(AGE_BANDS) as Age[]).flatMap((key) => {
    const value = (shares[key] ?? 0) + (key === 'unknown' ? gap : 0)
    if (!value) return []
    const { color, label } = AGE_BANDS[key]
    const percent = value < 0.5 ? '<1%' : Math.round(value) + '%'
    return [{ key, color, value, label, percent, title: label + ' · ' + percent }]
  })
}

export function nordicLegend(report: NordicReport, colour: NordicColour): LegendSection[] {
  if (colour === 'difficulty') return []
  const bands = colour === 'status' ? STATUS : AGE_BANDS
  const title = colour === 'status' ? 'Trail status' : colour === 'trackset' ? 'Last trackset' : 'Last groomed'
  return [
    {
      title: title + ' · ' + snapshotDate(report),
      entries: Object.values(bands).map(({ label, color }) => ({ label, color, symbol: 'line' })),
    },
  ]
}

/** The supplied example contains whole-trail percentages only. Its graph uses the six connected
 * sections of Larch Loop in our own winter file. No individual section is assigned a grooming age. */
export function larchExample(hill: SkiHill): NordicReport | null {
  if (hill.id !== 'otway' || hill.season) return null
  const sections = hill.runs.filter((r) => r.name === 'Larch Loop').flatMap((r) => r.parts)
  if (!sections.length) return null
  return {
    updated: '2026-12-29T18:01:00Z',
    total: null,
    trails: [
      {
        id: 'nordic-larch-example',
        name: 'Larch Loop',
        route: false,
        distance: 1910,
        ascent: 19,
        descent: 19,
        low: 607,
        high: 617,
        start: 612,
        end: 612,
        groomed: { last: '2026-12-29T18:01:00Z', shares: { today: 70, sevenDaysAgo: 24 } },
        trackset: { last: '2026-12-17T18:44:00Z', shares: { tenDaysAgo: 92 } },
        status: 'open',
        hazard: false,
        rating: sections[0].rating,
        activities: ['nordic'],
        lit: true,
        technique: 'Skate and classic',
        dogs: null,
        parts: [],
      },
    ],
  }
}
