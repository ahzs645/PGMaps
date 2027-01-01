import { fitCampus, original } from '../alignment'
import { storeys } from '../campusMarks'
import type { CampusStats } from '../campusStatsTypes'
import type { XY } from '../indoorLevels'
import { venueFrame, venueOf } from '../mapFloors'

export const sectorDegrees = 15
const axisCount = 180 / sectorDegrees
const gridCount = axisCount / 2

/** Opposite directions describe one line. A bend contributes length to each of its bearings. */
export function directionPlan(lines: readonly (readonly XY[])[], rotation: number) {
  const axes = Array.from({ length: axisCount }, (_, i) => ({
    bearing: i * sectorDegrees,
    metres: 0,
    path: '',
  }))
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity,
    total = 0
  const c = Math.cos(rotation),
    s = Math.sin(rotation)
  for (const line of lines) {
    let previous: XY | undefined
    for (const [u, v] of line) {
      const x = c * u - s * v,
        y = s * u + c * v
      if (!Number.isFinite(x + y)) {
        previous = undefined
        continue
      }
      if (previous) {
        const [a, b] = previous
        const length = Math.hypot(x - a, y - b)
        if (!length) continue
        // Always read eastward so reversing a line on a bin boundary gives the same bearing.
        const [east, north] = x < a ? [a - x, y - b] : [x - a, b - y]
        const angle = (Math.atan2(east, north) * 180) / Math.PI
        const axis = axes[Math.round(angle / sectorDegrees) % axisCount]
        axis.metres += length
        total += length
        axis.path += 'M' + a.toFixed(2) + ',' + b.toFixed(2) + 'L' + x.toFixed(2) + ',' + y.toFixed(2)
        left = Math.min(left, a, x)
        right = Math.max(right, a, x)
        top = Math.min(top, b, y)
        bottom = Math.max(bottom, b, y)
      }
      previous = [x, y]
    }
  }
  if (!total) return undefined
  const pad = Math.max(right - left, bottom - top) * 0.035
  return { axes, total, viewBox: [left - pad, top - pad, right - left + 2 * pad, bottom - top + 2 * pad].join(' ') }
}

/** Use the campus map's north, even for drawings with a different origin and rotation. Keep plan
 * metres for the lengths: the map's projection and a change of height must not stretch them. */
export function hallDirections({ levelLinks }: Pick<CampusStats, 'levelLinks'>) {
  if (!levelLinks) return []
  const fit = fitCampus(original)
  const grids = Array.from({ length: gridCount }, (_, i) => ({ bearing: i * sectorDegrees, metres: 0 }))
  const floors = storeys.flatMap((storey) => {
    const frame = venueFrame(venueOf(storey), fit)
    const [x, y] = frame.put(0, 0, 0)
    const [east, south] = frame.put(1, 0, 0)
    const plan = directionPlan(levelLinks(storey), Math.atan2(south - y, east - x))
    if (!plan) return []
    plan.axes.forEach((axis, i) => (grids[i % gridCount].metres += axis.metres))
    return [{ storey, ...plan }]
  })
  // Fix colours to the two most common perpendicular pairs campus-wide.
  const main = grids.sort((a, b) => b.metres - a.metres).slice(0, 2)
  const gap = Math.abs(main[0].bearing - main[1].bearing)
  const separation = Math.min(gap, 90 - gap)
  return floors.map((floor) => {
    const groups = [
      ...main.map(({ bearing }) => ({ label: bearing + '° and ' + (bearing + 90) + '°', metres: 0 })),
      { label: 'Other angles', metres: 0 },
    ]
    const axes = floor.axes.map((axis) => {
      const i = main.findIndex((grid) => grid.bearing === axis.bearing % 90)
      const group = i < 0 ? 2 : i
      groups[group].metres += axis.metres
      return { ...axis, group }
    })
    return { ...floor, axes, groups, separation }
  })
}
