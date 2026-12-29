import { useMemo, useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { DoorOpen, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import { useRead } from '@/lib/state/web/hooks'
import { floorName, type Floor } from './campus'
import {
  doorMetres,
  doorPlaces,
  doorRows,
  linkDoor,
  linkDoorRow,
  onMap as placeOnMap,
  placesNear,
  revertDoor,
  unlinkDoor,
  type DoorRow,
} from './doorDraft'
import { maxEntranceGap } from './entrances'
import { apart, placeOf, type PathDesk, type PathProblem } from './pathDraft'
import type { PathEdits } from './pathEditsFile'
import { pathsAtom } from './state/paths'
import { campusAtom } from './state/web'
import { distanceText } from './walking'

/** The doors that meet the paths at this point, and a way to connect another. */
export function DoorsHere({
  desk,
  node,
  connecting,
  onConnect,
}: {
  desk: PathDesk
  node: string
  connecting: boolean
  /** Starts or stops choosing a door, here or on the map. */
  onConnect: (on: boolean) => void
}) {
  const act = useAtomSet(pathsAtom)
  const here = doorRows(desk).filter((row) => row.to === node)
  return (
    <>
      {here.map((row) => (
        <div key={row.room} className="flex items-center gap-2 text-sm">
          <DoorOpen className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            Door {row.room}
            <span className="block text-xs text-muted-foreground">
              {[floorName(row.floor), distanceText(doorMetres(desk, row)!) + ' from this point'].join(' · ')}
            </span>
          </span>
          {row.state === 'moved' && (
            <TextButton onClick={() => act({ edit: (now) => revertDoor(now, row.room) })}>Put back</TextButton>
          )}
          <TextButton onClick={() => act({ edit: (now) => unlinkDoor(now, row.room) })}>Disconnect</TextButton>
        </div>
      ))}
      {connecting ? (
        <DoorPicker
          desk={desk}
          node={node}
          onPick={(edit) => {
            act({ edit })
            onConnect(false)
          }}
          onCancel={() => onConnect(false)}
        />
      ) : (
        <Button size="sm" variant="outline" onClick={() => onConnect(true)}>
          <DoorOpen /> Connect to a door
        </Button>
      )}
    </>
  )
}

/** Floors with a way out to the ground or the raised walk. The others can still be searched for. */
const outdoors = new Set<Floor>(['B', '1', '2'])
/** The rooms close to a point, or any that is searched for. */
function DoorPicker({
  desk,
  node,
  onPick,
  onCancel,
}: {
  desk: PathDesk
  node: string
  onPick: (link: (desk: PathDesk) => PathEdits) => void
  onCancel: () => void
}) {
  const { data: campus, error, retry } = useRead(campusAtom)
  const [query, setQuery] = useState('')
  const asked = query.trim()
  const found = useMemo(() => {
    const end = placeOf(desk, node)
    if (!end) return []
    // The doors on the map come first. They can be missing from the rooms, which hold no doors.
    const doors = doorRows(desk).filter((row) => row.to !== node)
    const known = new Set(doorRows(desk).map((row) => row.room))
    const rooms = campus
      ? asked
        ? campus.directory
            .search(asked, 12)
            .map((place) => ({ place, metres: apart(desk, placeOnMap(place.local), end) }))
        : placesNear(desk, node, doorPlaces(campus)).filter(({ place }) => outdoors.has(place.floor))
      : []
    const code = asked.toLowerCase().replace(/[\s-]/g, '')
    return [
      ...doors
        .map((row) => ({ row, metres: apart(desk, row.at, row.door) + apart(desk, row.door, end) }))
        .filter(({ row, metres }) =>
          code ? row.room.toLowerCase().replace('-', '').startsWith(code) : metres <= maxEntranceGap,
        )
        .sort((a, b) => a.metres - b.metres)
        .map(({ row, metres }) => ({
          name: row.room,
          floor: row.floor,
          metres,
          kind: row.state === 'off' ? 'Entrance, disconnected' : 'Entrance',
          link: (now: PathDesk) => linkDoorRow(now, row, node),
        })),
      ...rooms
        .filter(({ place }) => !known.has(place.name))
        .map(({ place, metres }) => ({
          name: place.name,
          floor: place.floor,
          metres,
          kind: place.description,
          link: (now: PathDesk) => linkDoor(now, place, node),
        })),
    ].slice(0, 12)
  }, [asked, campus, desk, node])
  return (
    <div className="space-y-2">
      <SearchInput
        icon
        autoFocus
        aria-label="Find a door or room"
        placeholder="Room or stair number"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      {error && (
        <InlineAlert tone="error" title="The rooms could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      )}
      <div className="-mx-3">
        {found.map(({ name, floor, metres, kind, link }) => (
          <ResultRow
            key={floor + name}
            title={name}
            subtitle={[floorName(floor), kind, metres > maxEntranceGap ? 'Too far to connect' : '']
              .filter(Boolean)
              .join(' · ')}
            trailing={distanceText(metres)}
            className="disabled:pointer-events-none disabled:opacity-50"
            disabled={metres > maxEntranceGap}
            onClick={() => onPick(link)}
          />
        ))}
      </div>
      {campus && !found.length && (
        <p role="status" className="text-xs text-muted-foreground">
          {asked
            ? 'No room matches.'
            : `No room is within ${maxEntranceGap} m. Bring the path closer to the building first.`}
        </p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Choose the room, stair or hall just inside the door, or tap a door on the map.
      </p>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        <X /> Cancel
      </Button>
    </div>
  )
}

/** Doors as rows of the main list. */
export function DoorList({
  desk,
  rows,
  wrong,
  nameOf,
  onOpen,
}: {
  desk: PathDesk
  rows: DoorRow[]
  wrong: PathProblem[]
  nameOf: (path: string) => string
  onOpen: (row: DoorRow) => void
}) {
  const act = useAtomSet(pathsAtom)
  return rows.map((row) => {
    if (!row.path)
      return (
        <div key={row.room} className="flex items-center gap-3 px-3 py-3 text-sm">
          <span className="min-w-0 flex-1 text-muted-foreground">
            <span className={row.state === 'off' ? 'line-through' : undefined}>{row.room}</span>
            <span className="block text-xs">{row.state === 'off' ? 'Disconnected' : 'Its path is gone'}</span>
          </span>
          {row.state === 'added' ? (
            <TextButton onClick={() => act({ edit: (now) => unlinkDoor(now, row.room) })}>Remove</TextButton>
          ) : (
            <TextButton onClick={() => act({ edit: (now) => revertDoor(now, row.room) })}>
              <Undo2 className="size-3.5" /> Put back
            </TextButton>
          )}
        </div>
      )
    const metres = doorMetres(desk, row)
    return (
      <ResultRow
        key={row.room}
        title={row.room}
        subtitle={[
          floorName(row.floor),
          nameOf(row.path),
          wrong.some((p) => p.door === row.room)
            ? 'Needs fixing'
            : row.state === 'added'
              ? 'Added'
              : row.state === 'moved'
                ? 'Changed'
                : '',
        ]
          .filter(Boolean)
          .join(' · ')}
        trailing={metres === undefined ? undefined : distanceText(metres)}
        onClick={() => onOpen(row)}
      />
    )
  })
}
