/**
 * The photo workplace (`?view=photos&desk=…`): the photo as large as there is room for, the map, the table of photos
 * and the form, as panels under a ribbon, to go through many photos one after another. It has the same library, answers
 * and form as the photo map (`PhotoPages.tsx`), and stands in for its sidebar's *Place by hand* where there is room.
 */
import { lazy, Suspense, useCallback, useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { CommandButton } from '@/components/interfaces/CommandButton'
import type { Opened } from '@/components/interfaces/stepTool'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import type { CommandState } from '@/components/interfaces/workspaceKit'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { SidebarSection } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToggleRow } from '@/components/ui/toggle-row'
import { TileBarePane, TilePane } from '@/components/ui/tiled-workspace'
import type { Storey } from '../../mapFloors'
import { coloursFor } from '../colourings'
import { FixForm } from '../FixForm'
import type { HandDraft } from '../handPlacing'
import { floorOf, levelName, levels, type LibraryPhoto, type PhotoLevel } from '../library'
import { AskSomeone } from '../PlaceByHand'
import { serverAt } from '../photoServer'
import { PlaceForm } from '../PlaceForm'
import type { LibraryPages } from '../PhotoLibrary'
import { PhotoLibraryMap } from '../PhotoLibraryMap'
import { PhotoWords } from '../PhotoWords'
import { SecondLook } from '../SecondLook'
import type { Picking } from '../ThingForm'
import type { Marking } from '../useBesideNotes'
import { useChecked } from '../useChecked'
import { useCorrection } from '../useCorrection'
import { useBuildingNumbers } from '../useBuildingNumbers'
import { useAnswer } from '../usePlacing'
import { floorHint } from '../walks'
import {
  around,
  deskListNames,
  deskLists,
  mapUseOf,
  nextAt,
  nextWaiting,
  onFloorMap,
  photosOn,
  readDeskList,
  staying,
  type DeskList,
  type MapUse,
} from './deskList'
import { BesidePane } from './BesidePane'
import { keyName, type KeyedCommand } from './deskKeys'
import { PhotoPane } from './PhotoPane'
import { PhotoTable } from './PhotoTable'
import { DESK_TOOL, type DeskCommand } from './tool'
import { useDeskKeys, useKeyPresses } from './useDeskKeys'
import { useFullPhoto } from './useFullPhoto'

const KeysDialog = lazy(() => import('./KeysDialog'))
const PICK: Picking = { what: 'photo' }
const NOTHING: readonly never[] = []
const COLOURS = coloursFor('side')
const nothing = () => undefined
/** What the map can show: the campus from above, or a floor that is drawn. */
const FLOORS = levels.filter((level) => level !== 'indoors')
export default function PhotoDesk(pages: LibraryPages) {
  return <StepToolGate tool={DESK_TOOL}>{(opened) => <Desk {...pages} opened={opened} />}</StepToolGate>
}

function Desk({
  library,
  photos,
  ground,
  placing,
  search,
  opened,
}: LibraryPages & { opened: Opened<typeof DESK_TOOL> }) {
  const { urls, change, reading, notes } = library
  const workspace = useStepWorkspace(DESK_TOOL, opened)
  const { step } = workspace
  const form = useId()
  const [numbered, setNumbered] = useBuildingNumbers()
  const [params, setParams] = useSearchParams()
  const list = readDeskList(params.get('desk'))
  const waiting = useMemo(() => photosOn(list, photos, placing.placed), [list, photos, placing.placed])
  /** All that were on the list since it was opened. */
  const [seen, setSeen] = useState<{ list: DeskList; ids: ReadonlySet<string> }>({ list, ids: new Set() })
  if (seen.list !== list) setSeen({ list, ids: new Set(waiting.map(({ id }) => id)) })
  else if (waiting.some(({ id }) => !seen.ids.has(id)))
    setSeen({ list, ids: new Set([...seen.ids, ...waiting.map(({ id }) => id)]) })
  const onList = useMemo(() => staying(list, photos, waiting, seen.ids), [list, photos, waiting, seen.ids])
  const answered = useMemo(() => {
    const still = new Set(waiting.map(({ id }) => id))
    return new Set(onList.flatMap(({ id }) => (still.has(id) ? [] : [id])))
  }, [waiting, onList])
  /** The table's own order, while it is open. */
  const [shown, setShown] = useState<readonly LibraryPhoto[]>()
  const steps = useMemo(() => {
    if (!shown) return onList
    // The table tells of its rows a moment after they change.
    const now = new Map(onList.map((photo) => [photo.id, photo]))
    return shown.flatMap(({ id }) => now.get(id) ?? [])
  }, [shown, onList])
  const asked = params.get('photo')
  const photo = photos.find(({ id }) => id === asked) ?? steps[0]
  const [was, setWas] = useState(0)
  const { at, before, after } = around(steps, photo?.id, was)
  if (at >= 0 && at !== was) setWas(at)

  const go = useCallback(
    (next: { desk?: DeskList; photo?: string }) =>
      setParams(
        () => {
          const now = new URLSearchParams(window.location.search)
          // A link that asks for the photos one by one opens here, and is then this page's own.
          now.delete('hand')
          now.set('desk', next.desk ?? readDeskList(now.get('desk')))
          if (next.photo) now.set('photo', next.photo)
          else now.delete('photo')
          return now
        },
        { replace: true },
      ),
    [setParams],
  )
  const open = (next?: LibraryPhoto) => next && go({ photo: next.id })

  const full = useFullPhoto(photo?.id)
  const url = photo && (full ?? urls.get(photo.id))
  const { answer, asPlaced } = useAnswer(photo, placing, ground)
  const correction = useCorrection(photo, change)
  const placingNow = step === 'place'
  const busy = !!reading || search.looking !== undefined
  const tick = useChecked(change, correction)
  /** A person checked its place: it stays until the tick is taken back. */
  const checked = photo?.check === 'checked' && !!photo.camera
  const [marking, setMarking] = useState<Marking>({ open: false })
  /** The photo under the pointer in the strip of those around the open one. */
  const [hint, setHint] = useState<string>()
  // The bar to draw with stays from photo to photo. The note that was open, and the hint, are of the one before.
  const [marked, setMarked] = useState(photo?.id)
  if (marked !== photo?.id) {
    setMarked(photo?.id)
    setMarking(({ open }) => ({ open }))
    setHint(undefined)
  }
  const beside = params.has('beside')
  /** What the map is for on each list, once it was said. */
  const [uses, setUses] = useState<Partial<Record<DeskList, MapUse>>>({})
  const use = uses[list] ?? mapUseOf(list)
  const viewing = use === 'view'
  const setUse = (next: MapUse) => {
    setUses((was) => ({ ...was, [list]: next }))
    if (next === 'place' && !placingNow) workspace.showStep('place')
  }
  /** The floor on the map is that of the open photo, until another one is looked at. */
  const [looked, setLooked] = useState<{ of?: string; floor: Storey | null }>()
  const floor = viewing && looked && looked.of === photo?.id ? looked.floor : (floorOf(asPlaced?.level) ?? null)
  const setFloor = (level: PhotoLevel) => {
    if (viewing || !answer) setLooked({ of: photo?.id, floor: floorOf(level) ?? null })
    // Where it is being placed, that is the photo's floor.
    else say({ level, levelSaid: true })
  }
  const mapped = useMemo(() => onFloorMap(photos, floor), [photos, floor])
  /** The map takes a click as the place of the open photo. */
  const taking = placingNow && !viewing && !checked && !!photo
  /** Turned or moved against the model. It is kept with the rest of the answer, so its form is brought up. */
  const say = (patch: Partial<HandDraft>) => {
    if (!answer || checked || busy) return
    placing.say({ ...answer.draft, ...patch }, patch.at ? undefined : answer.named)
    if (!placingNow) workspace.showStep('place')
  }
  const mark = (next: Marking) => {
    setMarking(next)
    if (next.open && step !== 'fix') workspace.showStep('fix')
  }
  const canSave = placingNow && !busy && !!answer?.draft.at

  /** The next that waits for an answer. After the last one this one stays open. */
  const goOn = ({ id }: LibraryPhoto) => nextWaiting(steps, id, (one) => !answered.has(one)) ?? id
  function save() {
    if (!photo || !answer || !canSave) return
    if (placing.save(photo, answer)) go({ photo: goOn(photo) })
  }
  const showBeside = (on: boolean) =>
    setParams(
      () => {
        const now = new URLSearchParams(window.location.search)
        if (on) now.set('beside', 'pane')
        else now.delete('beside')
        return now
      },
      { replace: true },
    )
  /** The matching page has the same panels, and comes back to this list. */
  const match = ({ id }: LibraryPhoto) => setParams({ view: 'photo', photos: id, desk: list })
  const [keysOpen, setKeysOpen] = useState(false)
  const [keys, setKeys] = useDeskKeys()
  function run(id: DeskCommand) {
    if (id === 'previous') open(before)
    else if (id === 'next') open(after)
    else if (id === 'save') save()
    else if (id === 'numbers') setNumbered(!numbered)
    else if (id === 'view') setUse(viewing ? 'place' : 'view')
    else if (id === 'match' && photo) match(photo)
    else if (id === 'others') placing.setOthersToo(!placing.othersToo)
    else if (id === 'cannot' && photo) {
      if (placing.cannot(photo)) go({ photo: goOn(photo) })
    } else if (id === 'keys') setKeysOpen(true)
    else if (id === 'beside') showBeside(!beside)
  }
  const none = { disabled: !photo, reason: 'No photo is open.' }
  const shortcut = (id: KeyedCommand) => keys[id] && keyName(keys[id])
  const withArrow = (id: KeyedCommand, arrow: string) => [shortcut(id), arrow].filter(Boolean).join(' or ')
  const commandStates: Record<DeskCommand, CommandState> = {
    previous: { disabled: !before, shortcut: withArrow('previous', '←') },
    next: { disabled: !after || after === photo, shortcut: withArrow('next', '→') },
    save: {
      disabled: !canSave,
      reason: placingNow ? 'Say first where it was taken.' : 'Open Place first.',
      shortcut: [shortcut('save'), 'Enter'].filter(Boolean).join(' or '),
    },
    cannot: { ...none, shortcut: shortcut('cannot'), label: photo?.cannotPlace ? 'It can be placed' : undefined },
    numbers: { pressed: numbered, shortcut: shortcut('numbers') },
    view: { pressed: viewing, shortcut: shortcut('view') },
    others: {
      pressed: viewing || placing.othersToo,
      disabled: viewing,
      reason: 'They are all on the map while you view the photos.',
      shortcut: shortcut('others'),
    },
    match: {
      disabled: !url || !!photo?.pano || placing.answers.size > 0,
      reason: photo?.pano
        ? 'A panorama has no single view to match.'
        : placing.answers.size
          ? 'Save or undo first: a place that is not saved yet would be lost.'
          : 'Its picture is not here.',
    },
    beside: {
      pressed: beside,
      disabled: !beside && !asPlaced?.camera,
      reason: 'It needs a place and a direction first.',
      shortcut: shortcut('beside'),
    },
    keys: {},
  }
  useKeyPresses(keys, (id) => {
    if (!commandStates[id].disabled) run(id)
  })

  const button = (id: DeskCommand, primary = false) => (
    <CommandButton
      id={id}
      state={commandStates[id]}
      surface="sidebar"
      presentation={{ emphasis: primary ? 'primary' : undefined, className: 'px-3' }}
      onRun={run}
    />
  )
  const picker = (className: string) => (
    <StyledSelect
      aria-label="Photos to go through"
      className={className}
      value={list}
      onChange={(event) => go({ desk: event.target.value as DeskList })}
    >
      {deskListNames.map((name) => (
        <option key={name} value={name}>
          {deskLists[name]} ({photosOn(name, photos, placing.placed).length.toLocaleString()})
        </option>
      ))}
    </StyledSelect>
  )
  const count = at >= 0 ? `${(at + 1).toLocaleString()} of ${steps.length.toLocaleString()}` : undefined
  const nobody = (
    <p className="p-3 text-sm">
      {list === 'unplaced'
        ? 'Every photo has a place, or was said to have none.'
        : 'No photos on this list. Choose another list above.'}
    </p>
  )
  const back = (
    <Button variant="ghost" size="icon-xs" touchSize="default" asChild>
      <Link
        to={`?view=photos${photo ? `&photo=${encodeURIComponent(photo.id)}${beside ? '&beside=pane' : ''}` : ''}`}
        aria-label="Back to the photo map"
      >
        <ArrowLeft />
      </Link>
    </Button>
  )
  return (
    <>
      <StepWorkspace
        state={workspace}
        back={back}
        place={deskLists[list]}
        status={
          reading
            ? `${reading.doing} photos…`
            : placing.placed.length
              ? `${placing.placed.length} placed now`
              : (count ?? 'No photo open')
        }
        notice={workspaceNotice(notes.length ? { text: notes[0], error: true } : undefined)}
        widgets={{ list: picker('h-7 w-56 text-xs') }}
        states={commandStates}
        presentations={{ save: { captionFrom: 'lg', emphasis: 'primary' } }}
        onCommand={run}
        steps={{
          place:
            photo && answer ? (
              <>
                <PlaceForm
                  id={form}
                  photo={photo}
                  answer={answer}
                  busy={busy || checked}
                  goesOn
                  onDraft={placing.say}
                  onSave={save}
                >
                  {/* So that Enter in a field keeps it: the button itself runs the command. */}
                  <button type="submit" hidden />
                  {button('save', true)}
                  {button('cannot')}
                </PlaceForm>
                {asPlaced?.camera && (
                  <SidebarSection>
                    <ToggleRow
                      label="I checked this place"
                      active={checked}
                      disabled={busy}
                      onClick={() => {
                        // What was checked is what is seen, so an answer that waits is kept first.
                        if (placing.answers.has(photo.id)) placing.save(photo, answer)
                        tick(photo)
                      }}
                    />
                  </SidebarSection>
                )}
                <SecondLook
                  placed={placing.placed}
                  search={search}
                  urls={urls}
                  open={photo.id}
                  busy={busy}
                  onChoose={(id) => go({ photo: id })}
                />
                {serverAt && (
                  <SidebarSection>
                    <AskSomeone />
                  </SidebarSection>
                )}
              </>
            ) : (
              nobody
            ),
          about: photo ? (
            <SidebarSection title="About it" className="space-y-2">
              <PhotoWords
                key={photo.id}
                photo={photo}
                hint={floorHint(photo, photos)}
                busy={busy}
                onChange={(patch) => change(photo.id, patch)}
              />
            </SidebarSection>
          ) : (
            nobody
          ),
          fix: photo ? (
            <SidebarSection title="Correction">
              <FixForm
                key={photo.id}
                correction={correction}
                onDraw={
                  asPlaced?.camera && !(beside && marking.open)
                    ? () => {
                        if (!beside) showBeside(true)
                        setMarking({ open: true })
                      }
                    : undefined
                }
                onNote={
                  asPlaced?.camera &&
                  ((note) => {
                    if (!beside) showBeside(true)
                    setMarking({ open: true, note })
                  })
                }
              />
            </SidebarSection>
          ) : (
            nobody
          ),
        }}
        views={{
          photo: beside ? (
            <BesidePane
              photo={asPlaced}
              photos={photos}
              count={count}
              url={url}
              urls={urls}
              locked={busy || checked}
              correction={correction}
              marking={marking}
              onMarking={mark}
              onTurn={say}
              onOpen={(id) => go({ photo: id })}
              onStand={({ photo: { camera, level } }) => {
                if (!camera || !answer) return
                const { lng, lat, bearing, pitch, roll } = camera
                say({ at: { lng, lat }, bearing, pitch, roll, level: answer.draft.level ?? level })
              }}
              onHint={setHint}
              onUndo={photo && placing.answers.has(photo.id) ? () => placing.forget(photo.id) : undefined}
            >
              {nobody}
            </BesidePane>
          ) : (
            <PhotoPane photo={photo} url={url} count={count}>
              {nobody}
            </PhotoPane>
          ),
          map: (
            <TilePane
              title="Map"
              aside={
                viewing
                  ? undefined
                  : checked
                    ? 'A person checked this place'
                    : taking
                      ? answer?.draft.at
                        ? 'Click again to move it'
                        : 'Click where it was taken'
                      : undefined
              }
              actions={
                <SegmentedControl<MapUse>
                  label="What the map is for"
                  size="sm"
                  className="ml-2"
                  value={use}
                  onChange={setUse}
                  options={[
                    { value: 'view', label: 'View photos' },
                    { value: 'place', label: 'Place this one' },
                  ]}
                />
              }
            >
              {() => (
                <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
                  <div className="absolute left-2 top-2 z-10">
                    <StyledSelect
                      aria-label="Floor on the map"
                      className="h-8 w-32 bg-background text-xs shadow-sm"
                      value={floor ?? 'outdoors'}
                      disabled={!viewing && (busy || checked)}
                      onChange={(event) => setFloor(event.target.value as PhotoLevel)}
                    >
                      {FLOORS.map((level) => (
                        <option key={level} value={level}>
                          {levelName(level)}
                        </option>
                      ))}
                    </StyledSelect>
                  </div>
                  <PhotoLibraryMap
                    photos={viewing || placing.othersToo ? mapped : NOTHING}
                    storey={floor}
                    walks={NOTHING}
                    things={NOTHING}
                    urls={urls}
                    colouring={COLOURS}
                    showSeen={false}
                    chosen={asPlaced}
                    named={answer?.named?.id}
                    shots={NOTHING}
                    onShot={nothing}
                    picking={taking ? PICK : undefined}
                    locked={!taking || busy}
                    hint={beside ? photos.find(({ id }) => id === hint) : undefined}
                    half={false}
                    onChoose={(ids) => {
                      const id = nextAt(ids, photo?.id)
                      if (id) go({ photo: id })
                    }}
                    onChooseThing={nothing}
                    onPlace={(to) => taking && answer && !busy && placing.move(answer, to)}
                    onPlaceThing={nothing}
                    onLine={nothing}
                    onTurn={(bearing) => answer && placing.turn(answer, { bearing })}
                    overlays={[
                      {
                        id: 'others',
                        label: 'Other photos',
                        checked: viewing || placing.othersToo,
                        disabled: viewing,
                        onCheckedChange: placing.setOthersToo,
                      },
                    ]}
                  />
                </div>
              )}
            </TilePane>
          ),
          table: (
            <TileBarePane title="Table">
              {(fullscreen) => (
                <PhotoTable
                  photos={onList}
                  label={deskLists[list]}
                  urls={urls}
                  open={photo?.id}
                  answered={answered}
                  loading={!library.photos}
                  titleBar={fullscreen}
                  onOpen={(id) => go({ photo: id })}
                  onShown={setShown}
                />
              )}
            </TileBarePane>
          ),
        }}
      />
      {keysOpen && (
        <Suspense>
          <KeysDialog keys={keys} onChange={setKeys} onClose={() => setKeysOpen(false)} />
        </Suspense>
      )}
    </>
  )
}
