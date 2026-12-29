import type { CampusMapData } from '@/pages/dev-indoor-maps/campusJourney'
import type { StatPoint, StatTarget } from '@/pages/dev-indoor-maps/campusStatsTypes'
import { statTargets, type CampusStats } from '@/pages/dev-indoor-maps/campusStatsTypes'
import {
  aTarget,
  cautions,
  distanceClasses,
  metresText,
  placeName,
  reached,
  roomTint,
  spreadOf,
  timeText,
  walkKind,
} from '@/pages/dev-indoor-maps/campusStatsView'
import { destinations } from '@/pages/dev-indoor-maps/facilityRoutes'
import { listedPlace } from '@/pages/dev-indoor-maps/markEnds'
import { storeyName } from '@/pages/dev-indoor-maps/mapFloors'
import type { ModelRoom } from '@/pages/dev-indoor-maps/modelNumbers'
import type { Destination, FieldMark, Level, RoomColours, WalkRow, WalksAsked } from './model'

const kinds = Object.keys(statTargets) as StatTarget[]

/** The web page's walking distances, as rows and room colours the phone can show. */
export function campusWalks(
  campus: CampusMapData,
  stats: CampusStats,
  rooms: readonly ModelRoom[],
  marks: readonly FieldMark[],
  located: (place: Destination) => Destination,
) {
  /** `floor/number`, or `mark/` and its id, as the screen names what is on show. */
  function standing(key: string): StatPoint | undefined {
    const cut = key.indexOf('/')
    const [floor, number] = [key.slice(0, cut), key.slice(cut + 1)]
    if (floor === 'mark') {
      const mark = marks.find((item) => item.id === number)
      return mark?.level && { storey: mark.level, at: mark.at }
    }
    const listed = [...stats.rooms, ...stats.others].find((r) => r.storey === floor && r.number === number)
    const at =
      listed?.at ??
      rooms.find((r) => r.floor === floor && r.number === number)?.at ??
      campus.floors.flatMap((f) => (f === floor ? (campus.directory.pick(number, f)?.local ?? []) : [])) ??
      undefined
    const facility = destinations.find((d) => d.level === floor && d.id === number)
    const point = facility?.at ?? (at?.length === 2 ? at : undefined)
    return point && { storey: floor as Level, at: [point[0], point[1]] }
  }
  return {
    /** The closest of each kind. Undefined where the place is on no floor, or off the walking network. */
    closest({ place, profile }: WalksAsked): WalkRow[] | undefined {
      const from = place && standing(place)
      if (!from) return
      const found = kinds.map((kind) => [kind, stats.nearest(from, kind, profile, 1)] as const)
      if (found.every(([, near]) => !near?.length)) return
      return found.map(([kind, near]): WalkRow => {
        const best = near?.[0]
        if (!best) return { kind, title: statTargets[kind], detail: `No ${walkKind(profile)} to ${aTarget[kind]}` }
        const way = listedPlace(campus, best.place) as Destination | undefined
        return {
          kind,
          title: statTargets[kind] + ' · ' + metresText(best.metres) + ' · ' + timeText(best.seconds),
          detail: [placeName(best.place) + ' · ' + storeyName(best.place.storey), ...cautions(best)].join('. '),
          way: way && best.place.inDirections !== false ? located(way) : undefined,
        }
      })
    },
    colours({ colour, profile, dark }: WalksAsked): RoomColours | undefined {
      if (!colour) return
      const rows = stats.field(colour, profile)
      const classes = distanceClasses(spreadOf(rows).p90 || 0, dark)
      return {
        rooms: [...roomTint(rows, classes)].map(([level, rooms]) => ({ level, colours: [...rooms] })),
        legend: [
          ...classes.legend,
          ...(rows.every(reached)
            ? []
            : [{ id: 'distance-none', label: 'No walk', colour: classes.missed, symbol: 'area' as const }]),
        ],
      }
    },
  }
}
export type CampusWalks = ReturnType<typeof campusWalks>
