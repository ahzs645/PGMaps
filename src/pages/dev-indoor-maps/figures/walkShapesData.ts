import type { AnalysisFigure, XYChart } from '@/lib/reportFigure'
import { distanceText } from '@/lib/routeTools/indoorTiming'
import type { FigureTarget } from '../campusStatsLink'
import type { CampusStats, StatProfile } from '../campusStatsTypes'
import { metresText, placeName, roomNumber, type Reached } from '../campusStatsView'
import type { FloorLine, XY } from '../indoorLevels'
import { turnsAlong } from '../tripShape'

export const turnColour = '#d66a1c'

// The same ranks as the overview, plus an example from the shorter walks.
const ranks = [
  [0.25, 'Near 25th percentile'],
  [0.5, 'Near median'],
  [0.9, 'Near 90th percentile'],
  [1, 'Longest'],
] as const

/** Among walks equal to the nearest tenth, keep the pair with the largest difference in endpoint span. */
function matchedWalks(rows: readonly Reached[]) {
  type Candidate = { row: Reached; span: number }
  const groups = new Map<string, { short: Candidate; long: Candidate }>()
  let difference = 0
  let pair: Reached[] = []
  for (const row of rows) {
    const { floors, room, nearest, straightMetres: span } = row
    if (floors !== 0 || room.storey !== nearest?.storey || span === undefined || !Number.isFinite(span)) continue
    const key = row.metres.toFixed(1)
    const candidate = { row, span }
    const group = groups.get(key)
    if (!group) {
      groups.set(key, { short: candidate, long: candidate })
      continue
    }
    if (span < group.short.span) group.short = candidate
    if (span > group.long.span) group.long = candidate
    const gap = group.long.span - group.short.span
    if (gap > difference) {
      difference = gap
      pair = [group.long.row, group.short.row]
    }
  }
  return pair.map((row) => ({ row, label: '' }))
}

/** Only the selected examples need paths. The map uses the same nearest lookup. */
export function walkExamples(
  stats: Pick<CampusStats, 'nearest'>,
  longestFirst: readonly Reached[],
  target: FigureTarget,
  profile: StatProfile,
  matched = false,
) {
  if (!longestFirst.length) return []
  const last = longestFirst.length - 1
  // Pick the actual room nearest each interpolated rank. In a small group two ranks can pick the same room.
  const samples = matched
    ? matchedWalks(longestFirst)
    : [...new Map(ranks.map(([rank, label]) => [last - Math.round(last * rank), label]))].map(([i, label]) => ({
        row: longestFirst[i],
        label,
      }))
  const drawings = samples.flatMap(({ row, label }) => {
    const { room, metres, straightMetres } = row
    const walk = stats.nearest(room, target, profile, 1)?.[0]
    if (!walk || walk.metres !== metres) return []
    const frame = walkFrame(walk.line)
    if (!frame || (matched && (walk.floors || walk.line.length !== 1))) return []
    const turns = matched ? turnsAlong(walk.line[0].points).map(({ at }) => walk.line[0].points[at]) : undefined
    return [
      {
        room,
        walk,
        frame,
        name: roomNumber(room) ?? placeName(room),
        straightMetres,
        turns,
        label: turns ? turns.length + (turns.length === 1 ? ' turn' : ' turns') : label,
      },
    ]
  })
  return matched && drawings.length !== 2 ? [] : drawings
}

/** Portable GraphKit plans. Keep metre offsets, equal units on both axes and a separate trace per floor. */
export function walkFigure(
  examples: ReturnType<typeof walkExamples>,
  metresAcross: number,
  title: string,
  description: string,
): AnalysisFigure {
  const w = (112 / 200) * metresAcross
  const h = (82 / 200) * metresAcross
  return {
    kind: 'grid',
    version: 1,
    columns: Math.min(2, examples.length),
    shareX: 'all',
    shareY: 'all',
    axisTitles: 'outer',
    legend: 'bottom',
    publication: { widthMm: 180, showTitle: true },
    options: { title, description },
    panels: examples.map(({ room, name, walk, frame, label, turns }) => {
      const offset = ([x, z]: number[]): XY => [x - frame.x, z - frame.z]
      const marker = { draw: 'points', color: '#222222', dash: '', markerSizePt: 5 } as const
      const figure: XYChart = {
        kind: 'xy',
        version: 1,
        publication: { aspect: { mode: 'units', ratio: 1 }, grid: 'major', frame: 'box' },
        options: {
          view: 'line',
          width: 480,
          height: 355,
          legend: 'bottom',
          xLabel: 'Across the plan (m)',
          yLabel: 'Down the plan (m)',
          xMin: -w,
          xMax: w,
          yMin: -h,
          yMax: h,
          yReverse: true,
        },
        series: [
          ...(turns
            ? [
                {
                  name: 'Straight line',
                  color: '#777777',
                  dash: '4 4',
                  points: [offset(frame.start), offset(frame.end)],
                },
              ]
            : []),
          ...walk.line.map(({ storey, points }) => ({
            name: turns ? 'Walk' : storey === room.storey ? 'Starting floor' : 'Other floor',
            color: '#14786d',
            lineWidthPt: 1.5,
            dash: storey === room.storey ? '' : '4 3',
            points: points.map(offset),
          })),
          { ...marker, name: 'Start', marker: 'circle', points: [offset(frame.start)] },
          { ...marker, name: 'Destination', marker: 'square', points: [offset(frame.end)] },
          ...(turns?.length
            ? [
                {
                  ...marker,
                  name: 'Turn',
                  color: turnColour,
                  marker: 'circle' as const,
                  markerSizePt: 3.5,
                  points: turns.map(offset),
                },
              ]
            : []),
        ],
      }
      const change = walk.unconfirmedLift ? 'Unconfirmed lift' : walk.lifts ? 'Lift' : walk.floors ? 'Stairs' : ''
      const distance = turns ? distanceText(walk.metres) : metresText(walk.metres)
      return { title: [label, name, distance, change].filter(Boolean).join(' · '), figure }
    }),
  }
}

/** Fit an unrotated plan in 200 × 140 units. The caller can use the widest frame for every walk. */
export function walkFrame(line: readonly FloorLine[]) {
  const points = line.flatMap((leg) => leg.points)
  if (points.length < 2) return
  const xs = points.map(([x]) => x)
  const zs = points.map(([, z]) => z)
  const left = Math.min(...xs)
  const top = Math.min(...zs)
  const right = Math.max(...xs)
  const bottom = Math.max(...zs)
  const metresAcross = Math.max(right - left, (bottom - top) / 0.7, 1)
  if (!Number.isFinite(metresAcross)) return
  return {
    x: (left + right) / 2,
    z: (top + bottom) / 2,
    metresAcross,
    start: points[0],
    end: points[points.length - 1],
  }
}
