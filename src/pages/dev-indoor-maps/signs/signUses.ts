/** Every sign of the campus with its design: the marks outdoors, those on buildings and those in the halls. No DOM. */
import type { CampusMark } from '../campusMarks'
import type { Hall } from '../hallFrames'
import { venueOf, type Storey } from '../mapFloors'
import { toPlan, type OutsideGroup } from '../outside'
import type { Spot as WalkSpot } from '../walk/address'
import { metres, placeOf } from '../walk/outdoors'
import { campusSpot } from '../walk/venueFrames'

export interface SignUse {
  /** The mark's id, or the group or hall and the number of the part. */
  key: string
  design: string
  name: string
  where: 'Outdoors' | 'On a building' | 'Indoors'
  /** The building or the hall it belongs to. */
  of?: string
  /** What it says of its own. */
  says?: readonly string[]
  /** In front of it, looking at it. Unless nobody knows which way it faces. */
  stand?: WalkSpot
}
/** How far off somebody looks at a sign, in metres. */
const BACK = { Outdoors: 3.5, 'On a building': 6, Indoors: 3 }
const degrees = ([east, south]: readonly number[]) => ((Math.atan2(-east, south) * 180) / Math.PI + 360) % 360
function standAt(at: readonly number[], front: readonly number[], back: number): WalkSpot {
  const long = Math.hypot(front[0], front[1])
  const way = [front[0] / long, front[1] / long]
  const [lng, lat] = placeOf(at[0] + way[0] * back, at[1] + way[1] * back)
  return { lng, lat, bearing: degrees(way) }
}

const ofMarks = (marks: readonly CampusMark[]) =>
  marks.flatMap(({ id, name, shape, at, faces, says, building }): SignUse[] => {
    if (!shape) return []
    const turn = ((faces ?? 0) * Math.PI) / 180
    return [
      {
        key: id,
        design: shape,
        name,
        where: 'Outdoors',
        of: building,
        says: says?.split('\n'),
        stand:
          faces === undefined
            ? undefined
            : standAt(metres.at(at as [number, number]), [Math.sin(turn), -Math.cos(turn)], BACK.Outdoors),
      },
    ]
  })
const ofBuildings = (groups: readonly OutsideGroup[]) =>
  groups.flatMap((group) =>
    group.parts.flatMap((part, i): SignUse[] => {
      if (part.shape !== 'sign') return []
      const [dt, du] = part.right
      const venue = group.on === 'site' ? 'main' : group.on
      const place = (spot: readonly number[]) => campusSpot(venue, toPlan(group, spot))
      const at = place(part.spot)
      const ahead = place([part.spot[0] + du, part.spot[1] - dt])
      return [
        {
          key: `${group.id} ${i}`,
          design: part.design,
          name: part.what,
          where: 'On a building',
          of: group.name,
          stand: standAt(at, [ahead[0] - at[0], ahead[1] - at[1]], BACK['On a building']),
        },
      ]
    }),
  )
const ofHalls = (halls: readonly Hall[]) =>
  halls.flatMap((hall) =>
    hall.parts.flatMap((part, i): SignUse[] => {
      if (part.shape !== 'sign') return []
      const floor = (part.walk?.[0] ?? part.floors?.[0] ?? Object.keys(hall.floors)[0]) as Storey
      const [[a, b], [c, d], [x, z]] = [hall.along, hall.across, hall.origin]
      const place = ([t, u]: readonly number[]) => campusSpot(venueOf(floor), [x + t * a + u * c, z + t * b + u * d])
      const at = place(part.spot)
      const [dt, du] = part.right
      const side = a * d - b * c > 0 ? 1 : -1
      const ahead = place([part.spot[0] - side * du, part.spot[1] + side * dt])
      return [
        {
          key: `${hall.id} ${i}`,
          design: part.design,
          name: part.what,
          where: 'Indoors',
          of: hall.name,
          stand: { ...standAt(at, [ahead[0] - at[0], ahead[1] - at[1]], BACK.Indoors), floor },
        },
      ]
    }),
  )
export const signUses = (marks: readonly CampusMark[], groups: readonly OutsideGroup[], halls: readonly Hall[]) => [
  ...ofMarks(marks),
  ...ofBuildings(groups),
  ...ofHalls(halls),
]
