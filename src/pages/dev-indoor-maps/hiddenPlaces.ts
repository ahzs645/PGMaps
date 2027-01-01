/**
 * The places that directions need and no visitor looks for: the ends of the ramps, passages and plant. The packaged
 * directory lists them beside the rooms, so this one list says how the page treats each of them. `hiddenPlaces.test.ts`
 * reads the whole directory and fails when a new one has a name that is no room's. No DOM.
 */
import type { Campus, Floor, Place } from './campus'

/**
 * Points of the network and leftovers of the drawings, which are no place at all: in no search, list, label or tap.
 * An old link to one opens the listed place nearest to it.
 */
const points: Record<string, readonly [number: string, floor: Floor]> = {
  // Both ends of the four ramps on Floor 1, and the level piece between two of them.
  'landing:ramp:1586431:lower': ['04-123', '1'],
  'landing:ramp:1586431:upper': ['04-124', '1'],
  'landing:ramp:1587605:lower': ['04-126', '1'],
  'landing:ramp:1622190:lower': ['08-S101', '1'],
  'landing:ramp:1622190:upper': ['08-S101', '1'],
  'landing:ramp:1643796:lower': ['09-201', '1'],
  'landing:ramp:1643796:upper': ['09-201', '1'],
  'landing:local:07:311:08:1487816:1620957:1': ['08-S101', '1'],
  // "Former number for stair 10-S103".
  'rm-1487816-00cb78511bfb': ['10-S103', '1'],
  // "Unnamed area", a second point in the hall that has the number.
  'rm-311-0850e3c8e4ce': ['07-203', '1'],
  // 06-214, "Lobby": a stretch of the hall before the Canfor Theatre with no edge of its own to show.
  'rm-694-2408fa58372a': ['06-213', '2'],
}

/** Passages and plant by the drawing's words for them. They have numbers on the plans, so only a number finds one. */
const byNumber = new Set(
  `
  alcove | bridge | circulation | concrete catwalk | corridor | hallway | link | open corridor bay | unnamed area |
  upper corridor | utilidor | vesibule | vestibule |
  admin bldg mech rm | comm | comm and storage | comm closet | comm room | communication room | elect | elect rm |
  electrical vault | elevator control | elevator machine room | fire protect , mech | fire suppression | hopper pit |
  main electrical room | mech | sectionalizing room | sprinkler mech room
  `
    .split('|')
    .map((words) => words.trim()),
)

/** Outdoor paths that lead between places and are none themselves. Their whole name still finds one. */
const between = /\b(connector$|approach|sidewalk|crossing|road edge|worn track|north drive|round drive|plaza to)\b/i

export const isPoint = ({ key }: Pick<Place, 'key'>) => key in points
export const isPassage = ({ description }: Pick<Place, 'description'>) =>
  byNumber.has(description.split(' · ')[0].trim().toLowerCase())
export const isBetween = (path: string) => between.test(path)

/** The directory tells two places with one number apart by a floor and a building that the page already shows. */
const plainName = (name: string) => name.replace(/ · Floor \w · Building \d\d(?: \(\d+\))?$/, '')
const plain = (place: Place): Place => {
  const name = plainName(place.name)
  const description = place.description === 'Unnamed area' ? 'No name on the plans' : place.description
  return name === place.name && description === place.description ? place : { ...place, name, description }
}

/** The campus with the directory as a visitor has it. */
export function withoutHiddenPlaces(campus: Campus): Campus {
  const { directory, floors } = campus
  const pick = (number: string, floor: Floor) => {
    const place = directory.pick(plainName(number), floor)
    return place && !isPoint(place) ? plain(place) : undefined
  }
  /** By its key, or by the name that an old link has. */
  const get = (id: string) => {
    const number = plainName(id)
    const place =
      directory.get(id) ??
      directory.search(number, 99).find(({ name }) => name === id && name !== number) ??
      floors.flatMap((floor) => directory.pick(number, floor) ?? []).find((found) => number !== id || isPoint(found))
    if (!place) return undefined
    return isPoint(place) ? pick(...points[place.key]) : plain(place)
  }
  return {
    ...campus,
    directory: {
      count: directory.count - Object.keys(points).length,
      get,
      pick,
      search(query, limit = 8) {
        const numbered = /\d/.test(query)
        // More than are wanted, for those that go.
        return directory
          .search(query, 12 * limit)
          .filter((place) => !isPoint(place) && (numbered || !isPassage(place)))
          .slice(0, limit)
          .map(plain)
      },
    },
  }
}
