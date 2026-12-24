import { Building2, UserRound } from 'lucide-react'
import {
  lacks,
  missingParts,
  officeName,
  placeNumber,
  type OfficeEntry,
  type OfficePlace,
  type Offices,
} from '../offices'
import type { Check, Problem, SearchItem } from './registry'
import type { EditorStep } from './steps'

// The offices and people, for the search and Check the map. No DOM.

export type OfficeContext = {
  offices: Offices
  /** What stops the office file from being saved. */
  wrong: readonly { id?: string; message: string }[]
  goTo: (step: EditorStep, options?: { reveal: boolean }) => void
  /** Opens an office or a person, and shows the first room. */
  onOffice: (id: string) => void
  onPerson: (slug: string) => void
  onPlace: (place: OfficePlace) => void
}

const rooms = (list: readonly string[] | undefined) => (list?.length ? list.slice(0, 3).join(', ') : missingParts.room)

export function searchOffices({ offices, goTo, onOffice, onPerson }: OfficeContext, query: string): SearchItem[] {
  return offices.search(query, { groups: 8, people: 8 }).map((entry: OfficeEntry): SearchItem => {
    const { group, person } = entry
    return {
      id: group?.id ?? person!.slug,
      kind: group ? 'Offices' : 'People',
      name: officeName(entry),
      detail: rooms(group ? group.rooms?.map(({ room }) => room) : person!.rooms),
      icon: group ? Building2 : UserRound,
      open: () => {
        goTo('offices')
        if (group) onOffice(group.id)
        else onPerson(person!.slug)
      },
    }
  })
}

export function officeChecks({ offices, wrong, goTo, onOffice, onPlace }: OfficeContext): Check[] {
  const at = (id: string, place?: OfficePlace): Pick<Problem, 'show' | 'open'> => ({
    show: place && (() => (goTo('offices', { reveal: false }), onPlace(place))),
    open: () => {
      goTo('offices')
      onOffice(id)
    },
  })
  const nameOf = (id: string) => offices.group(id)?.name ?? id
  const { groups } = offices
  return [
    {
      id: 'offices-wrong',
      title: 'Office changes to fix first',
      explain: 'The offices cannot be saved until these are put right.',
      run: () =>
        wrong.map(
          ({ id, message }, i): Problem => ({
            id: String(i),
            name: id ? nameOf(id) : 'Offices',
            message,
            ...(id && offices.group(id) && at(id)),
          }),
        ),
    },
    {
      id: 'offices-roomless',
      title: 'Offices without a room',
      explain: 'The map can say who they are but not where. Open one and add its room, if it has one on this campus.',
      run: () =>
        groups
          .filter((group) => lacks(group, 'room', groups))
          .map((group): Problem => ({ id: group.id, name: group.name, ...at(group.id) })),
    },
    {
      id: 'offices-unmapped',
      title: 'Office rooms that are not on the map',
      explain: 'The room number is not on any floor of the map. Check it for a typing mistake or a newer number.',
      run: function* () {
        for (const group of groups) {
          yield undefined
          for (const { room } of group.rooms ?? [])
            if (!offices.placeOf(room))
              yield { id: group.id + '/' + room, name: group.name, message: room, ...at(group.id) }
        }
      },
    },
    {
      id: 'offices-unreached',
      title: 'Offices that directions cannot reach',
      explain:
        'The map shows the room, but directions do not lead to it. In the office’s form, say which room it is entered through.',
      run: function* () {
        for (const group of groups) {
          yield undefined
          const place = offices.mainOf({ group })
          if (place && 'number' in place && !offices.wayIn(place))
            yield { id: group.id, name: group.name, message: placeNumber(place), ...at(group.id, place) }
        }
      },
    },
  ]
}
