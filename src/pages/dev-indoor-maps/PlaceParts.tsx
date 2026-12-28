import type { CampusMapData } from './campusJourney'
import { markGroups, markKinds, type CampusMark, type MarkFloor, type MarkGroup, type MarkKind } from './campusMarks'
import { storeyName, storeysOf, venueNames, venues, type DisplayStorey, type Storey } from './mapFloors'
import type { ModelRoom } from './modelNumbers'
import type { PlaceAct, PlaceEditing, PlacePreview } from './state/places'
import type { PlaceTool } from './state/placeTool'

type WebCampus = CampusMapData & { modelRooms: readonly ModelRoom[] }
export const kindNames = Object.keys(markKinds) as MarkKind[]
export const groupIds = Object.keys(markGroups) as MarkGroup[]
export const floorText = (floor: MarkFloor) => (floor === 'outdoors' ? 'Outdoors' : storeyName(floor))
/** Every floor a place can be on, by building. Not a component: the select reads its options from its children. */
export const floorOptions = (campus: WebCampus) => (
  <>
    <option value="outdoors">Outdoors</option>
    {venues.map((venue) => (
      <optgroup key={venue} label={venueNames[venue]}>
        {storeysOf(venue, campus.floors).map((storey) => (
          <option key={storey} value={storey}>
            {storeyName(storey)}
          </option>
        ))}
      </optgroup>
    ))}
  </>
)

/** The page's part in it: which floor the map shows, and how to have it show another. */
export interface PlacesPage {
  /** The floor on show, if the map is close enough to see inside. */
  floor?: DisplayStorey
  onShow: (mark: CampusMark) => void
  onFloor: (storey: Storey) => void
}
export type PlaceShared = PlacesPage & {
  campus: WebCampus
  desk: PlaceEditing
  preview: PlacePreview
  act: (act: PlaceAct) => void
  tool: PlaceTool
  /** Opens one, and shows it on the map. Without one, the list. */
  choose: (mark?: CampusMark) => void
  /** The next step is on the map, so a phone makes room for it. */
  onMap: () => void
}

/** "Moved", or "Changed name and note". */
export const changeText = ({ did, parts }: PlacePreview['changes'][number]) =>
  did === 'edited' ? 'Changed ' + parts : did[0].toUpperCase() + did.slice(1)
