import { useMemo } from 'react'
import { useAtom, useAtomSet } from '@effect/atom-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { AccessAreas } from './AccessAreas'
import { AccessDoors } from './AccessDoors'
import { useChooseAccess, useOpenAccess } from './useTapAccess'
import { accessNames, accessStep, takeAccess, type AccessChange } from './accessDraft'
import type { AccessStep } from './AccessFields'
import { formatAccess, readAccess, type AccessList } from './accessFiles'
import { AccessLinks, AccessOutages } from './AccessOutages'
import type { Visitor } from './campus'
import type { AccessRules } from './accessFiles'
import { checkWalks as walks } from './journeyChecks'
import type { CutOff } from './cutOffRooms'
import { EditorChanges, plural, type EditorFile } from './EditorChanges'
import { dayText, writeCampusTime } from './openHours'
import {
  accessAtom,
  accessPlacesAtom,
  accessPreviewAtom,
  accessToolAtom,
  checkWalksAtom,
  cutOffAtom,
  cutOffIdle,
  saveAccessAtom,
  type AccessPart,
} from './state/access'

const parts = [
  { value: 'doors', label: 'Doors' },
  { value: 'areas', label: 'Areas' },
  { value: 'outages', label: 'Lifts' },
  { value: 'links', label: 'Links' },
] as const satisfies readonly { value: AccessPart; label: string }[]

/** The four files and their commands, as one. Undefined until they are read. */
export function useAccessFile(): EditorFile | undefined {
  const { data: desk } = useRead(accessAtom)
  const { data: preview } = useRead(accessPreviewAtom)
  const act = useAtomSet(accessAtom)
  const choose = useChooseAccess()
  const [result, save] = useOwnedRun(saveAccessAtom)
  if (!desk || !preview) return undefined
  const { history, rules } = desk
  const { past, future } = history
  const clear = () => choose({ chosen: undefined, draw: undefined })
  return {
    count: preview.changes.length,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undoes: past.length ? accessStep(past[past.length - 1], rules) : undefined,
    redoes: future.length ? accessStep(rules, future[0]) : undefined,
    undo: () => act('undo'),
    redo: () => act('redo'),
    discarded: 'Door times, areas, lifts and links go back to how the project has them.',
    discard: () => {
      act({ edit: () => desk.file })
      clear()
    },
    blocked: preview.problems.length > 0,
    save: () => save({ hash: desk.hash, rules }),
    saving: result.waiting,
    saved: settledSuccess(result),
    failure: failureText(result, 'The project was not saved.'),
    download: () => downloadText(formatAccess(rules), 'campus-access.json', 'application/json'),
    accept: '.json',
    take: async (file) => {
      let value: unknown
      try {
        value = JSON.parse(await file.text())
      } catch {
        throw Error(file.name + ' is not a JSON file, so it cannot be read here.')
      }
      const read = readAccess(value)
      act({ edit: (now) => takeAccess(now, read) })
      clear()
      const lists = Object.entries(read).map(([list, items]) => `${accessNames[list as AccessList]}: ${items.length}`)
      return `${file.name} replaces what was here. ${lists.join(', ')}. Undo goes back.`
    },
    kept: desk.kept,
  }
}

/** When doors lock, what is blocked off, which lifts are broken and the hallway links we added. */
export default function AccessEditor({
  file,
  onMap,
  checkWalks,
}: {
  file?: EditorFile
  onMap: () => void
  checkWalks: WalkCheckOptions
}) {
  const { data: desk, error, retry } = useRead(accessAtom)
  const { data: preview } = useRead(accessPreviewAtom)
  const { data: places, error: lost, retry: again } = useRead(accessPlacesAtom)
  const [tool] = useAtom(accessToolAtom)
  const act = useAtomSet(accessAtom)
  const choose = useChooseAccess()
  const changed = useMemo(() => new Set(preview?.changes.map(({ list, id }) => list + ' ' + id)), [preview])
  if (!desk || !preview || !file)
    return error ? (
      <SidebarSection>
        <InlineAlert tone="error" title="The door times could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      </SidebarSection>
    ) : (
      <ListState loading loadingLabel="Opening the editor…" />
    )
  const step: AccessStep = {
    rules: desk.rules,
    problems: preview.problems,
    changed,
    places,
    tool,
    choose,
    act: (edit, field) => act({ edit, field }),
    onMap,
  }
  const Part = { doors: AccessDoors, areas: AccessAreas, outages: AccessOutages, links: AccessLinks }[tool.part]
  return (
    // Leaving a field ends its step for Undo.
    <div onBlur={() => act('settle')}>
      <EditorChanges file={file}>
        <Wrong changes={preview.problems.map(({ list, id, message }) => ({ list, id, message }))} />
        {preview.changes.length > 0 && <CutOffRooms />}
        {desk.both && preview.changes.length > 0 && (
          <InlineAlert tone="warning" title="The project’s files changed since your edits">
            <p>
              Your changes are now on top of the newer version.
              {desk.both.length > 0 &&
                ' Check these, changed in both: ' + desk.both.map((c: AccessChange) => c.name).join(', ') + '.'}
            </p>
            <TextButton onClick={() => act('accept')}>Got it</TextButton>
          </InlineAlert>
        )}
      </EditorChanges>
      {!preview.problems.length && <TestWalks {...checkWalks} saved={desk.file} draft={preview.rules} />}
      <SidebarSection>
        <SegmentedControl
          label="Part of access"
          value={tool.part}
          onChange={(part) => choose({ part, chosen: undefined, draw: undefined })}
          options={[...parts]}
        />
      </SidebarSection>
      {lost && (
        <SidebarSection>
          <InlineAlert tone="error" title="The doors and lifts could not be found">
            <TextButton onClick={again}>Retry</TextButton>
          </InlineAlert>
        </SidebarSection>
      )}
      {tool.part === 'doors' && tool.said && (
        <SidebarSection>
          <InlineAlert tone="warning" title={tool.said} />
        </SidebarSection>
      )}
      <Part key={tool.part} {...step} />
    </div>
  )
}

/** What has to be put right before saving. */
function Wrong({ changes }: { changes: { list: AccessList; id?: string; message: string }[] }) {
  const { data: desk } = useRead(accessAtom)
  const open = useOpenAccess()
  if (!changes.length || !desk) return null
  return (
    <InlineAlert tone="warning" title={plural(changes.length, 'thing') + ' to fix first'}>
      <ul className="space-y-1">
        {changes.slice(0, 4).map(({ list, id, message }, i) => {
          const items: readonly { id: string; name: string }[] = desk.rules[list]
          return (
            <li key={i}>
              {id && (
                <button type="button" className="font-medium underline" onClick={() => open(list, id)}>
                  {items.find((item) => item.id === id)?.name || accessNames[list]}
                </button>
              )}
              {id && ' · '}
              {message}
            </li>
          )
        })}
        {changes.length > 4 && <li>And {changes.length - 4} more.</li>}
      </ul>
    </InlineAlert>
  )
}

/** Rooms that nobody could get to any more. It does not stop a save: sometimes that is what is meant. */
function CutOffRooms() {
  const { data: desk } = useRead(accessAtom)
  const closes = !!desk && desk.rules.doors.length + desk.rules.areas.length + desk.rules.outages.length > 0
  const { data: rooms } = useRead(closes ? cutOffAtom : cutOffIdle)
  if (!closes || !rooms?.length) return null
  const beyond = rooms.filter((r) => !r.inside)
  const inside = rooms.length - beyond.length
  const later = beyond.filter((r) => r.from)
  return (
    <InlineAlert
      tone="warning"
      title={
        beyond.length ? 'Directions can no longer reach ' + plural(beyond.length, 'room') : 'Rooms in a closed area'
      }
    >
      {beyond.length > 0 && (
        <p>
          {listOf(beyond)}
          {later.length > 0 && later.length === beyond.length && ' From ' + dayText(day(later[0])) + '.'}
        </p>
      )}
      {inside > 0 && (
        <p>
          {plural(inside, 'room is', 'rooms are')} in an area that is closed: {listOf(rooms.filter((r) => r.inside))}
        </p>
      )}
    </InlineAlert>
  )
}
const day = ({ from }: CutOff) => writeCampusTime(from!).slice(0, 10)
const listOf = (rooms: readonly CutOff[]) =>
  rooms
    .slice(0, 6)
    .map((r) => r.room)
    .join(', ') + (rooms.length > 6 ? ` and ${rooms.length - 6} more.` : '.')

type WalkCheckOptions = { getVisitor: () => Pick<Visitor, 'directions'> | null; leaving?: string; ready: boolean }
function TestWalks({
  getVisitor,
  ready,
  saved,
  draft,
  leaving,
}: WalkCheckOptions & { saved: AccessRules; draft: AccessRules }) {
  const [result, run] = useOwnedRun(checkWalksAtom)
  const data = settledSuccess(result)
  const error = failureText(result, 'Could not check the walks.')
  const current = data && data.saved === saved && data.draft === draft && data.leaving === leaving
  return (
    <SidebarSection>
      <p className="text-sm">
        Compare the saved access rules with this draft. The departure time comes from Try a walk.
      </p>
      <Button
        variant="outline"
        disabled={!ready || result.waiting}
        onClick={() => {
          const view = getVisitor()
          if (view) run({ view, saved, draft, leaving })
        }}
      >
        {result.waiting ? 'Checking walks…' : 'Check ' + walks.length + ' visitor walks'}
      </Button>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {current && (
        <div aria-live="polite" className="space-y-2 text-sm">
          <p className="text-xs text-muted-foreground">{data.time} · Campus time</p>
          {data.rows.map((row) => (
            <div className="border-t pt-2" key={row.name}>
              <h4 className="font-medium">{row.name}</h4>
              <p>
                {row.review && <strong>Review · </strong>}
                {row.label}
              </p>
              {row.instruction && (
                <>
                  <p>
                    Step {row.instruction} · {row.before ?? 'End'} → {row.after ?? 'End'}
                  </p>
                  <p className="text-muted-foreground">Check the signs at this step before publishing.</p>
                </>
              )}
              {row.reason && <p className="text-muted-foreground">{row.reason}</p>}
            </div>
          ))}
        </div>
      )}
      {data && !current && (
        <p role="status" className="text-sm">
          The draft or time changed. Check again.
        </p>
      )}
    </SidebarSection>
  )
}
