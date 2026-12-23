import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useAtomSet } from '@effect/atom-react'
import { ArrowDown, ArrowLeft, ArrowUp, Check, Eye, MapPin, MousePointerClick, Undo2, Plus, X } from 'lucide-react'
import {
  formatReviewed,
  type Problem,
  type ReviewedGroup,
  type ReviewedRoom,
} from '../../../scripts/indoor-maps/directory/build.mjs'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureRow } from '@/components/ui/disclosure'
import { CheckboxField, FORM_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useOwnedRun, useRead } from '@/lib/state/web/hooks'
import { cn } from '@/lib/utils'
import { SearchableSelectField } from '@pgmaps/geo-toolkit/ui/searchable-select-field'
import { indoors, type CampusMapData } from './campusJourney'
import { EditorChanges, inField, plural, type EditorFile } from './EditorChanges'
import { isFacility } from './facilityRoutes'
import { HoursFields } from './HoursFields'
import { findModelRooms, placeDescription, type ModelRoom } from './modelNumbers'
import { Logo, OfficeRow, where } from './OfficeDirectory'
import {
  groupKinds,
  lacks,
  markerOf,
  missingParts,
  officeKey,
  officeName,
  placeNumber,
  type GroupKind,
  type MissingPart,
  type OfficeEntry,
  type OfficePlace,
  type Offices,
} from './offices'
import { officeTable, readOfficeTable } from './officeTable'
import {
  addGroup,
  addRoom,
  changeCount,
  changedRooms,
  changeGroup,
  changeRoom,
  emptyDraft,
  groupNow,
  importReviewed,
  moveInOrder,
  moveRoom,
  newId,
  possibleParents,
  readReviewed,
  removeGroup,
  removeRoom,
  revertGroup,
  stepName,
  type Desk,
  type Draft,
} from './organizationDraft'
import { placeIcons } from './placeIcons'
import { searchMapPlaces } from './placeSearch'
import {
  logoNames,
  officeTableAtom,
  organizationPreviewAtom,
  organizationsAtom,
  saveOrganizationsAtom,
} from './state/review'

type EditorCampus = CampusMapData & { modelRooms: ModelRoom[] }
type Edit = (edit: (desk: Desk) => Draft, field?: string) => void

const isRoomNumber = (number: string) => /^\d{2}-[A-Z]?\d+(-?[A-Z]+)?$/.test(number)

function describe(place: OfficePlace) {
  if (isFacility(place)) return place.name
  return 'number' in place || indoors(place) ? placeDescription(place) : place.name
}

const samePlace = (a?: OfficePlace, b?: OfficePlace) =>
  !!a && !!b && placeNumber(a) === placeNumber(b) && where(a) === where(b)

/** Who else is at a place, in a line. */
function whoIsAt(offices: Offices, place: OfficePlace, except?: string) {
  const names = offices.at(place).flatMap((entry) => (entry.group?.id === except ? [] : [officeName(entry)]))
  return names.length > 3 ? names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more' : names.join(', ')
}

/** Makes the changes to offices and groups that used to be made in the file by hand. The map shows them at once. */
export default function OrganizationEditor({
  campus,
  opened,
  selected,
  picking,
  onPick,
  onOpen,
  onShow,
  onFind,
  onView,
  file,
}: {
  file?: EditorFile
  campus: EditorCampus
  /** The group being edited. */
  opened?: string
  /** The place chosen on the map. */
  selected?: OfficePlace
  /** The next room chosen on the map is taken. One that says no leaves the map waiting for another. */
  picking: boolean
  onPick: (take?: (place: OfficePlace) => boolean) => void
  onOpen: (id?: string) => void
  onShow: (place: OfficePlace) => void
  /** Shows several rooms of one floor at once. */
  onFind: (rooms: readonly OfficePlace[]) => void
  /** Shows a group as a visitor sees it. */
  onView: (id: string) => void
}) {
  const { data: desk, error, retry } = useRead(organizationsAtom)
  const { data: preview } = useRead(organizationPreviewAtom)
  const act = useAtomSet(organizationsAtom)
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || !desk || inField(e.target)) return
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return
    act(e.shiftKey ? 'redo' : 'undo')
    e.preventDefault()
  })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])
  if (!desk || !preview || !file)
    return error ? (
      <SidebarSection>
        <InlineAlert tone="error" title="The offices could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      </SidebarSection>
    ) : (
      <ListState loading loadingLabel="Opening the editor…" />
    )
  const { offices, wrong } = preview
  const edit: Edit = (edit, field) => act({ edit, field })
  const group = opened ? groupNow(desk, opened) : undefined
  return (
    // Leaving a field ends its step for Undo.
    <div onBlur={() => act('settle')}>
      <Changes {...{ desk, file, offices, wrong, act, onOpen }} />
      {group ? (
        <Form
          key={group.id}
          {...{ campus, desk, offices, group, wrong, edit, selected, picking, onPick, onOpen, onShow, onFind, onView }}
        />
      ) : (
        <List {...{ desk, offices, wrong, edit, selected, onOpen }} />
      )}
    </div>
  )
}

/** The offices file and its commands. Undefined until it is read. */
export function useOfficeFile(onOpen: (id?: string) => void): EditorFile | undefined {
  const { data: desk } = useRead(organizationsAtom)
  const { data: preview } = useRead(organizationPreviewAtom)
  const act = useAtomSet(organizationsAtom)
  const [result, save] = useOwnedRun(saveOrganizationsAtom)
  const showTable = useAtomSet(officeTableAtom)
  if (!desk || !preview) return undefined
  const { hash, reviewed, wrong, offices } = preview
  const { past, future } = desk.history
  const ids = offices.groups.map(({ id }) => id)
  return {
    count: changeCount(desk.draft),
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    undoes: past.length ? stepName(desk, past.at(-1)!, desk.draft) : undefined,
    redoes: future.length ? stepName(desk, desk.draft, future[0]) : undefined,
    undo: () => act('undo'),
    redo: () => act('redo'),
    discarded: 'The offices go back to how the project has them.',
    discard: () => act({ edit: ({ draft }) => emptyDraft(draft.base) }),
    blocked: wrong.length > 0,
    save: () => save({ hash, reviewed }),
    saving: result.waiting,
    saved: settledSuccess(result),
    failure: failureText(result, 'The project was not saved.'),
    download: () => downloadText(formatReviewed(reviewed), 'organizations.json', 'application/json'),
    downloadTable: () => downloadText(officeTable(desk, ids), 'campus-offices.csv', 'text/csv'),
    accept: '.json,application/json,.csv,text/csv',
    take: async (file) => {
      if (/\.csv$/i.test(file.name) || file.type === 'text/csv') {
        const plan = readOfficeTable(desk, ids, await file.text(), file.name, {
          rooms: (room) => !!offices.placeOf(room),
          logos: logoNames,
        })
        if (!plan.changes.length && !plan.errors.length)
          return file.name + ' has nothing that differs from the offices here.'
        showTable(plan)
        return undefined
      }
      const taken = readReviewed(await file.text())
      const draft = importReviewed(desk, taken)
      act({ edit: () => draft })
      onOpen()
      const found = changeCount(draft)
      return found
        ? file.name + ' has ' + plural(found, 'change') + '. They replace the changes you had here. Undo goes back.'
        : file.name + ' is the same as the project’s own file.'
    },
    kept: desk.kept,
  }
}

/** How much has changed, and what has to be fixed or checked. */
function Changes({
  desk,
  file,
  offices,
  wrong,
  act,
  onOpen,
}: {
  desk: Desk
  file: EditorFile
  offices: Offices
  wrong: Problem[]
  act: (edit: { edit: (desk: Desk) => Draft }) => void
  onOpen: (id?: string) => void
}) {
  const { moved } = desk.draft
  const { count } = file
  const nameOf = (id: string) => offices.group(id)?.name ?? id
  return (
    <EditorChanges file={file}>
      {wrong.length > 0 && (
        <InlineAlert tone="warning" title={plural(wrong.length, 'thing') + ' to fix first'}>
          <ul className="space-y-1">
            {wrong.slice(0, 4).map(({ id, message }, i) => (
              <li key={i}>
                {id && (
                  <button type="button" className="font-medium underline" onClick={() => onOpen(id)}>
                    {nameOf(id)}
                  </button>
                )}
                {id && ' · '}
                {message}
              </li>
            ))}
            {wrong.length > 4 && <li>And {wrong.length - 4} more.</li>}
          </ul>
        </InlineAlert>
      )}
      {moved && count > 0 && (
        <InlineAlert tone="warning" title="The project’s offices changed since your edits">
          <p>
            Your changes are now on top of the newer version.
            {moved.length > 0 && ' Check these, changed in both: ' + moved.map(nameOf).join(', ') + '.'}
          </p>
          <TextButton onClick={() => act({ edit: ({ draft: { moved: _, ...draft } }) => draft })}>Got it</TextButton>
        </InlineAlert>
      )}
    </EditorChanges>
  )
}

/** Every group, to search, browse or choose from the map. */
function List({
  desk,
  offices,
  wrong,
  edit,
  selected,
  onOpen,
}: {
  desk: Desk
  offices: Offices
  wrong: Problem[]
  edit: Edit
  selected?: OfficePlace
  onOpen: (id?: string) => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'changed'>('all')
  const [kind, setKind] = useState<GroupKind | ''>('')
  const [missing, setMissing] = useState<MissingPart | ''>('')
  const [adding, setAdding] = useState<{ room?: string }>()
  const count = changeCount(desk.draft)
  const asked = query.trim().toLowerCase()
  const row = (entry: OfficeEntry) => (
    <OfficeRow
      key={officeKey(entry)}
      entry={entry}
      note={
        wrong.some((p) => p.id === entry.group?.id)
          ? 'Needs fixing'
          : entry.group!.id in desk.draft.groups
            ? 'Changed'
            : undefined
      }
      trailing={roomCount(offices, entry)}
      onOpen={(e) => onOpen(e.group?.id)}
    />
  )
  const fits = ({ group }: OfficeEntry) =>
    !!group && (!kind || group.kind === kind) && (!missing || lacks(group, missing, offices.groups))
  const narrowed = !!kind || !!missing
  const found = asked
    ? offices.search(query, { groups: narrowed ? Infinity : 40, people: 0 }).filter(fits)
    : narrowed
      ? kindNames.flatMap((kind) => offices.ofKind(kind).map((group) => ({ group }))).filter(fits)
      : undefined
  const changed = Object.entries(desk.draft.groups).map(([id, change]) => ({
    id,
    name: (change.now ?? change.was)!.name,
    gone: !change.now,
  }))
  const here = selected && offices.at(selected).filter((entry) => entry.group)
  const number = selected && placeNumber(selected)
  return (
    <>
      {selected && isRoomNumber(number!) && !adding && (
        <SidebarSection>
          <div className="overflow-hidden rounded-lg border bg-muted">
            <div className="flex items-center gap-2 p-2">
              <MapPin className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 text-sm">
                <span className="block font-semibold">{[number, where(selected)].filter(Boolean).join(' · ')}</span>
                <span className="block text-xs text-muted-foreground">{describe(selected)}</span>
              </span>
            </div>
            <div className="border-t bg-background" role="group" aria-label={'Offices at ' + number}>
              {here!.map(row)}
              <div className="p-2">
                <Button size="xs" variant="outline" className="w-full" onClick={() => setAdding({ room: number })}>
                  <Plus /> Add an organization here
                </Button>
              </div>
            </div>
          </div>
        </SidebarSection>
      )}
      <SidebarSection className="space-y-3">
        {adding ? (
          <NewGroup
            {...adding}
            name={found?.length ? '' : query.trim()}
            onCancel={() => setAdding(undefined)}
            onAdd={(name, kind) => {
              const id = newId(desk, name)
              edit((desk) => addGroup(desk, { id, name, kind, room: adding.room }))
              onOpen(id)
            }}
          />
        ) : (
          <>
            <SearchInput
              icon
              aria-label="Find an organization to edit"
              placeholder="Name, service or room"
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
                { value: 'changed', label: 'Changed · ' + count },
              ]}
            />
            {filter === 'all' && (
              <div className="grid grid-cols-2 gap-2">
                <SelectField label="Type" value={kind} onChange={(e) => setKind(e.target.value as GroupKind | '')}>
                  <option value="">All types</option>
                  {kindOptions}
                </SelectField>
                <SelectField
                  label="Missing"
                  value={missing}
                  onChange={(e) => setMissing(e.target.value as MissingPart | '')}
                >
                  <option value="">Show all</option>
                  {(Object.keys(missingParts) as MissingPart[]).map((part) => (
                    <option key={part} value={part}>
                      {missingParts[part]}
                    </option>
                  ))}
                </SelectField>
              </div>
            )}
            <Button size="sm" variant="outline" className="w-full" onClick={() => setAdding({})}>
              <Plus /> Add organization
            </Button>
          </>
        )}
        {filter === 'changed' && !adding && (
          <div className="-mx-3">
            {changed
              .filter(({ name }) => name.toLowerCase().includes(asked))
              .map(({ id, name, gone }) => {
                const group = offices.group(id)
                return group && !gone ? (
                  row({ group })
                ) : (
                  <div key={id} className="flex items-center gap-2 px-3 py-3 text-sm">
                    <span className="min-w-0 flex-1 text-muted-foreground">
                      <span className="line-through">{name}</span>
                      {group && ' · UNBC’s own entry shows instead'}
                    </span>
                    <TextButton onClick={() => edit((desk) => revertGroup(desk, id))}>Put back</TextButton>
                  </div>
                )
              })}
            {!asked &&
              changedRooms(desk.draft).map((room) => {
                const [first] = desk.draft.order[room].now ?? desk.draft.order[room].was ?? []
                return (
                  <ResultRow
                    key={room}
                    title={'Order at ' + room}
                    subtitle={first && (offices.group(first)?.name ?? first) + ' first'}
                    onClick={() => onOpen(first)}
                  />
                )
              })}
            {!count && <p className="px-3 text-xs text-muted-foreground">Nothing has changed.</p>}
          </div>
        )}
        {filter === 'all' &&
          !adding &&
          found &&
          (found.length ? (
            <>
              {narrowed && (
                <p role="status" className="text-xs text-muted-foreground">
                  {plural(found.length, 'organization')}
                </p>
              )}
              <div className="-mx-3">{found.map(row)}</div>
            </>
          ) : (
            <p role="status" className="text-xs text-muted-foreground">
              {narrowed ? 'None match.' : 'No matches. You can add it as a new organization.'}
            </p>
          ))}
        {!found && !adding && filter === 'all' && (
          <p className="text-xs leading-5 text-muted-foreground">
            Choose an organization, or select its room on the map. People come from UNBC’s own profiles and are not
            edited here.
          </p>
        )}
      </SidebarSection>
      {filter === 'all' && !found && !adding && (
        <SidebarSection className="space-y-1">
          {(Object.keys(groupKinds) as GroupKind[]).map((kind) => {
            const groups = offices.ofKind(kind)
            return (
              <DisclosureRow
                key={kind}
                title={groupKinds[kind] + ' · ' + groups.length}
                defaultOpen={kind === 'student'}
                className="text-sm"
              >
                <div className="-mx-3">{groups.map((group) => row({ group }))}</div>
              </DisclosureRow>
            )
          })}
        </SidebarSection>
      )}
    </>
  )
}

/** "5 rooms · 2 floors", or nothing where the room's own number says it all. */
function roomCount(offices: Offices, entry: OfficeEntry) {
  const rooms = entry.group?.rooms?.length ?? 0
  if (rooms < 2) return undefined
  const floors = offices.floorsOf(entry).length
  return <Badge>{rooms + ' rooms' + (floors > 1 ? ' · ' + floors + ' floors' : '')}</Badge>
}

const kindNames = Object.keys(groupKinds) as GroupKind[]
const kindOptions = kindNames.map((kind) => (
  <option key={kind} value={kind}>
    {groupKinds[kind]}
  </option>
))

function NewGroup({
  room,
  name: start,
  onAdd,
  onCancel,
}: {
  room?: string
  name: string
  onAdd: (name: string, kind: GroupKind) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(start)
  const [kind, setKind] = useState<GroupKind>('student')
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onAdd(name.trim(), kind)
      }}
    >
      <h3 className="text-sm font-semibold">{room ? 'New organization at ' + room : 'New organization'}</h3>
      <FormField label="Name">
        <input autoFocus className={FORM_INPUT_CLASS} value={name} onChange={(e) => setName(e.target.value)} />
      </FormField>
      <SelectField label="Type" value={kind} onChange={(e) => setKind(e.target.value as GroupKind)}>
        {kindOptions}
      </SelectField>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!name.trim()}>
          Add
        </Button>
        <Button size="sm" type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

type FormProps = {
  campus: EditorCampus
  desk: Desk
  offices: Offices
  group: ReviewedGroup
  wrong: Problem[]
  edit: Edit
  selected?: OfficePlace
  picking: boolean
  onPick: (take?: (place: OfficePlace) => boolean) => void
  onOpen: (id?: string) => void
  onShow: (place: OfficePlace) => void
  onFind: (rooms: readonly OfficePlace[]) => void
  onView: (id: string) => void
}

function Form(props: FormProps) {
  const { desk, offices, group, wrong, edit, onOpen, onView } = props
  const { id } = group
  const rooms = group.rooms ?? []
  const errorOf = (field: string) => wrong.find((p) => p.id === id && p.field === field)?.message
  const set = (field: keyof ReviewedGroup, value: unknown, typed = false) =>
    edit((desk) => changeGroup(desk, id, { [field]: value }), typed ? id + '/' + field : undefined)
  const field = (key: 'name' | 'short' | 'url' | 'note' | 'place') => ({
    className: FORM_INPUT_CLASS,
    value: group[key] ?? '',
    onChange: (e: { target: { value: string } }) => set(key, e.target.value, true),
  })
  const inFile = desk.file.groups.some((g) => g.id === id)
  const fromPages = !inFile && desk.packet.groups.some((g) => g.id === id)
  const changed =
    id in desk.draft.groups ||
    Object.values(desk.draft.order).some(({ was, now }) => was?.includes(id) || now?.includes(id))
  const parts = offices.partsOf(id).length
  const parents = useMemo(
    () =>
      possibleParents(
        (Object.keys(groupKinds) as GroupKind[]).flatMap((kind) => offices.ofKind(kind)),
        id,
      )
        .map((g) => ({ id: g.id, label: g.name, detail: g.short }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [offices, id],
  )
  const top = useRef<HTMLDivElement>(null)
  // The list may have been scrolled far down.
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <>
      <SidebarSection className="space-y-3">
        <div ref={top} className="flex items-center justify-between gap-2">
          <TextButton onClick={() => onOpen()}>
            <ArrowLeft className="size-3.5" /> All organizations
          </TextButton>
          <TextButton tone="muted" onClick={() => onView(id)}>
            <Eye className="size-3.5" /> View as a visitor
          </TextButton>
        </div>
        <div className="flex items-center gap-2">
          <Logo group={group} small className="size-8 shrink-0" />
          <h2 className="min-w-0 text-base font-semibold">{group.name || 'No name yet'}</h2>
        </div>
        {fromPages && (
          <p className="text-xs leading-5 text-muted-foreground">
            This entry comes from UNBC’s own pages. What you change here is kept when they are read again.
          </p>
        )}
        <SelectedRoom {...props} />
      </SidebarSection>
      <Rooms {...props} />
      <SidebarSection title="Details" className="space-y-3">
        <FormField label="Name" error={errorOf('name')}>
          <input {...field('name')} />
        </FormField>
        <FormField
          label="Second name"
          description="Its short form or everyday name. Shown first."
          error={errorOf('short')}
        >
          <input {...field('short')} />
        </FormField>
        <SelectField
          label="Type"
          value={group.kind}
          error={errorOf('kind')}
          onChange={(e) => set('kind', e.target.value)}
        >
          {kindOptions}
        </SelectField>
        <FormField
          label="Website"
          description="Needed. Without its own, use its page on UNBC’s site."
          error={errorOf('url')}
        >
          <input {...field('url')} type="url" inputMode="url" placeholder="https://" />
        </FormField>
        <Links
          links={group.links ?? []}
          error={errorOf('links')}
          onChange={(links, typed) => edit((desk) => changeGroup(desk, id, { links }), typed && id + '/links/' + typed)}
        />
        <HoursFields
          value={group.hours}
          error={errorOf('hours')}
          onChange={(hours, typed) => edit((desk) => changeGroup(desk, id, { hours }), typed && id + '/hours/' + typed)}
        />
        <Words
          label="Other search words"
          value={group.aka ?? []}
          error={errorOf('aka')}
          onChange={(words) => set('aka', words, true)}
        />
        <div>
          <SearchableSelectField
            label="Part of"
            allLabel="Nothing else"
            value={group.parent ?? null}
            options={parents}
            onValueChange={(parent) => set('parent', parent ?? undefined)}
          />
          <FieldError>{errorOf('parent')}</FieldError>
        </div>
        <LogoField
          logo={group.logo}
          error={errorOf('logo')}
          onChange={(logo) =>
            edit((desk) => changeGroup(desk, id, { logo, ...(!logo && group.show === 'logo' && { show: undefined }) }))
          }
        />
        <IconField
          icon={group.icon}
          error={errorOf('icon')}
          onChange={(icon) =>
            edit((desk) => changeGroup(desk, id, { icon, ...(!icon && group.show === 'icon' && { show: undefined }) }))
          }
        />
        <SelectField
          label="Show on the map as"
          description={
            rooms.length
              ? 'At its main room, with its name under a logo or an icon.'
              : 'It needs a room to show on the map.'
          }
          value={group.show ?? ''}
          error={errorOf('show')}
          onChange={(e) => set('show', e.target.value || undefined)}
        >
          <option value="">
            {markerOf({ ...group, show: undefined })
              ? 'Its icon'
              : group.together
                ? 'Its name, on each floor'
                : 'Its rooms’ own labels'}
          </option>
          <option value="logo" disabled={!group.logo}>
            Logo
          </option>
          <option value="icon" disabled={!group.icon}>
            Icon
          </option>
          <option value="name">Name</option>
        </SelectField>
        <FormField label="Note" error={errorOf('note')}>
          <textarea {...field('note')} rows={3} />
        </FormField>
        {(!rooms.length || group.place) && (
          <FormField
            label="Where it is, in words"
            description="Shown when no room is known, such as “Online” or “Terrace campus”."
            error={errorOf('place')}
          >
            <input {...field('place')} />
          </FormField>
        )}
      </SidebarSection>
      <SidebarSection className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!changed} onClick={() => edit((desk) => revertGroup(desk, id))}>
          <Undo2 /> Undo changes to this one
        </Button>
        {!fromPages && (
          <ConfirmRemoveButton
            label={'Remove ' + group.name}
            question={'Remove ' + (group.short ?? group.name) + '?'}
            detail={
              (offices.peopleIn(id).length
                ? 'UNBC’s pages list people in it, so a plain entry made from them stays.'
                : 'Its rooms stay on the map.') +
              (parts ? ' ' + plural(parts, 'entry is', 'entries are') + ' part of it and will stand alone.' : '')
            }
            onConfirm={() => {
              edit((desk) => removeGroup(desk, id))
              onOpen()
            }}
          >
            Remove
          </ConfirmRemoveButton>
        )}
      </SidebarSection>
    </>
  )
}

function FieldError({ children }: { children?: string }) {
  return children ? (
    <p role="alert" className="mt-1 text-xs leading-4 text-destructive">
      {children}
    </p>
  ) : null
}

const wordsIn = (text: string) =>
  text
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean)

/** A list typed with commas. A comma just typed stays until its word follows. */
function Words({
  label,
  value,
  error,
  onChange,
}: {
  label: string
  value: string[]
  error?: string
  onChange: (words: string[]) => void
}) {
  const [typed, setTyped] = useState('')
  const listed = value.join(', ')
  return (
    <FormField label={label} description="Put a comma between them. Not shown to visitors." error={error}>
      <textarea
        rows={2}
        className={FORM_INPUT_CLASS}
        value={wordsIn(typed).join(', ') === listed ? typed : listed}
        onChange={(e) => {
          setTyped(e.target.value)
          onChange(wordsIn(e.target.value))
        }}
      />
    </FormField>
  )
}

function LogoField({ logo, error, onChange }: { logo?: string; error?: string; onChange: (logo?: string) => void }) {
  const [open, setOpen] = useState(false)
  const choice = 'relative grid h-14 place-items-center rounded-md border bg-white p-1 hover:border-primary'
  const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <FormField label="Logo" group error={error}>
      <div className="flex items-center gap-3">
        {logo ? (
          <>
            <Logo group={{ logo }} className="h-12 max-w-32" />
            <span className="flex items-center gap-1.5">
              <Logo group={{ logo }} small className="size-8" /> in lists
            </span>
          </>
        ) : (
          <span className="text-sm">None</span>
        )}
        <Button size="xs" variant="outline" className="ml-auto" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : logo ? 'Change' : 'Choose'}
        </Button>
      </div>
      {open && (
        <div className="mt-2 grid grid-cols-4 gap-2">
          <button
            type="button"
            aria-pressed={!logo}
            className={cn('grid h-14 place-items-center rounded-md border text-xs hover:border-primary', focus)}
            onClick={() => onChange()}
          >
            None
          </button>
          {logoNames.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === logo}
              aria-label={name.replace(/-/g, ' ')}
              title={name.replace(/-/g, ' ')}
              className={cn(choice, focus, name === logo && 'ring-2 ring-primary')}
              onClick={() => onChange(name)}
            >
              <Logo group={{ logo: name }} className="max-h-12 max-w-full border-0" />
              {name === logo && (
                <Check className="absolute right-0.5 top-0.5 size-4 rounded-full bg-primary p-0.5 text-primary-foreground" />
              )}
            </button>
          ))}
        </div>
      )}
    </FormField>
  )
}

function IconField({
  icon,
  error,
  onChange,
}: {
  icon?: ReviewedGroup['icon']
  error?: string
  onChange: (icon?: ReviewedGroup['icon']) => void
}) {
  const [open, setOpen] = useState(false)
  const Chosen = icon && placeIcons[icon]?.icon
  const choice =
    'grid h-9 place-items-center rounded-md border hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
  return (
    <FormField label="Icon" group description="Used where there is no logo." error={error}>
      <div className="flex items-center gap-3 text-sm text-foreground">
        {Chosen ? (
          <span className="flex items-center gap-2">
            <Chosen className="size-5" /> {placeIcons[icon].label}
          </span>
        ) : (
          'None'
        )}
        <Button size="xs" variant="outline" className="ml-auto" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : icon ? 'Change icon' : 'Choose icon'}
        </Button>
      </div>
      {open && (
        <div className="mt-2 grid grid-cols-6 gap-1.5">
          <button type="button" aria-pressed={!icon} className={cn(choice, 'text-xs')} onClick={() => onChange()}>
            None
          </button>
          {(Object.keys(placeIcons) as (keyof typeof placeIcons)[]).map((name) => {
            const { icon: Icon, label } = placeIcons[name]
            return (
              <button
                key={name}
                type="button"
                aria-pressed={name === icon}
                aria-label={label}
                title={label}
                className={cn(choice, name === icon && 'border-primary bg-primary text-primary-foreground')}
                onClick={() => onChange(name)}
              >
                <Icon className="size-4" />
              </button>
            )
          })}
        </div>
      )}
    </FormField>
  )
}

type Link = NonNullable<ReviewedGroup['links']>[number]

/** Pages besides the website, each with what it is for. */
function Links({
  links,
  error,
  onChange,
}: {
  links: readonly Link[]
  error?: string
  onChange: (links: Link[], typed?: string) => void
}) {
  const set = (at: number, patch: Partial<Link>) =>
    onChange(
      links.map((link, i) => (i === at ? { ...link, ...patch } : link)),
      at + '/' + Object.keys(patch)[0],
    )
  return (
    <FormField
      label="More links"
      group
      description="Such as a booking form, a menu or a club’s own page."
      error={error}
    >
      <div className="space-y-2">
        {links.map(({ title, url }, at) => {
          const name = title || 'link ' + (at + 1)
          return (
            <div key={at} className="flex items-start gap-1 rounded-md border p-2">
              <div className="min-w-0 flex-1 space-y-1">
                <input
                  className={FORM_INPUT_CLASS}
                  aria-label={'Title of link ' + (at + 1)}
                  placeholder="Title"
                  value={title}
                  onChange={(e) => set(at, { title: e.target.value })}
                />
                <input
                  className={FORM_INPUT_CLASS}
                  type="url"
                  inputMode="url"
                  aria-label={'Address of link ' + (at + 1)}
                  placeholder="https://"
                  value={url}
                  onChange={(e) => set(at, { url: e.target.value })}
                />
              </div>
              <div className="flex flex-col">
                {links.length > 1 && (
                  <MoveButtons
                    name={name}
                    at={at}
                    of={links.length}
                    onMove={(by) => {
                      const next = [...links]
                      next.splice(at + by, 0, ...next.splice(at, 1))
                      onChange(next)
                    }}
                  />
                )}
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="hover:text-danger"
                  aria-label={'Remove ' + name}
                  title="Remove"
                  onClick={() => onChange(links.filter((_, i) => i !== at))}
                >
                  <X />
                </Button>
              </div>
            </div>
          )
        })}
        <Button size="xs" variant="outline" onClick={() => onChange([...links, { title: '', url: '' }])}>
          <Plus /> Add link
        </Button>
      </div>
    </FormField>
  )
}

/** Offers the room chosen on the map, without leaving the form. */
function SelectedRoom({ offices, group, edit, selected, picking }: FormProps) {
  if (!selected || picking) return null
  const number = placeNumber(selected)
  if (!isRoomNumber(number) || group.rooms?.some(({ room }) => samePlace(offices.placeOf(room), selected))) return null
  const others = whoIsAt(offices, selected, group.id)
  return (
    <div className="space-y-2 rounded-lg border bg-muted p-3">
      <div className="text-sm font-semibold">{[number, where(selected)].filter(Boolean).join(' · ')}</div>
      <p className="text-xs text-muted-foreground">
        {describe(selected)}
        {others && <span className="block">Here now: {others}</span>}
      </p>
      <Button
        size="sm"
        className="w-full"
        title={'Add ' + number + ' to ' + group.name}
        onClick={() => edit((desk) => addRoom(desk, group.id, number))}
      >
        <Plus />
        <span className="truncate">
          Add {number} to {group.short ?? group.name}
        </span>
      </Button>
    </div>
  )
}

function Rooms(props: FormProps) {
  const { offices, group, wrong, edit, selected, picking, onPick, onFind } = props
  const { id } = group
  const rooms = group.rooms ?? []
  const [said, setSaid] = useState('')
  const [missed, setMissed] = useState<string>()
  // One press shows all its rooms on a floor.
  const shown = offices.group(id)
  const found = shown ? offices.floorsOf({ group: shown }) : []
  const problems = wrong.filter((p) => p.id === id && p.field === 'rooms')
  const wrongIn = (field: string) => wrong.find((p) => p.id === id && p.field === field)?.message
  const unplaced = problems.filter((p) => !rooms.some(({ room }) => p.message.includes(room)))
  const stop = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape') onPick()
  })
  useEffect(() => {
    if (!picking) return
    const press = (event: KeyboardEvent) => stop(event)
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [picking])
  const add = (number: string) => {
    edit((desk) => addRoom(desk, id, number))
    setSaid(number + ' added')
  }
  // A room several groups share, once each however many of its numbers this one has.
  const shared = [...new Set(rooms.flatMap(({ room }) => offices.placeOf(room) ?? []))].flatMap((place) => {
    const groups = offices.at(place).flatMap((entry) => entry.group ?? [])
    return groups.length > 1 ? [{ number: placeNumber(place), groups }] : []
  })
  return (
    <>
      <SidebarSection
        title={
          rooms.length
            ? 'Rooms · ' + rooms.length + (found.length > 1 ? ' on ' + found.length + ' floors' : '')
            : 'Rooms'
        }
        className="space-y-3"
      >
        <p role="status" className="sr-only">
          {said}
        </p>
        {rooms.length > 0 && (
          <ol className="space-y-2">
            {rooms.map((room, i) => (
              <RoomRow
                key={room.room}
                {...props}
                room={room}
                at={i}
                here={samePlace(offices.placeOf(room.room), selected)}
                error={problems.find((p) => p.message.includes(room.room))?.message}
                onMove={(by) => {
                  edit((desk) => moveRoom(desk, id, room.room, by))
                  setSaid(room.room + (i + by === 0 ? ' is now the main room' : ' is now number ' + (i + by + 1)))
                }}
                onRemove={() => {
                  edit((desk) => removeRoom(desk, id, room.room))
                  setSaid(room.room + ' removed')
                }}
              />
            ))}
          </ol>
        )}
        {unplaced.map((p) => (
          <FieldError key={p.message}>{p.message}</FieldError>
        ))}
        {rooms.length > 1 && found.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Find its rooms on the map">
            {found.map((places, i) => (
              <Button key={i} size="xs" variant="outline" onClick={() => onFind(places)}>
                <MapPin /> {found.length > 1 ? where(places[0]) + ' · ' + plural(places.length, 'room') : 'Find on map'}
              </Button>
            ))}
          </div>
        )}
        {picking ? (
          <InlineAlert title="Select a room on the map">
            <p role="status">
              {missed
                ? missed + ' has no room number. Select another.'
                : 'It is added to ' + (group.short ?? group.name) + '. Press Escape to stop.'}
            </p>
            <TextButton onClick={() => onPick()}>Cancel</TextButton>
          </InlineAlert>
        ) : (
          <AddRoom
            {...props}
            add={add}
            pick={() => {
              setMissed(undefined)
              onPick((place) => {
                const number = placeNumber(place)
                if (isRoomNumber(number)) add(number)
                else setMissed(describe(place))
                return isRoomNumber(number)
              })
            }}
          />
        )}
        <CheckboxField
          label="Show these rooms as one place"
          description={
            rooms.length < 2
              ? 'Needs two rooms or more.'
              : 'Choosing any of them on the map shows them all. Every room keeps its own number.'
          }
          disabled={rooms.length < 2}
          checked={!!group.together}
          onCheckedChange={(on) =>
            edit((desk) => changeGroup(desk, id, { together: on, ...(!on && { front: undefined }) }))
          }
        />
        <FieldError>{wrongIn('together')}</FieldError>
        {group.together && (
          <>
            <SelectField
              label="Front room"
              description="Searching for any of these rooms, or choosing one on the map, leads to the front room."
              value={group.front ?? ''}
              onChange={(e) => edit((desk) => changeGroup(desk, id, { front: e.target.value }))}
            >
              <option value="">None. Each room is found by itself.</option>
              {rooms.map(({ room }) => (
                <option key={room} value={room}>
                  {room}
                </option>
              ))}
            </SelectField>
            <FieldError>{wrongIn('front')}</FieldError>
          </>
        )}
      </SidebarSection>
      {shared.map(({ number, groups }) => (
        <SidebarSection key={number} title={'Order at ' + number} className="space-y-2">
          <p className="text-xs leading-5 text-muted-foreground">
            Several share this room. The first is listed first when someone selects it.
          </p>
          <ol className="divide-y rounded-lg border">
            {groups.map((g, i) => {
              const move = (by: number) => {
                edit((desk) =>
                  moveInOrder(
                    desk,
                    number,
                    groups.map((g) => g.id),
                    g.id,
                    by,
                  ),
                )
                setSaid(g.name + ' is now number ' + (i + by + 1) + ' at ' + number)
              }
              return (
                <li key={g.id} className="flex items-center gap-1 px-3 py-1.5 text-sm">
                  <span className={cn('min-w-0 flex-1', g.id === id && 'font-semibold')}>
                    {i + 1}. {g.short ?? g.name}
                  </span>
                  <MoveButtons name={g.name + ' at ' + number} at={i} of={groups.length} onMove={move} />
                </li>
              )
            })}
          </ol>
          {wrong
            .filter((p) => p.field === 'order' && p.message.includes(number))
            .map((p) => (
              <FieldError key={p.message}>{p.message}</FieldError>
            ))}
        </SidebarSection>
      ))}
    </>
  )
}

function MoveButtons({ name, at, of, onMove }: { name: string; at: number; of: number; onMove: (by: number) => void }) {
  // A disabled button would lose the keyboard's place when its row reaches the end.
  const step = (by: number) => {
    const possible = at + by >= 0 && at + by < of
    return { 'aria-disabled': !possible, onClick: () => possible && onMove(by) }
  }
  return (
    <>
      <Button
        size="icon-xs"
        variant="ghost"
        className="aria-disabled:opacity-50"
        aria-label={'Move ' + name + ' up'}
        title="Move up"
        {...step(-1)}
      >
        <ArrowUp />
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        className="aria-disabled:opacity-50"
        aria-label={'Move ' + name + ' down'}
        title="Move down"
        {...step(1)}
      >
        <ArrowDown />
      </Button>
    </>
  )
}

const sourceNames = { page: 'Published page', drawing: 'Floor drawing', reported: 'Reported by someone' }
const sourceKind = (source: string) => (source === 'drawing' || source === 'reported' ? source : 'page')

function RoomRow({
  offices,
  group,
  edit,
  onShow,
  room,
  at,
  here,
  error,
  onMove,
  onRemove,
}: FormProps & {
  room: ReviewedRoom
  at: number
  /** Chosen on the map. */
  here: boolean
  error?: string
  onMove: (by: number) => void
  onRemove: () => void
}) {
  const number = room.room
  const rooms = group.rooms ?? []
  const place = offices.placeOf(number)
  const others = place && whoIsAt(offices, place, group.id)
  const [page, setPage] = useState('')
  const kind = sourceKind(room.source)
  const set = (patch: Partial<ReviewedRoom>, field?: string) =>
    edit((desk) => changeRoom(desk, group.id, number, patch), field && group.id + '/' + number + '/' + field)
  // Directions can only start from or end at a room in the public list.
  const doors = rooms.filter((other) => {
    const door = other.room !== number && offices.placeOf(other.room)
    return other.room === room.enter || (door && !('number' in door))
  })
  return (
    <li className={cn('rounded-lg border p-3', here && 'border-selected-border bg-selected')}>
      <div className="flex items-center gap-1">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="text-sm font-semibold">{number}</span>
          {at === 0 && rooms.length > 1 && <Badge tone="info">Main</Badge>}
        </span>
        {rooms.length > 1 && <MoveButtons name={number} at={at} of={rooms.length} onMove={onMove} />}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={'Show ' + number + ' on the map'}
          title="Show on the map"
          disabled={!place}
          onClick={() => place && onShow(place)}
        >
          <MapPin />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={'Remove ' + number}
          title="Remove"
          className="hover:text-danger"
          onClick={onRemove}
        >
          <X />
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {place ? [where(place), describe(place)].filter(Boolean).join(' · ') : 'Not on the map'}
        {others && <span className="block">Also here: {others}</span>}
      </p>
      <FieldError>{error}</FieldError>
      <DisclosureRow
        title="About this room"
        summary={[room.what, sourceNames[kind]].filter(Boolean).join(' · ')}
        defaultOpen={!!error}
        className="text-xs"
        contentClassName="space-y-3"
      >
        <FormField label="What it is">
          <input
            className={FORM_INPUT_CLASS}
            placeholder="Office, studio, front desk…"
            value={room.what ?? ''}
            onChange={(e) => set({ what: e.target.value }, 'what')}
          />
        </FormField>
        <SelectField
          label="How we know"
          value={kind}
          onChange={(e) => {
            if (kind === 'page') setPage(room.source)
            set({ source: e.target.value === 'page' ? page : e.target.value })
          }}
        >
          {Object.entries(sourceNames).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {kind === 'page' && (
          <FormField label="Page address">
            <input
              className={FORM_INPUT_CLASS}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={room.source}
              onChange={(e) => set({ source: e.target.value }, 'source')}
            />
          </FormField>
        )}
        {doors.length > 0 && (
          <SelectField
            label="Walk to"
            description="The room directions lead to, when this one is reached through it."
            value={room.enter ?? ''}
            onChange={(e) => set({ enter: e.target.value })}
          >
            <option value="">This room</option>
            {doors.map((other) => (
              <option key={other.room} value={other.room}>
                {other.room}
              </option>
            ))}
          </SelectField>
        )}
      </DisclosureRow>
    </li>
  )
}

function AddRoom({
  campus,
  offices,
  group,
  add,
  pick,
}: FormProps & { add: (number: string) => void; pick: () => void }) {
  const [query, setQuery] = useState('')
  const has = new Set((group.rooms ?? []).map(({ room }) => room))
  // Numbers are published as 6-352 and drawn as 06-352.
  const asked = query.trim().replace(/^(\d)\s*-/, '0$1-')
  const found = asked
    ? [...findModelRooms(campus.modelRooms, asked), ...searchMapPlaces(campus, asked)]
        .filter((place) => isRoomNumber(placeNumber(place)) && !has.has(placeNumber(place)))
        .slice(0, 6)
    : []
  const take = (number: string) => {
    setQuery('')
    add(number)
  }
  return (
    <div className="space-y-2">
      <SearchInput
        icon
        aria-label="Add a room"
        placeholder="Add a room, such as 6-352"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onClear={() => setQuery('')}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setQuery('')
          if (e.key !== 'Enter') return
          e.preventDefault()
          const exact = found.find((place) => placeNumber(place) === asked.toUpperCase())
          const only = exact ?? (found.length === 1 ? found[0] : undefined)
          if (only) take(placeNumber(only))
        }}
      />
      {found.length > 0 && (
        <div className="overflow-hidden rounded-lg border" role="group" aria-label="Rooms to add">
          {found.map((place) => (
            <ResultRow
              key={where(place) + placeNumber(place)}
              title={placeNumber(place)}
              subtitle={whoIsAt(offices, place) || describe(place)}
              trailing={where(place)}
              onClick={() => take(placeNumber(place))}
            />
          ))}
        </div>
      )}
      {asked && !found.length && (
        <p role="status" className="text-xs text-muted-foreground">
          {has.has(asked.toUpperCase()) ? 'That room is already here.' : 'No room on the map matches.'}
        </p>
      )}
      <Button size="sm" variant="outline" className="w-full" onClick={pick}>
        <MousePointerClick /> Pick on map
      </Button>
    </div>
  )
}
