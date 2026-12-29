import { useCallback, useMemo, useState } from 'react'
import { useAtom, useAtomSet, useAtomValue } from '@effect/atom-react'
import { ArrowLeft, Check, ListChecks, Lock, Plus, Scissors, Snowflake, Spline, Trash2, Undo2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CheckboxField, FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { readGeoFile } from '@/lib/geoFileImport'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { doorRows, meetDoor } from './doorDraft'
import { EditorChanges, plural, type EditorFile } from './EditorChanges'
import { ManyPaths } from './ManyPaths.tsx'
import { DoorList, DoorsHere } from './PathDoors'
import { SnowClearing, SnowSelect } from './SnowClearing'
import { setSnow, snowName, snowRoute, spanSnow } from './snowDraft'
import {
  addPath,
  allPaths,
  apart,
  current,
  describePath,
  drawingOf,
  endsOf,
  extendPath,
  importLines,
  linesIn,
  metresOf,
  pathHeld,
  pathLinesNow,
  placeOf,
  pointHeld,
  readPaths,
  removePath,
  removePoint,
  removeStretch,
  revertPath,
  spotPlace,
  touchedPaths,
  type PathDesk,
} from './pathDraft'
import { isAdded } from './pathEdits'
import { formatEdits, type PathKind } from './pathEditsFile'
import {
  pathPreviewAtom,
  pathsAtom,
  pathToolAtom,
  savePathsAtom,
  type PathEditing,
  type PathPreview,
  type PathTool,
} from './state/paths'
import { distanceText, type XY } from './walking'

export const pathKinds: Record<PathKind | 'path', string> = {
  path: 'Path',
  stairs: 'Outdoor stairs',
  road: 'Along a road',
}

/** Moves, adds and removes the campus walking paths and their doors. The map shows and routes on them at once. */
export default function PathEditor({
  file,
  list,
  onMap,
}: {
  file?: EditorFile
  /** What the step lists. Either way a chosen path or door opens the same form. */
  list: 'paths' | 'doors'
  /** The next step is on the map, so a phone makes room for it. */
  onMap: () => void
}) {
  const { data: desk, error, retry } = useRead(pathsAtom)
  const { data: preview } = useRead(pathPreviewAtom)
  const act = useAtomSet(pathsAtom)
  const tool = useAtomValue(pathToolAtom)
  const choose = useChoosePath()
  if (!desk || !preview || !file)
    return error ? (
      <SidebarSection>
        <InlineAlert tone="error" title="The paths could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      </SidebarSection>
    ) : (
      <ListState loading loadingLabel="Opening the editor…" />
    )
  const nameOf = (id: string) => desk.edits.paths[id]?.name ?? preview.network.nameOf(id)
  const path = tool.path && pathLinesNow(desk, tool.path).length ? tool.path : undefined
  const shared = { desk, preview, nameOf, tool, choose, onMap, list }
  return (
    // Leaving a field ends its step for Undo.
    <div onBlur={() => act('settle')}>
      <Changes {...shared} file={file} />
      {tool.draw ? (
        <Drawing {...shared} />
      ) : tool.snow ? (
        <SnowClearing {...shared} />
      ) : tool.many ? (
        <ManyPaths {...shared} many={tool.many} />
      ) : path ? (
        <Form key={path} {...shared} id={path} />
      ) : (
        <List {...shared} />
      )}
    </div>
  )
}

/** `show` brings the path into view. */
export type Next = Omit<PathTool, 'join' | 'show'> & { show?: true }
export type Shared = {
  desk: PathEditing
  preview: PathPreview
  nameOf: (id: string) => string
  tool: PathTool
  choose: (next?: Next) => void
  onMap: () => void
  list: 'paths' | 'doors'
}

type PathFile = EditorFile & {
  exportShapes: () => void
  /** Turns the line being drawn into a path. */
  finish: () => void
}

/** The path file and its commands. Undefined until it is read. */
export function usePathFile(choose: (next?: Next) => void): PathFile | undefined {
  const { data: desk } = useRead(pathsAtom)
  const { data: preview } = useRead(pathPreviewAtom)
  const act = useAtomSet(pathsAtom)
  const [tool, setTool] = useAtom(pathToolAtom)
  const [result, save] = useOwnedRun(savePathsAtom)
  if (!desk || !preview) return undefined
  const nameOf = (id: string) => desk.edits.paths[id]?.name ?? preview.network.nameOf(id)
  return {
    count: preview.changed.length + preview.doors.length + preview.snow.length,
    canUndo: desk.history.past.length > 0,
    canRedo: desk.history.future.length > 0,
    undo: () => act('undo'),
    redo: () => act('redo'),
    discarded: 'The paths go back to how the project has them.',
    discard: () => {
      act({ edit: () => desk.file })
      choose()
    },
    blocked: preview.wrong.length > 0,
    save: () => save({ hash: desk.hash, edits: desk.edits }),
    saving: result.waiting,
    saved: settledSuccess(result),
    failure: failureText(result, 'The project was not saved.'),
    download: () => downloadText(formatEdits(desk.edits), 'path-edits.json', 'application/json'),
    finish: () => finishDrawing(desk, tool, act, setTool),
    exportShapes: () =>
      downloadText(JSON.stringify(drawingOf(desk, nameOf), null, 1), 'unbc-paths.geojson', 'application/geo+json'),
    accept: '.json,.geojson,.kml,.kmz,.zip',
    take: async (file) => {
      const own = /\.json$/i.test(file.name) ? readPaths(desk, await file.text()) : undefined
      if (own) {
        act({ edit: () => own })
        choose()
        return file.name + ' replaces the changes you had here. Undo goes back.'
      }
      const { collection, name } = await readGeoFile(file)
      const { lines, other } = linesIn(collection, name)
      const { edits, added, redrawn, skipped } = importLines(desk, lines)
      const left = skipped + other
      if (edits === desk.edits)
        throw Error(
          lines.length && !skipped
            ? 'These paths are the same as the ones here.'
            : 'This file has no lines on the campus map. Paths have to be drawn as lines.',
        )
      act({ edit: () => edits })
      choose(added.length ? { path: added[0], show: true } : {})
      return (
        [
          added.length ? plural(added.length, 'path') + ' added' : '',
          redrawn.length ? plural(redrawn.length, 'path') + ' redrawn' : '',
          left ? plural(left, 'shape') + ' left out' : '',
        ]
          .filter(Boolean)
          .join(', ') + '.'
      )
    },
    kept: desk.kept,
  }
}

/** Chooses a path, or a point of one, on the map and in the panel. */
export function useChoosePath() {
  const setTool = useAtomSet(pathToolAtom)
  return useCallback(
    ({ show, ...next }: Next = {}) =>
      setTool((now) => ({ join: now.join, ...next, show: (now.show ?? 0) + (show ? 1 : 0) })),
    [setTool],
  )
}

function Changes({
  desk,
  file,
  preview: { changed, doors, snow, wrong, apart },
  nameOf,
  choose,
}: Shared & { file: EditorFile }) {
  const act = useAtomSet(pathsAtom)
  const open = (id: string) => choose({ path: id, show: true })
  const link = (id: string) => (
    <button type="button" className="font-medium underline" onClick={() => open(id)}>
      {nameOf(id)}
    </button>
  )
  const snowLink = (id: string) =>
    snowRoute(desk, id, nameOf) && (
      <button type="button" className="font-medium underline" onClick={() => choose({ snow: { id }, show: true })}>
        {snowName(desk, id, nameOf)}
      </button>
    )
  const doorLink = (room: string) => {
    const row = doorRows(desk).find((d) => d.room === room)
    return row?.path ? (
      <button
        type="button"
        className="font-medium underline"
        onClick={() => choose({ path: row.path, node: row.to, show: true })}
      >
        {room}
      </button>
    ) : (
      room
    )
  }
  return (
    <EditorChanges file={file}>
      {wrong.length > 0 && (
        <InlineAlert tone="warning" title={plural(wrong.length, 'thing') + ' to fix first'}>
          <ul className="space-y-1">
            {wrong.slice(0, 4).map(({ path, door, snow, message }, i) => (
              <li key={i}>
                {path ? link(path) : door ? doorLink(door) : snow && snowLink(snow)}
                {(path || door || (snow && snowRoute(desk, snow, nameOf))) && ' · '}
                {message}
              </li>
            ))}
            {wrong.length > 4 && <li>And {wrong.length - 4} more.</li>}
          </ul>
        </InlineAlert>
      )}
      {apart.length > 0 && (
        <InlineAlert tone="warning" title={plural(apart.length, 'path is', 'paths are') + ' cut off'}>
          <p>Nothing leads here from the bus shelter, so directions cannot use it. Move an end onto another path.</p>
          <ul className="mt-1 space-y-1">
            {apart.slice(0, 5).map((id) => (
              <li key={id}>{link(id)}</li>
            ))}
            {apart.length > 5 && <li>And {apart.length - 5} more.</li>}
          </ul>
        </InlineAlert>
      )}
      {desk.both && changed.length + doors.length + snow.length > 0 && (
        <InlineAlert tone="warning" title="The project’s paths changed since your edits">
          <p>
            Your changes are now on top of the newer version.
            {desk.both.length > 0 &&
              ' Check these, changed in both: ' + desk.both.map((id) => snowName(desk, id, nameOf)).join(', ') + '.'}
          </p>
          <TextButton onClick={() => act('accept')}>Got it</TextButton>
        </InlineAlert>
      )}
    </EditorChanges>
  )
}

/** Every path, to search or choose from the map. */
function List({ desk, preview: { changed, doors, wrong }, nameOf, choose, list }: Shared) {
  const act = useAtomSet(pathsAtom)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'changed'>('all')
  const inDoors = list === 'doors'
  const asked = query.trim().toLowerCase()
  const touched = useMemo(() => new Set(touchedPaths(desk)), [desk])
  const rows = (inDoors ? [] : filter === 'changed' ? changed : allPaths(desk)).filter((id) =>
    (nameOf(id) + ' ' + id).toLowerCase().includes(asked),
  )
  const entrances = useMemo(() => doorRows(desk), [desk])
  const doorsShown = entrances.filter(
    ({ room, path }) =>
      inDoors &&
      (filter === 'all' || doors.includes(room)) &&
      (room + ' ' + (path ? nameOf(path) : '')).toLowerCase().includes(asked),
  )
  return (
    <SidebarSection className="space-y-3">
      <SearchInput
        icon
        aria-label={inDoors ? 'Find a door to edit' : 'Find a path to edit'}
        placeholder={inDoors ? 'Door number or path' : 'Path name or ID'}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
      />
      <SegmentedControl
        size="sm"
        label="Show"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All' },
          { value: 'changed', label: 'Changed · ' + (inDoors ? doors : changed).length },
        ]}
      />
      {!inDoors && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => choose({ many: [] })}>
            <ListChecks /> Choose several
          </Button>
          <Button size="sm" variant="outline" onClick={() => choose({ snow: {} })}>
            <Snowflake /> Snow clearing
          </Button>
        </div>
      )}
      <div className="-mx-3">
        {rows.map((id) => {
          const lines = pathLinesNow(desk, id)
          if (!lines.length)
            return (
              <div key={id} className="flex items-center gap-2 px-3 py-3 text-sm">
                <span className="min-w-0 flex-1 text-muted-foreground line-through">{nameOf(id)}</span>
                {desk.edits.paths[id] === null && (
                  <TextButton onClick={() => act({ edit: (now) => revertPath(now, id) })}>Put back</TextButton>
                )}
              </div>
            )
          return (
            <ResultRow
              key={id}
              title={nameOf(id)}
              subtitle={[
                id,
                wrong.some((p) => p.path === id) ? 'Needs fixing' : touched.has(id) ? 'Changed' : '',
                desk.edits.paths[id]?.closed ? 'Closed' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={distanceText(metresOf(desk, lines))}
              onClick={() => choose({ path: id, show: true })}
            />
          )
        })}
        <DoorList
          desk={desk}
          rows={doorsShown}
          wrong={wrong}
          nameOf={nameOf}
          onOpen={({ path, to }) => choose({ path, node: to, show: true })}
        />
      </div>
      {!rows.length && !doorsShown.length && (
        <p role="status" className="text-xs text-muted-foreground">
          {asked ? (inDoors ? 'No door matches.' : 'No path matches.') : 'Nothing has changed.'}
        </p>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        {inDoors
          ? 'A door joins a path to the corridors inside, so directions go in and out there. To add one, choose a point of a path and connect it.'
          : 'Choose a path here or tap it on the map, or draw a new one. These are the walks outdoors. The corridors indoors come from OpenIndoorMaps and are not edited here.'}
      </p>
    </SidebarSection>
  )
}

/** A line being drawn on the map. */
function Drawing({ desk, nameOf, tool, choose }: Shared) {
  const act = useAtomSet(pathsAtom)
  const setTool = useAtomSet(pathToolAtom)
  const { spots, end } = tool.draw!
  const enough = spots.length > 1
  const places = spots.map((spot) => spotPlace(desk, spot)).filter((at) => at !== undefined)
  const { x_m_per_degree: mx, y_m_per_degree: my } = desk.walks.projection
  const metres = places
    .slice(1)
    .reduce((sum, at, i) => sum + Math.hypot((at[0] - places[i][0]) * mx, (at[1] - places[i][1]) * my), 0)
  return (
    <SidebarSection title={end ? 'Carry on ' + nameOf(tool.path!) : 'New path'} icon={Spline} className="space-y-3">
      <p role="status" className="text-sm">
        {enough
          ? plural(spots.length, 'point') + ' · ' + distanceText(metres)
          : spots.length
            ? 'Tap the next point. A tap on a door connects the path to it.'
            : 'Tap where the path starts.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!enough} onClick={() => finishDrawing(desk, tool, act, setTool)}>
          <Check /> Finish
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={spots.length <= (end ? 1 : 0)}
          onClick={() => choose({ path: tool.path, draw: { end, spots: spots.slice(0, -1) } })}
        >
          <Undo2 /> Last point
        </Button>
        <Button size="sm" variant="ghost" onClick={() => choose({ path: tool.path })}>
          <X /> Cancel
        </Button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        Double-click, press Enter or choose Finish on the last point. Esc takes the last point back. A path only
        connects to another where it has a point on it, not where the two lines cross.
      </p>
    </SidebarSection>
  )
}

/** Turns the drawn line into a path, or adds it to the one it carries on. */
export function finishDrawing(
  desk: PathDesk,
  { path, draw, join, show }: PathTool,
  act: (act: { edit: (desk: PathDesk) => PathDesk['edits'] }) => void,
  setTool: (tool: PathTool) => void,
) {
  if (!draw || draw.spots.length < 2) return
  const { edits, id } =
    path && draw.end
      ? { edits: extendPath(desk, path, draw.end, draw.spots), id: path }
      : addPath(desk, draw.spots, 'New path')
  if (!id) return setTool({ join, show })
  const now = { ...desk, edits }
  for (const spot of draw.spots) {
    const node = 'door' in spot && spot.door && pointAt(now, id, spot.at)
    if (node) now.edits = meetDoor(now, (spot as { door: string }).door, node)
  }
  act({ edit: () => now.edits })
  // Its last point stays chosen, ready to connect to a door.
  const last = spotPlace(desk, draw.spots.at(-1)!)
  setTool({ join, show, path: id, node: last && pointAt(now, id, last) })
}
/** The point of a path that is where the drawing ended. */
function pointAt(desk: PathDesk, id: string, at: XY) {
  const off = (node: string) => {
    const place = placeOf(desk, node)
    return place ? apart(desk, place, at) : Infinity
  }
  return pathLinesNow(desk, id)
    .flat()
    .sort((a, b) => off(a) - off(b))
    .find((node) => off(node) < 1)
}

function Form({
  desk,
  preview: { apart: cut, changed },
  nameOf,
  tool,
  choose,
  onMap,
  list,
  id,
}: Shared & { id: string }) {
  const act = useAtomSet(pathsAtom)
  const edit = desk.edits.paths[id]
  const lines = pathLinesNow(desk, id)
  const held = pathHeld(desk, id)
  const set = (patch: Parameters<typeof describePath>[2], field?: string) =>
    act({ edit: (now) => describePath(now, id, patch), field })
  const route = snowRoute(desk, id, nameOf)!
  const { node } = tool
  const edge = tool.edge ? current(desk).edges.find((e) => e.id === tool.edge) : undefined
  const heldPoint = node && pointHeld(desk, id, node)
  const heldStretch = edge && desk.held.edges.get(edge.id)
  const line = (
    <SidebarSection title={node ? 'Point' : edge ? 'Stretch' : 'Line'} icon={Spline} className="space-y-3">
      {node && (
        <>
          {heldPoint && (
            <p className="flex gap-2 text-sm">
              <Lock className="mt-0.5 size-4 shrink-0" /> {heldPoint}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {endsOf(desk, id).includes(node) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  choose({ path: id, draw: { end: node, spots: [{ node }] } })
                  onMap()
                }}
              >
                <Plus /> Carry on from here
              </Button>
            )}
            {!heldPoint && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  act({ edit: (now) => removePoint(now, id, node) })
                  choose({ path: id })
                }}
              >
                <Trash2 /> Remove point
              </Button>
            )}
          </div>
        </>
      )}
      {node && (
        <DoorsHere
          key={node}
          desk={desk}
          node={node}
          connecting={!!tool.connect}
          onConnect={(on) => choose({ path: id, node, connect: on || undefined })}
        />
      )}
      {edge && (
        <>
          <p className="text-sm">{distanceText(edge.lengthMetres)}</p>
          {heldStretch ? (
            <p className="flex gap-2 text-sm">
              <Lock className="mt-0.5 size-4 shrink-0" /> {heldStretch}
            </p>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                act({ edit: (now) => removeStretch(now, id, edge.id) })
                choose({ path: id })
              }}
            >
              <Trash2 /> Remove this stretch
            </Button>
          )}
        </>
      )}
      <p className="text-xs leading-5 text-muted-foreground">
        Drag a point to move it, or a + to add one. Tap a point or a stretch to choose it. Paths that meet at a point
        move together. Drop a point on a door to connect the path there. Square points are fixed.
      </p>
    </SidebarSection>
  )
  return (
    <>
      <SidebarSection>
        <Button size="xs" variant="outline" onClick={() => choose()}>
          <ArrowLeft /> {list === 'doors' ? 'All doors' : 'All paths'}
        </Button>
      </SidebarSection>
      {/* What was just chosen on the map comes first. */}
      {(node || edge) && line}
      <SidebarSection className="space-y-3">
        <FormField label="Name">
          <input
            className={FORM_INPUT_CLASS}
            value={nameOf(id)}
            maxLength={80}
            onChange={(e) => set({ name: e.target.value }, 'name:' + id)}
            // An empty name is the reviewed one again.
            onFocus={(e) => nameOf(id) === 'New path' && e.target.select()}
          />
        </FormField>
        <SelectField
          label="Kind"
          value={edit?.kind ?? 'path'}
          onChange={(e) => set({ kind: e.target.value === 'path' ? undefined : (e.target.value as PathKind) })}
        >
          {Object.entries(pathKinds).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <div className="space-y-2">
          <SnowSelect
            label="Snow clearing"
            value={spanSnow(desk, route)}
            onChange={(priority) => act({ edit: (now) => setSnow(now, route, priority) })}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              choose({ snow: { id, section: true } })
              onMap()
            }}
          >
            <Scissors /> Set a section
          </Button>
        </div>
        <CheckboxField
          label="Closed"
          description={held ?? 'Stays on this list, but directions do not use it.'}
          checked={!!edit?.closed}
          disabled={!!held}
          onCheckedChange={(closed) => set({ closed: closed || undefined })}
        />
        <FormField label="Note">
          <input
            className={FORM_INPUT_CLASS}
            value={edit?.note ?? ''}
            maxLength={300}
            placeholder="Why it changed, for whoever reviews it"
            onChange={(e) => set({ note: e.target.value }, 'note:' + id)}
          />
        </FormField>
        <p className="text-xs text-muted-foreground">
          {[id, distanceText(metresOf(desk, lines)), plural(new Set(lines.flat()).size, 'point')].join(' · ')}
          {cut.includes(id) && ' · Cut off from the other paths'}
        </p>
      </SidebarSection>
      {!node && !edge && line}
      <SidebarSection className="flex flex-wrap gap-2">
        {!isAdded(id) &&
          (changed.includes(id) || touchedPaths(desk).includes(id)) &&
          revertPath(desk, id) !== desk.edits && (
            <Button size="sm" variant="outline" onClick={() => act({ edit: (now) => revertPath(now, id) })}>
              <Undo2 /> Put back as reviewed
            </Button>
          )}
        {!held && (
          <ConfirmRemoveButton
            label="Remove path"
            question={'Remove ' + nameOf(id) + '?'}
            detail="Directions stop using it. Undo brings it back."
            confirmLabel="Remove"
            onConfirm={() => {
              act({ edit: (now) => removePath(now, id) })
              choose()
            }}
          >
            Remove path
          </ConfirmRemoveButton>
        )}
      </SidebarSection>
    </>
  )
}
