import { storeyName } from '../mapFloors'
import { markKinds, onFloor, type CampusMark } from '../campusMarks'
import { iconOfMark } from '../campusMarkIcons'
import { nudged, onMap, spotOn } from '../markPlace'
import { moveMark, removeMark, type Marks, type PlaceProblem } from '../marksDraft'
import type { ModelRoom } from '../modelNumbers'
import { textMatches, type Check, type Problem, type SearchItem, type Selection } from './registry'
import type { EditorStep } from './steps'

// The places to find on a floor or outdoors, for the search, Check the map and the keys. No DOM.

export type PlaceContext = {
  marks: Marks
  problems: readonly PlaceProblem[]
  modelRooms: readonly ModelRoom[]
  /** The place that is open in the panel, by its id. */
  chosen?: string
  act: (act: { edit: (marks: Marks) => Marks; field?: string }) => void
  /** Opens a place in the panel, or none. */
  choose: (mark?: CampusMark) => void
  /** Brings a place into view. */
  onShow: (mark: CampusMark) => void
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
}

const LIMIT = 12
const floorOf = ({ floor }: CampusMark) => (floor === 'outdoors' ? 'Outdoors' : storeyName(floor))
const titleOf = (mark: CampusMark) => mark.name.trim() || markKinds[mark.kind].label

export function searchPlaces({ marks, goTo, choose, onShow }: PlaceContext, query: string): SearchItem[] {
  return marks
    .filter((mark) => {
      const { label, words = '' } = markKinds[mark.kind]
      return textMatches([mark.name, label, words, mark.room, mark.id].join(' '), query)
    })
    .slice(0, LIMIT)
    .map((mark) => ({
      id: mark.id,
      kind: 'Places',
      name: titleOf(mark),
      detail: [floorOf(mark), mark.room].filter(Boolean).join(' · '),
      icon: iconOfMark(mark.kind),
      open: () => {
        goTo('places')
        choose(mark)
        onShow(mark)
      },
    }))
}

export function placeChecks({ marks, problems, goTo, choose, onShow }: PlaceContext): Check[] {
  const listed = (fix: boolean) => () =>
    problems
      .filter((problem) => !!problem.fix === fix)
      .flatMap(({ id, message }, i): Problem[] => {
        const mark = marks.find((m) => m.id === id)
        if (!mark) return []
        const open = (reveal: boolean) => () => {
          goTo('places', { reveal })
          choose(mark)
          onShow(mark)
        }
        return [{ id: id + '/' + i, name: titleOf(mark), message, show: open(false), open: open(true) }]
      })
  return [
    {
      id: 'places-wrong',
      title: 'Places to fix first',
      explain: 'The places cannot be saved until these are put right.',
      run: listed(true),
    },
    {
      id: 'places-look',
      title: 'Places worth a look',
      explain: 'These can be saved, but something about them looks wrong or old.',
      run: listed(false),
    },
  ]
}

export function placeSelection(context: PlaceContext): Selection | undefined {
  const { marks, chosen, modelRooms, act, choose, onShow } = context
  const mark = marks.find(({ id }) => id === chosen)
  if (!mark) return undefined
  return {
    name: titleOf(mark),
    spot: () => ({ at: onMap(mark), floor: onFloor(mark) ? { storey: mark.floor, metres: mark.at } : undefined }),
    show: () => onShow(mark),
    remove: () => {
      act({ edit: (all) => removeMark(all, mark.id) })
      choose()
    },
    nudge: (east, north) =>
      act({
        field: 'nudge ' + mark.id,
        edit: (all) => {
          const now = all.find(({ id }) => id === mark.id)
          if (!now) return all
          const at = nudged(now, east, north, 0)
          return moveMark(all, now.id, onFloor(now) ? spotOn(now.floor, at, modelRooms) : { floor: now.floor, at })
        },
      }),
    clear: () => choose(),
  }
}
