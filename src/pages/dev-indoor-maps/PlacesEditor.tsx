import { useEffect, useEffectEvent, useState } from 'react'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { MarkIcon } from './campusMarkIcons'
import {
  checkMarks,
  formatMarks,
  markGroups,
  markKinds,
  onFloor,
  type CampusMark,
  type MarkFloor,
  type MarkGroup,
} from './campusMarks'
import { EditorChanges, inField, plural, type EditorFile } from './EditorChanges'
import { moveMark, redoesMarks, removeMark, revertMark, takeMarks, undoesMarks } from './marksDraft'
import { nudged, spotOn } from './markPlace'
import PlaceForm from './PlaceForm'
import {
  changeText,
  floorOptions,
  floorText,
  groupIds,
  kindNames,
  type PlaceShared,
  type PlacesPage,
} from './PlaceParts'
import { placePreviewAtom, placesAtom, savePlacesAtom, type PlaceAct, type PlaceEditing } from './state/places'
import { placeToolAtom } from './state/placeTool'
import { campusAtom } from './state/web'

/** Adds, moves, changes and removes the marks of the campus map. The map shows them at once. */
export default function PlacesEditor({ file, onMap, ...page }: PlacesPage & { file?: EditorFile; onMap: () => void }) {
  const { data: desk, error, retry } = useRead(placesAtom)
  const { data: preview } = useRead(placePreviewAtom)
  const { data: campus } = useRead(campusAtom)
  const act = useAtomSet(placesAtom)
  const [tool, setTool] = useAtom(placeToolAtom)
  const setAdding = (adding: boolean) => setTool((now) => ({ ...now, adding: adding ? true : undefined }))
  const chosen = desk?.marks.find((mark) => mark.id === tool.id)

  function choose(mark?: CampusMark) {
    act('settle')
    setTool((now) => ({ ...now, id: mark?.id, tap: undefined, missed: undefined }))
    if (mark) page.onShow(mark)
  }
  function nudge(mark: CampusMark, right: number, up: number) {
    const at = nudged(mark, right, up, tool.bearing ?? 0)
    const spot = onFloor(mark) ? spotOn(mark.floor, at, campus!.modelRooms) : { floor: mark.floor, at }
    act({ edit: (marks) => moveMark(marks, mark.id, spot), field: 'nudge ' + mark.id })
  }
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || !desk || inField(e.target)) return
    const { key } = e
    const move = arrows[key]
    if (key === 'Escape' && tool.tap) setTool((now) => ({ ...now, tap: undefined, missed: undefined }))
    else if (key === 'Escape' && chosen && onItself(e.target)) choose()
    else if ((e.metaKey || e.ctrlKey) && key.toLowerCase() === 'z') act(e.shiftKey ? 'redo' : 'undo')
    else if (e.metaKey || e.ctrlKey || e.altKey || !chosen || !campus || !onItself(e.target)) return
    else if (move) {
      const step = e.shiftKey ? 1 : 0.1
      nudge(chosen, move[0] * step, move[1] * step)
    } else if (key === 'Delete' || key === 'Backspace') {
      act({ edit: (marks) => removeMark(marks, chosen.id) })
      choose()
    } else return
    // The map's own arrow keys would pan it.
    e.preventDefault()
    e.stopPropagation()
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [])
  // A tap on the map does not wait for the next visit.
  useEffect(() => () => setTool((now) => ({ ...now, tap: undefined, missed: undefined })), [setTool])

  if (!desk || !preview || !campus || !file)
    return error ? (
      <SidebarSection>
        <InlineAlert tone="error" title="The places could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      </SidebarSection>
    ) : (
      <ListState loading loadingLabel="Opening the editor…" />
    )
  const shared: PlaceShared = { ...page, campus, desk, preview, act, tool, choose, onMap }
  return (
    // Leaving a field ends its step for Undo.
    <div onBlur={() => act('settle')}>
      <Changes {...shared} file={file} />
      {chosen ? (
        <PlaceForm key={chosen.id} {...shared} mark={chosen} onNudge={(right, up) => nudge(chosen, right, up)} />
      ) : tool.adding ? (
        <AddPlace {...shared} onClose={() => setAdding(false)} />
      ) : (
        <List {...shared} onAdd={() => setAdding(true)} />
      )}
    </div>
  )
}

/** To the right and up, on the screen. */
const arrows: Partial<Record<string, readonly [number, number]>> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
}
/** Whether a key is meant for the chosen place: not while a list, a menu or a switch has it. */
const onItself = (target: EventTarget | null) =>
  target === document.body || (target instanceof Element && !!target.closest('.maplibregl-map, [data-nudge]'))

/** The places' file and its commands. Undefined until it is read. */
export function usePlacesFile(): EditorFile | undefined {
  const { data: desk } = useRead(placesAtom)
  const { data: preview } = useRead(placePreviewAtom)
  const act = useAtomSet(placesAtom)
  const setTool = useAtomSet(placeToolAtom)
  const [result, save] = useOwnedRun(savePlacesAtom)
  if (!desk || !preview) return undefined
  const { history, marks, hash, file, kept } = desk
  return {
    count: preview.changes.length,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undoes: undoesMarks(history),
    redoes: redoesMarks(history),
    undo: () => act('undo'),
    redo: () => act('redo'),
    discarded: 'The places go back to how the project has them.',
    discard: () => act({ edit: () => file }),
    blocked: preview.problems.some((problem) => problem.fix),
    save: () => save({ hash, marks }),
    saving: result.waiting,
    saved: settledSuccess(result),
    failure: failureText(result, 'The project was not saved.'),
    download: () => downloadText(formatMarks(marks), 'campus-marks.json', 'application/json'),
    accept: '.json,application/json',
    take: async (chosen) => {
      const { name } = chosen
      let value: unknown
      try {
        value = JSON.parse(await chosen.text())
      } catch {
        throw Error(name + ' is not a JSON file.')
      }
      const { marks: read, faults } = checkMarks(value)
      setTool((now) => ({
        ...now,
        id: undefined,
        tap: undefined,
        faults: faults.length ? { name, list: faults, rest: read } : undefined,
      }))
      // The panel lists them, and offers the rest.
      if (faults.length) return undefined
      return bringIn(desk, act, name, read)
    },
    kept,
  }
}
/** Puts the places of another file over those here, and says what it did. */
function bringIn({ marks }: PlaceEditing, act: (act: PlaceAct) => void, name: string, read: readonly CampusMark[]) {
  const { marks: next, added, changed, left } = takeMarks(marks, read)
  if (!added && !changed) return name + ' has nothing that differs from the places here.'
  act({ edit: () => next })
  const did = [added && plural(added, 'place') + ' added', changed && plural(changed, 'place') + ' changed']
  return (
    did.filter(Boolean).join(', ') +
    '.' +
    (left ? ` ${plural(left, 'place')} the file leaves out ${left === 1 ? 'stays' : 'stay'}.` : '') +
    ' Undo goes back.'
  )
}

/** How much has changed, what has to be fixed, and what is worth a look. */
function Changes({ desk, preview: { problems, changes }, file, act, choose }: PlaceShared & { file: EditorFile }) {
  const [tool, setTool] = useAtom(placeToolAtom)
  const { faults } = tool
  const wrong = problems.filter((problem) => problem.fix)
  const odd = problems.filter((problem) => !problem.fix)
  const nameOf = (id: string) => desk.marks.find((mark) => mark.id === id)?.name.trim() || id
  const closeFaults = () => setTool((now) => ({ ...now, faults: undefined }))
  const list = (rows: typeof problems) => (
    <ul className="space-y-1">
      {rows.slice(0, 5).map(({ id, message }) => (
        <li key={id + message}>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => choose(desk.marks.find((mark) => mark.id === id))}
          >
            {nameOf(id)}
          </button>
          {' · ' + message}
        </li>
      ))}
      {rows.length > 5 && <li>And {rows.length - 5} more.</li>}
    </ul>
  )
  return (
    <EditorChanges file={file}>
      {faults && (
        <InlineAlert tone="error" title={'Not brought in: ' + faults.name}>
          <ul className="max-h-40 space-y-1 overflow-auto">
            {faults.list.map(({ mark, message }, i) => (
              <li key={i}>
                <span className="font-medium">{mark}</span> · {message}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-3">
            {faults.rest.length > 0 && (
              <TextButton
                onClick={() => {
                  bringIn(desk, act, faults.name, faults.rest)
                  closeFaults()
                }}
              >
                Bring in the {faults.rest.length === 1 ? 'other one' : `other ${faults.rest.length}`}
              </TextButton>
            )}
            <TextButton onClick={closeFaults}>Close</TextButton>
          </div>
        </InlineAlert>
      )}
      {wrong.length > 0 && (
        <InlineAlert tone="warning" title={plural(wrong.length, 'thing') + ' to fix first'}>
          {list(wrong)}
        </InlineAlert>
      )}
      {odd.length > 0 && (
        <InlineAlert tone="info" title={plural(odd.length, 'thing') + ' to check'}>
          {list(odd)}
        </InlineAlert>
      )}
      {desk.both && changes.length > 0 && (
        <InlineAlert tone="warning" title="The project’s places changed since your edits">
          <p>
            Your changes are now on top of the newer version.
            {desk.both.length > 0 && ' Check these, changed in both: ' + desk.both.map(nameOf).join(', ') + '.'}
          </p>
          <TextButton onClick={() => act('accept')}>Got it</TextButton>
        </InlineAlert>
      )}
    </EditorChanges>
  )
}

/** Every place, to search, narrow down or choose from the map. */
function List({
  campus,
  desk,
  preview: { changes, problems },
  act,
  choose,
  onAdd,
}: PlaceShared & { onAdd: () => void }) {
  const [tool, setTool] = useAtom(placeToolAtom)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<MarkGroup | ''>('')
  const [only, setOnly] = useState<'all' | 'changed'>('all')
  const { floor } = tool
  const asked = query.trim().toLowerCase().split(/\s+/)
  const did = new Map(changes.map((change) => [change.id, change]))
  const fits = (mark: CampusMark) => {
    const { label, words = '', group: own } = markKinds[mark.kind]
    const text = [mark.name, label, words, mark.room, mark.building, mark.note].join(' ').toLowerCase()
    return (!group || own === group) && (!floor || mark.floor === floor) && asked.every((word) => text.includes(word))
  }
  const shown = desk.marks.filter((mark) => fits(mark) && (only === 'all' || did.has(mark.id)))
  const gone = only === 'changed' ? changes.filter((change) => change.did === 'removed' && fits(change.was!)) : []
  const none = !shown.length && !gone.length
  return (
    <SidebarSection className="space-y-3">
      <SearchInput
        icon
        aria-label="Find a place to edit"
        placeholder="Name, kind or room"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      <SegmentedControl
        size="sm"
        label="Show"
        value={only}
        onChange={setOnly}
        options={[
          { value: 'all', label: 'All' },
          { value: 'changed', label: 'Changed · ' + changes.length },
        ]}
      />
      <div className="grid grid-cols-2 gap-2">
        <SelectField label="Kind" value={group} onChange={(e) => setGroup(e.target.value as MarkGroup | '')}>
          <option value="">All kinds</option>
          {groupIds.map((id) => (
            <option key={id} value={id}>
              {markGroups[id].label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Floor"
          value={floor ?? ''}
          onChange={(e) => {
            const next = (e.target.value || undefined) as MarkFloor | undefined
            setTool((now) => ({ ...now, floor: next }))
          }}
        >
          <option value="">All floors</option>
          {floorOptions(campus)}
        </SelectField>
      </div>
      <Button size="sm" variant="outline" className="w-full" onClick={onAdd}>
        <Plus /> Add a place
      </Button>
      <p role="status" className="text-xs text-muted-foreground">
        {none
          ? only === 'changed' && !changes.length
            ? 'Nothing has changed.'
            : 'No place matches.'
          : plural(shown.length + gone.length, 'place')}
      </p>
      <div className="-mx-3">
        {shown.map((mark) => {
          const change = did.get(mark.id)
          const odd = problems.find((problem) => problem.id === mark.id)
          return (
            <ResultRow
              key={mark.id}
              leading={<MarkIcon kind={mark.kind} />}
              title={mark.name.trim() || 'No name'}
              subtitle={[
                mark.name !== markKinds[mark.kind].label && markKinds[mark.kind].label,
                mark.room ?? (mark.building && 'Building ' + mark.building),
                odd ? (odd.fix ? 'Needs fixing' : 'To check') : change && changeText(change),
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={floorText(mark.floor)}
              onClick={() => choose(mark)}
            />
          )
        })}
        {gone.map(({ id, was }) => (
          <div key={id} className="flex items-center gap-2 px-3 py-3 text-sm">
            <span className="min-w-0 flex-1 text-muted-foreground line-through">{was!.name}</span>
            <TextButton onClick={() => act({ edit: (marks) => revertMark(marks, desk.file, id) })}>Put back</TextButton>
          </div>
        ))}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        Choose a place here or tap it on the map. Cameras, alarm panels and shut-off valves are not for visitors, so
        they are not kept here.
      </p>
    </SidebarSection>
  )
}

/** Where the new place is, and what it is. The next tap on the map adds it. */
function AddPlace({ campus, floor, onFloor: showFloor, onMap, onClose }: PlaceShared & { onClose: () => void }) {
  const setTool = useAtomSet(placeToolAtom)
  const { tap, outdoors } = useAtomValue(placeToolAtom)
  const [query, setQuery] = useState('')
  const asked = query.trim().toLowerCase()
  const kind = tap && tap !== 'move' ? tap.add : undefined
  const here = floor && floor !== '5' ? floor : undefined
  const value: MarkFloor = outdoors ? 'outdoors' : (here ?? 'outdoors')
  const groups = groupIds.map((id) => ({
    id,
    kinds: kindNames.filter((name) => {
      const { group, label, words = '' } = markKinds[name]
      return group === id && (label + ' ' + words).toLowerCase().includes(asked)
    }),
  }))
  return (
    <SidebarSection title="Add a place" className="space-y-3">
      <SelectField
        label="Where"
        value={value}
        onChange={(e) => {
          const next = e.target.value as MarkFloor
          setTool((now) => ({ ...now, outdoors: next === 'outdoors', missed: undefined }))
          if (next !== 'outdoors') showFloor(next)
        }}
      >
        {floorOptions(campus)}
      </SelectField>
      <SearchInput
        icon
        aria-label="Find a kind of place"
        placeholder="Kind of place"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      {groups.map(
        ({ id, kinds }) =>
          kinds.length > 0 && (
            <div key={id} role="group" aria-label={markGroups[id].label} className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{markGroups[id].label}</p>
              <div className="grid grid-cols-2 gap-1.5">
                {kinds.map((name) => (
                  <Button
                    key={name}
                    size="sm"
                    variant={name === kind ? 'default' : 'outline'}
                    aria-pressed={name === kind}
                    className="min-w-0 justify-start gap-2 px-2 font-normal"
                    onClick={() => {
                      setTool((now) => ({
                        ...now,
                        id: undefined,
                        tap: { add: name },
                        outdoors: value === 'outdoors',
                        missed: undefined,
                      }))
                      onMap()
                    }}
                  >
                    <MarkIcon kind={name} /> <span className="truncate">{markKinds[name].label}</span>
                  </Button>
                ))}
              </div>
            </div>
          ),
      )}
      {groups.every(({ kinds }) => !kinds.length) && (
        <p role="status" className="text-xs text-muted-foreground">
          No kind matches.
        </p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Choose a kind, then tap the map where it is. Only add what somebody has seen there.
      </p>
      <Button size="sm" variant="ghost" onClick={onClose}>
        Back to the list
      </Button>
    </SidebarSection>
  )
}
