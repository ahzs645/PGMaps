import { indoors, searchCampus, type CampusMapData } from './campusJourney'
import { exteriorVestibules, isStairNumber, printingOffice, rotunda } from './modelNumbers'

const accessTerms = ['vestibule', 'entrance', 'exterior entrance', 'exit', 'outdoor access']

export function searchMapPlaces(campus: CampusMapData, query: string) {
  const name = printingOffice.name.toLowerCase()
  const term = query.trim().toLowerCase()
  const entrance = term.length >= 3 && name.startsWith(term) && campus.directory.pick(printingOffice.entrance, '1')
  // The generic directory also returns every match for "office". Keep
  // the exact name unambiguous so Enter selects the entrance.
  if (entrance && term === name) return [entrance]
  const results = searchCampus(campus, query).filter(
    (item) => !indoors(item) || (item.name !== rotunda && !isStairNumber(item.name)),
  )
  if (term.length >= 3 && accessTerms.some((label) => label.startsWith(term))) {
    const doors = exteriorVestibules.flatMap((number) => campus.directory.pick(number, '1') ?? [])
    return [...doors, ...results.filter((item) => !indoors(item) || !doors.some((door) => door.key === item.key))]
  }
  return entrance ? [entrance, ...results.filter((item) => !indoors(item) || item.key !== entrance.key)] : results
}
