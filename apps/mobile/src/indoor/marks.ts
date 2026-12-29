import file from '@/pages/dev-indoor-maps/campus-marks.json?raw'
import type { CampusMapData } from '@/pages/dev-indoor-maps/campusJourney'
import { markKinds, noDirections, onFloor, readMarks, searchMarks } from '@/pages/dev-indoor-maps/campusMarks'
import type { CampusStats } from '@/pages/dev-indoor-maps/campusStatsTypes'
import { endText, markEnd } from '@/pages/dev-indoor-maps/markEnds'
import { onMap } from '@/pages/dev-indoor-maps/markPlace'
import { storeyName } from '@/pages/dev-indoor-maps/mapFloors'
import type { Destination, FieldMark, FoundMark, Occupants } from './model'

/**
 * The web page's marks: defibrillators, help phones, parking and the rest. It runs beside the campus drawing, whose
 * network says where directions to each one end.
 */
export function campusMarks(campus: CampusMapData, located: (place: Destination) => Destination) {
  const marks = readMarks(JSON.parse(file)).map((mark): FieldMark => {
    const { label } = markKinds[mark.kind]
    const where = onFloor(mark) ? 'Building ' + mark.building + ' · ' + storeyName(mark.floor) : 'Outdoors'
    return {
      ...mark,
      place: onMap(mark),
      level: onFloor(mark) ? mark.floor : undefined,
      detail: (mark.name === label ? '' : label + ' · ') + where,
    }
  })
  const end = (mark: FieldMark, stats?: CampusStats) => {
    const found = markEnd(mark, campus, stats)
    return found && { ...found, place: located(found.place as Destination) }
  }
  /** Whether the walking figures are what says where it ends. */
  const measured = (mark: FieldMark) => onFloor(mark) && !noDirections(mark.kind) && !end(mark)
  return {
    marks,
    search: (query: string) => searchMarks(marks, query).slice(0, 20) as FieldMark[],
    measured,
    found: (mark: FieldMark, stats?: CampusStats): FoundMark => ({ id: mark.id, way: end(mark, stats)?.place }),
    here(id: string, stats?: CampusStats): Omit<Occupants, 'key'> {
      const mark = marks.find((item) => item.id === id)
      if (!mark) return { rows: [] }
      const stop = end(mark, stats)
      const words = noDirections(mark.kind)
        ? 'Directions never lead here.'
        : stop
          ? endText(stop)
          : 'No mapped walk reaches this spot.'
      return { rows: [], way: stop?.place, note: words }
    },
  }
}
export type CampusMarks = ReturnType<typeof campusMarks>
