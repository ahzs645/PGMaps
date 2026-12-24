import type { ReactNode } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import { useRead } from '@/lib/state/web/hooks'
import { accessNames, putBackAccess } from '../accessDraft'
import { doorRows, revertDoor } from '../doorDraft'
import { capital } from '../doorPlaces'
import { plural } from '../EditorChanges'
import { changedParts, changedRooms, revertGroup } from '../organizationDraft'
import { pathLinesNow, revertPath } from '../pathDraft'
import { useChoosePath } from '../PathEditor'
import type { CampusMark } from '../campusMarks'
import { revertMark } from '../marksDraft'
import { changeText, floorText } from '../PlaceParts'
import { accessAtom, accessPreviewAtom } from '../state/access'
import { pathPreviewAtom, pathsAtom } from '../state/paths'
import { placePreviewAtom, placesAtom } from '../state/places'
import { organizationPreviewAtom, organizationsAtom } from '../state/review'
import { useOpenAccess } from '../useTapAccess'
import { snowPriorities } from '../snow'
import { revertSnow, snowName, snowOf, snowRoute } from '../snowDraft'
import { useLogoChangeRows } from '../useLogoChangeRows'
import { usePlanChangeRows } from '../usePlanChangeRows'
import type { EditorStep } from './steps'

/** Everything changed so far, in every file, and what has to be fixed before it can be saved. */
export function ChangesView({
  onStep,
  onOffice,
  onPlace,
}: {
  onStep: (step: EditorStep) => void
  onOffice: (id: string) => void
  /** Opens it and shows it on the map. */
  onPlace: (mark: CampusMark) => void
}) {
  const { data: desk } = useRead(pathsAtom)
  const { data: preview } = useRead(pathPreviewAtom)
  const { data: access } = useRead(accessPreviewAtom)
  const { data: wasAccess } = useRead(accessAtom)
  const { data: groups } = useRead(organizationsAtom)
  const { data: offices } = useRead(organizationPreviewAtom)
  const actPaths = useAtomSet(pathsAtom)
  const actOffices = useAtomSet(organizationsAtom)
  const { data: places } = useRead(placesAtom)
  const { data: placePreview } = useRead(placePreviewAtom)
  const actPlaces = useAtomSet(placesAtom)
  const choosePath = useChoosePath()
  const actAccess = useAtomSet(accessAtom)
  const openAccess = useOpenAccess()
  const plan = usePlanChangeRows(() => onStep('plan')).map(({ key, ...row }) => <Row key={key} {...row} />)
  const { rows: logoRows, wrong: wrongLogos } = useLogoChangeRows(() => onStep('logos'))
  const logos = logoRows.map(({ key, ...row }) => <Row key={key} {...row} />)
  if (!desk || !preview || !groups || !offices || !places || !placePreview || !access || !wasAccess) return null
  const nameOf = (id: string) => desk.edits.paths[id]?.name ?? preview.network.nameOf(id)
  const doors = doorRows(desk)
  const paths = preview.changed.map((id) => {
    const there = pathLinesNow(desk, id).length > 0
    return (
      <Row
        key={id}
        title={nameOf(id)}
        note={(there ? (desk.edits.paths[id]?.closed ? 'Closed' : 'Changed') : 'Removed') + ' · ' + id}
        onOpen={
          there
            ? () => {
                onStep('paths')
                choosePath({ path: id, show: true })
              }
            : undefined
        }
        onRevert={id in desk.edits.paths ? () => actPaths({ edit: (now) => revertPath(now, id) }) : undefined}
      />
    )
  })
  const entrances = preview.doors.map((room) => {
    const door = doors.find((d) => d.room === room)
    return (
      <Row
        key={room}
        title={'Door ' + room}
        note={door?.path ? 'Connects to ' + nameOf(door.path) : 'Disconnected'}
        onOpen={
          door?.path
            ? () => {
                onStep('doors')
                choosePath({ path: door.path, node: door.to, show: true })
              }
            : undefined
        }
        onRevert={() => actPaths({ edit: (now) => revertDoor(now, room) })}
      />
    )
  })
  const snow = preview.snow.map((id) => {
    const own = snowOf(desk, id).map((s) => s.priority)
    const now = snowPriorities.filter((p) => own.includes(p))
    return (
      <Row
        key={id}
        title={snowName(desk, id, nameOf)}
        note={(now.length ? 'Priority ' + now.join(', ') : 'No priority') + ' · ' + id}
        onOpen={
          snowRoute(desk, id, nameOf)
            ? () => {
                onStep('paths')
                choosePath({ snow: { id }, show: true })
              }
            : undefined
        }
        onRevert={() => actPaths({ edit: (now) => revertSnow(now, desk.file, id) })}
      />
    )
  })
  const { draft } = groups
  const organizations = [
    ...Object.entries(draft.groups).map(([id, { was, now }]) => (
      <Row
        key={id}
        title={(now ?? was)!.name}
        note={!now ? 'Removed' : was ? 'Changed ' + changedParts(was, now) : 'Added'}
        onOpen={now ? () => onOffice(id) : undefined}
        onRevert={() => actOffices({ edit: (now) => revertGroup(now, id) })}
      />
    )),
    ...changedRooms(draft).map((room) => {
      const [first] = draft.order[room].now ?? draft.order[room].was ?? []
      return (
        <Row
          key={room}
          title={'Order at ' + room}
          note={first ? (offices.offices.group(first)?.name ?? first) + ' first' : ''}
          onOpen={first ? () => onOffice(first) : undefined}
        />
      )
    }),
  ]
  const marks = placePreview.changes.map((change) => {
    const { id, was, now } = change
    return (
      <Row
        key={id}
        title={(now ?? was)!.name}
        note={changeText(change) + ' · ' + floorText((now ?? was)!.floor)}
        onOpen={now ? () => onPlace(now) : undefined}
        onRevert={() => actPlaces({ edit: (marks) => revertMark(marks, places.file, id) })}
      />
    )
  })
  const rules = access.changes.map((change) => (
    <Row
      key={change.list + change.id}
      title={capital(change.name || 'Without a name')}
      note={change.what + ' · ' + accessNames[change.list]}
      onOpen={
        change.what === 'Removed'
          ? undefined
          : () => {
              onStep('access')
              openAccess(change.list, change.id)
            }
      }
      onRevert={() => actAccess({ edit: (now) => putBackAccess(wasAccess.file, now, change.list, change.id) })}
    />
  ))
  const wrong = [
    ...preview.wrong.map((p) => [
      p.path ? nameOf(p.path) : (p.door ?? (p.snow && snowName(desk, p.snow, nameOf))),
      p.message,
    ]),
    ...offices.wrong.map((p) => [p.id && (offices.offices.group(p.id)?.name ?? p.id), p.message]),
    ...placePreview.problems.flatMap((p) =>
      p.fix ? [[places.marks.find((mark) => mark.id === p.id)?.name || p.id, p.message]] : [],
    ),
    ...access.problems.map(({ list, id, message }) => {
      const items: readonly { id: string; name: string }[] = wasAccess.rules[list]
      return [items.find((item) => item.id === id)?.name, message]
    }),
    ...wrongLogos,
  ]
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      {wrong.length > 0 && (
        <SidebarSection>
          <InlineAlert tone="warning" title={plural(wrong.length, 'thing') + ' to fix first'}>
            <ul className="space-y-1">
              {wrong.map(([name, message], i) => (
                <li key={i}>{[name, message].filter(Boolean).join(' · ')}</li>
              ))}
            </ul>
          </InlineAlert>
        </SidebarSection>
      )}
      <Part title="Paths" rows={paths} />
      <Part title="Doors" rows={entrances} />
      <Part title="Snow clearing" rows={snow} />
      <Part title="Offices" rows={organizations} />
      <Part title="Places" rows={marks} />
      <Part title="Access" rows={rules} />
      <Part title="Campus plan" rows={plan} />
      <Part title="Logos" rows={logos} />
      {!paths.length &&
        !entrances.length &&
        !snow.length &&
        !organizations.length &&
        !marks.length &&
        !rules.length &&
        !plan.length &&
        !logos.length && (
          <p role="status" className="p-3 text-sm text-muted-foreground">
            Nothing has changed yet.
          </p>
        )}
    </div>
  )
}

function Part({ title, rows }: { title: string; rows: ReactNode[] }) {
  return rows.length ? (
    <SidebarSection title={title + ' · ' + rows.length}>
      <div className="-mx-3">{rows}</div>
    </SidebarSection>
  ) : null
}

function Row({
  title,
  note,
  onOpen,
  onRevert,
}: {
  title: string
  note: string
  onOpen?: () => void
  onRevert?: () => void
}) {
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <ResultRow title={title} subtitle={note} onClick={onOpen} />
        ) : (
          <div className="px-3 py-2 text-sm">
            <div className="truncate text-muted-foreground line-through">{title}</div>
            <div className="text-xs text-muted-foreground">{note}</div>
          </div>
        )}
      </div>
      {onRevert && (
        <span className="shrink-0 px-3">
          <TextButton onClick={onRevert}>Put back</TextButton>
        </span>
      )}
    </div>
  )
}
