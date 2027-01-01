import { METRES_PER_MILE } from '@/lib/activity/trackStats'
import { sampleAlong } from '@/lib/routeTools/geometry'
import { clamp, filmAt, legs, locate, type Location } from './route'

/** The mileage of the reconstructed riding line. Skip visits between
 * which the film cuts or the truck carries the mowers. No new paths. */
function ridingSections() {
  let distance = 0
  return legs.flatMap(({ transfer, metres }, index) => {
    if (transfer || metres < 1) return []
    const start = distance
    distance += metres
    return [{ index, start, end: distance, metres }]
  })
}
const sections = ridingSections()
export const rideLength = sections[sections.length - 1].end
export const miles = (metres: number) => Math.round(metres / METRES_PER_MILE) + ' mi'

export function distanceOnRide({ index, fraction }: Pick<Location, 'index' | 'fraction'>) {
  const section = sections.find((s) => s.index >= index)
  if (!section) return rideLength
  return section.start + (section.index === index ? section.metres * clamp(fraction) : 0)
}

/** A point on a map-only leg seeks to the corresponding cut. Keep
 * the distance cursor on the mapped line while exploring the gap. */
export function placeOnRide(distance: number) {
  const value = clamp(distance, 0, rideLength)
  const section = sections.find((s) => s.end >= value) ?? sections[sections.length - 1]
  const f = clamp((value - section.start) / section.metres)
  const loc = locate(section.index, f)
  return { loc, time: filmAt(section.index, f) }
}

export function profileForRide(at: (lng: number, lat: number) => number) {
  return sections
    .flatMap(({ index, start, end }) => {
      const { points, distances } = sampleAlong(legs[index].points, 500)
      return points.map(([lng, lat], i) => ({
        x: i === points.length - 1 ? end : start + distances[i],
        y: at(lng, lat),
      }))
    })
    .filter(({ x, y }, i, all) => !i || x !== all[i - 1].x || y !== all[i - 1].y)
}
