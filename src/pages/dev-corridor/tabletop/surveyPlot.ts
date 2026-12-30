import { differenceAreas, type Layer } from '@/lib/sectionLayout'
import type { NodeXY, Profile } from './catalogue'
import { surveyAt, surveySection, type SurveyPair } from './surveys/pair'

export const hillPath: [NodeXY, NodeXY] = [
  [6, 115],
  [18, 115],
]
export const surveyLineKey = (key: string | null) =>
  key === 'long' || (key && /^line(?:-\d{1,3}){4}$/.test(key)) ? key : ''

/** Decode only paired grid nodes. Do not clamp an out-of-range request to a different location. */
export function pairedTransect(pair: SurveyPair, key: string) {
  let path: [NodeXY, NodeXY] = key === 'long' ? pair.path : hillPath
  if (key.startsWith('line-') && surveyLineKey(key)) {
    const [x, y, u, v] = key.slice(5).split('-').map(Number)
    const candidate: [NodeXY, NodeXY] = [
      [x, y],
      [u, v],
    ]
    if (!candidate.every((p) => surveyAt(pair, p))) return null
    path = candidate
  }
  const profiles = surveySection(pair, path)
  return profiles && { path, ...profiles }
}

export type SurveyLine = NonNullable<ReturnType<typeof pairedTransect>>
/** A chart gap hides the pin. Leaving the chart restores the last valid surface tap. */
export type SurveyCursor = NodeXY | 'gap' | undefined
export function surveyMarker(cursor: SurveyCursor, pin: NodeXY | null) {
  return cursor === 'gap' ? undefined : (cursor ?? pin ?? undefined)
}
export const olderColour = '#ffbf72'
export const newerColour = '#73e7de'

type Pair = { older: Profile; newer: Profile }

/** The profiles use the same mesh and stations. GraphKit leaves a gap whenever either date lacks support. */
export function comparisonPlot({ older, newer }: Pair, delta: boolean) {
  const stations = newer.points.map(({ x, y, at }, i) => {
    const before = older.points[i]
    if (before.x !== x) throw Error('The survey stations do not align.')
    return { x, at, a: y, b: before.y, y: y === null || before.y === null ? null : y - before.y }
  })
  const layers: Layer[] = []
  let low = Math.min(older.low, newer.low)
  let high = Math.max(older.high, newer.high)
  if (delta) {
    const range = stations.reduce((max, p) => Math.max(Math.abs(p.y ?? 0), max), 0.2)
    high = range
    low = -range
    layers.push(
      {
        kind: 'line',
        color: '#a9bbc5',
        dash: [3, 3],
        points: [
          { x: 0, y: 0 },
          { x: newer.length, y: 0 },
        ],
      },
      { kind: 'line', name: '2025 minus 2021', color: newerColour, print: '#12675e', points: stations, size: 1.8 },
    )
  } else {
    const { above, below } = differenceAreas(stations)
    layers.push(
      { kind: 'area', color: newerColour, opacity: 0.16, points: above },
      { kind: 'area', color: olderColour, opacity: 0.16, points: below },
      { kind: 'line', name: '2025', color: newerColour, print: '#12675e', points: newer.points, size: 1.8 },
      {
        kind: 'line',
        name: '2021',
        color: olderColour,
        print: '#994309',
        points: older.points,
        dash: [5, 3],
        size: 1.8,
      },
    )
  }
  const pad = Math.max(0.12, (high - low) * 0.12)
  return { stations, layers, low: low - pad, high: high + pad }
}
