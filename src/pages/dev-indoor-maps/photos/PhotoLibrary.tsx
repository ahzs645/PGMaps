/**
 * The campus photo map (`?view=photos`): every photo in the library where it was taken and the way it looks, with ways
 * to add more and to place them. The library is the person's own and stays in this browser, or on their own server.
 */
import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Images, Plus, ScanLine, Sparkles } from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS, type MapSectionLayoutProps } from '@/components/layout/MapSectionLayout'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useRead } from '@/lib/state/web/hooks'
import { photoModel } from '../campusPhotoScene'
import { picturePixels } from '../campusPhotoFile'
import { groundAtom } from '../state/web'
import { cameraFromAlike, findAlike, type Alike } from './alike'
import { LIBRARY_FILES } from './importFiles'
import { JoinServer } from './JoinServer'
import {
  byTime,
  eyeHeight,
  filtered,
  isMatched,
  isTrusted,
  noFilter,
  sideOf,
  stateOf,
  tickedCheck,
  type LibraryPhoto,
  type PhotoCamera,
} from './library'
import { photoFile } from './libraryStore'
import { server } from './photoServer'
import type { BesidePlace } from './BesideModel'
import { PhotoDetails } from './PhotoDetails'
import { PhotoLibraryMap, type Colouring } from './PhotoLibraryMap'
import { PhotoFilters, PhotoList } from './PhotoList'
import { SEEN_REACH } from './seenArea'
import { ServerViews } from './ServerViews'
import { ThingForm, type Picking } from './ThingForm'
import { ahead, filteredThings, isToDo, toDo, type Thing, type ThingKind } from './things'
import { ToDoList } from './ToDoList'
import { usePhotoLibrary } from './usePhotoLibrary'
import { floorHint, walksOf } from './walks'

/** Three.js comes with it, so it waits until it is asked for. */
const BesideModel = lazy(() => import('./BesideModel'))

const BY_HAND = 'Placed by hand'
const FROM_ALIKE = 'Worked out from photos alike'
/** Degrees across, for a photo whose lens is not known. */
const LENS = 65
/** Photos sent to the matching page together: a strip a person can still look over. */
const TOGETHER = 12

/** Where the arrow keys already have work to do. */
const ARROWS = [
  'input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"], [role="slider"]',
  // But not the large window of one photo, which goes from photo to photo itself.
  '[role="dialog"]:not(:has([data-photo-steps]))',
].join()
type MobileSheetState = NonNullable<MapSectionLayoutProps['mobileSnapTo']>
type Asked = 'photo' | 'thing' | 'list' | 'beside'

export default function PhotoLibrary() {
  const terrain = useRead(groundAtom)
  const ground = terrain.data
  const library = usePhotoLibrary(ground)
  const { pictures, urls, reading, notes } = library
  const photos = useMemo(() => byTime(library.photos ?? []), [library.photos])
  const things = useMemo(() => library.things ?? [], [library.things])
  const [params, setParams] = useSearchParams()
  const [filter, setFilter] = useState(noFilter)
  const [walk, setWalk] = useState('')
  const [thingFilter, setThingFilter] = useState(toDo)
  const [showThings, setShowThings] = useState(true)
  const [showSeen, setShowSeen] = useState(false)
  /** The photos of one spot on the map, to choose from. */
  const [here, setHere] = useState<readonly string[]>()
  /** The sheet under the map, on a phone. */
  const [sheetState, setSheetState] = useState<MobileSheetState>()
  /** The large window was opened from the pane, and goes back to it. */
  const [overPane, setOverPane] = useState(false)
  const [colouring, setColouring] = useState<Colouring>('side')
  const [picking, setPicking] = useState<Picking>()
  /** Something being added, not on the list yet. */
  const [draft, setDraft] = useState<Thing>()
  const [lastKind, setLastKind] = useState<ThingKind>('path')
  const [found, setFound] = useState<ReadonlyMap<string, readonly Alike[]>>(new Map())
  /** Cameras worked out while comparing, for photos opened one by one. */
  const solved = useRef(new Map<string, PhotoCamera>())
  /** Each photo as it was when it was ticked as checked here, for when the tick is taken back. */
  const ticked = useRef(new Map<string, LibraryPhoto>())
  const [looking, setLooking] = useState<number>()
  const [trying, setTrying] = useState<string>()
  const [trouble, setTrouble] = useState('')
  const search = useRef<AbortController>(undefined)
  useEffect(() => () => search.current?.abort(), [])
  const busy = !!reading || !!trying
  const chosen = photos.find(({ id }) => id === params.get('photo'))
  const thing = draft ?? things.find(({ id }) => id === params.get('thing'))
  const onList = params.get('list') === 'todo'
  const beside = !!chosen && params.has('beside') && (params.get('beside') === 'window' ? 'window' : 'pane')
  const walks = useMemo(() => walksOf(photos), [photos])
  const onWalk = walks.find(({ id }) => id === walk)
  const shown = useMemo(() => filtered(onWalk?.photos ?? photos, filter), [photos, onWalk, filter])
  const listed = useMemo(() => (here ? shown.filter(({ id }) => here.includes(id)) : shown), [shown, here])
  const shownThings = useMemo(() => filteredThings(things, onList ? thingFilter : toDo), [things, onList, thingFilter])

  // Back on the list, what was open is in view again.
  const [last, setLast] = useState('')
  const [lastThing, setLastThing] = useState('')
  function open(next: Partial<Record<Asked, string>>, leave: readonly Asked[] = []) {
    if (chosen) setLast(chosen.id)
    if (thing) setLastThing(thing.id)
    setPicking(undefined)
    setDraft(undefined)
    setTrouble('')
    setParams(
      () => {
        const now = new URLSearchParams(window.location.search)
        for (const key of leave) now.delete(key)
        for (const [key, value] of Object.entries(next)) now.set(key, value)
        return now
      },
      { replace: true },
    )
  }
  const choose = (id?: string) => (id ? open({ photo: id }, ['thing']) : open({}, ['photo', 'thing', 'beside']))
  /** The photos to step through: those on the list, or all when the open one is not on it. */
  const steps = chosen && !listed.includes(chosen) ? photos : listed
  const at = chosen ? steps.indexOf(chosen) : -1
  const step = (by: 1 | -1) => {
    const next = steps[at + by]
    if (next) choose(next.id)
  }
  const onArrow = useEffectEvent((event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!by || !chosen || thing || picking || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.target instanceof Element && event.target.closest(ARROWS)) return
    // Before the map takes the key to move itself.
    event.preventDefault()
    event.stopPropagation()
    step(by)
  })
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onArrow(event)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [])

  /** Something new, first put a few metres before the camera. */
  function missing(photo: LibraryPhoto) {
    setLastThing('')
    setDraft({
      id: crypto.randomUUID(),
      kind: lastKind,
      state: 'to add',
      ...(photo.camera && { at: ahead(photo.camera) }),
      ...(photo.level && { level: photo.level }),
      photos: [photo.id],
    })
    setPicking({ what: 'thing' })
  }
  const changeThing = (patch: Partial<Thing>) => {
    if (!thing) return
    const next = { ...thing, ...patch }
    if (draft) setDraft(next)
    else library.putThing(next)
  }
  const placeThing = ({ lng, lat }: { lng: number; lat: number }) => {
    changeThing({ at: [lng, lat], line: undefined })
    // A new one can be put right with another click.
    if (!draft) setPicking(undefined)
  }
  function place(photo: LibraryPhoto, { lng, lat }: { lng: number; lat: number }) {
    setPicking(undefined)
    const altitudeMeters = eyeHeight(photo.level, ground?.([lng, lat]))
    const { camera } = photo
    library.change(photo.id, {
      camera: camera
        ? { ...camera, lng, lat, ...(photo.how === BY_HAND && { altitudeMeters }) }
        : { lng, lat, altitudeMeters, bearing: 0, pitch: 0, roll: 0, hfov: LENS },
      how: BY_HAND,
      check: 'rough',
      points: undefined,
    })
  }

  /** The photos a new one is compared with: all that are matched. Only the ones near it are read. */
  const withPlace = (list: readonly LibraryPhoto[]) =>
    list.flatMap((photo) => {
      const picture = isMatched(photo) && !photo.pano && pictures.get(photo.id)
      return picture ? [{ photo, picture }] : []
    })
  const among = withPlace(photos)
  const lost = useMemo(
    () => shown.filter((photo) => !isMatched(photo) && !photo.pano && pictures.has(photo.id)),
    [shown, pictures],
  )
  /** The next to match on the model. Its outside is what is searched, so photos from indoors are left out. */
  const next = lost.filter((photo) => stateOf(photo) === 'phone' && sideOf(photo) !== 'indoors').slice(0, TOGETHER)
  async function look(asked: readonly LibraryPhoto[]) {
    const control = new AbortController()
    search.current = control
    setTrouble('')
    setLooking(0)
    try {
      await findAlike(
        asked.map((photo) => ({ photo, picture: pictures.get(photo.id)! })),
        among,
        {
          async found(id, alike, camera) {
            setFound((was) => new Map(was).set(id, alike))
            if (camera) solved.current.set(id, camera.camera)
            const photo = asked.length > 1 && asked.find((one) => one.id === id)
            if (photo && alike.length) await settle(photo, alike, camera)
          },
          progress: setLooking,
          signal: control.signal,
        },
      )
    } catch (error) {
      if (!control.signal.aborted)
        setTrouble(error instanceof Error ? error.message : 'The photos could not be compared.')
    } finally {
      setLooking(undefined)
    }
  }
  async function solve(photo: LibraryPhoto, { photo: other }: Alike) {
    const picture = pictures.get(photo.id)
    const reference = pictures.get(other.id)
    if (!picture || !reference || !other.camera || other.level !== 'outdoors') return null
    return cameraFromAlike(
      photoModel('main', ground),
      { pixels: await picturePixels(picture), hfov: photo.camera?.hfov },
      { pixels: await picturePixels(reference), camera: other.camera },
      new AbortController().signal,
    ).catch(() => null)
  }
  /**
   * Among many, only a camera that the points left out agree with is used without asking, and only one measured from a
   * photo that is good itself. It is still a rough match.
   */
  async function settle(
    photo: LibraryPhoto,
    alike: readonly Alike[],
    known?: { camera: PhotoCamera; from: LibraryPhoto },
  ) {
    const sound = alike.find((one) => isTrusted(one.photo))
    const onModel = known || !sound ? null : await solve(photo, sound)
    const camera = known?.camera ?? (onModel?.agrees ? onModel.camera : undefined)
    const from = known?.from ?? sound?.photo
    if (!camera || !from) return
    library.change(photo.id, {
      camera,
      level: photo.level ?? from.level,
      how: FROM_ALIKE,
      check: 'rough',
      points: undefined,
    })
  }
  async function take(photo: LibraryPhoto, alike: Alike) {
    const other = alike.photo
    if (!other.camera) return
    setTrying(other.id)
    setTrouble('')
    try {
      const camera = solved.current.get(photo.id) ?? (await solve(photo, alike))?.camera
      library.change(photo.id, {
        camera: camera ?? other.camera,
        level: photo.level ?? other.level,
        building: photo.building ?? other.building,
        how: camera ? FROM_ALIKE : 'Beside a photo alike',
        check: 'rough',
        points: undefined,
      })
    } finally {
      setTrying(undefined)
    }
  }
  async function openFile(id: string) {
    const file = await photoFile(id).catch(() => undefined)
    if (!file) return setTrouble('The photo could not be opened.')
    // A browser that cannot show the file itself still has the small picture.
    const url = URL.createObjectURL(/hei[cf]/i.test(file.name + file.type) ? (pictures.get(id) ?? file) : file)
    window.open(url, '_blank', 'noopener')
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const add = (
    <FileButton
      multiple
      variant="default"
      size="sm"
      label="Add photos or a library file"
      accept={LIBRARY_FILES}
      disabled={!library.ready || busy || terrain.loading}
      onFiles={(files) => void library.add(files)}
    >
      <Plus /> Add photos
    </FileButton>
  )
  const status = reading && (
    <div className="flex items-center justify-between gap-2">
      <p role="status" className="text-xs">
        {reading.of ? `${reading.doing} ${reading.done} of ${reading.of}…` : `${reading.doing} files…`}
      </p>
      {reading.doing === 'Reading' && (
        <Button size="xs" variant="outline" onClick={library.stop}>
          Stop
        </Button>
      )}
    </div>
  )
  const photoList = (
    <PhotoList
      shown={listed}
      here={!!here}
      urls={urls}
      colouring={colouring}
      last={last}
      alike={(id) => !!found.get(id)?.length}
      onChoose={choose}
      onShowAll={() => {
        if (here) return setHere(undefined)
        setFilter(noFilter)
        setWalk('')
      }}
    />
  )
  const list = here ? (
    photoList
  ) : (
    <>
      <SidebarSection className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {add}
          {(!!photos.length || !!things.length) && (
            <ActionMenu
              label="Save the library"
              align="start"
              triggerClassName="inline-flex h-9 w-auto items-center gap-1.5 rounded-md border px-3 text-sm"
              trigger={
                <>
                  <Download className="size-4" /> Save
                </>
              }
              items={[
                {
                  id: 'details',
                  label: 'Places, notes and to-do list',
                  description: 'One small file. Keep it beside the photos.',
                  onSelect: () => void library.save('details'),
                },
                {
                  id: 'all',
                  label: 'Everything, with the photos',
                  description: 'One archive that opens here again.',
                  onSelect: () => void library.save('all'),
                },
                {
                  id: 'table',
                  label: 'Table for a spreadsheet',
                  description: 'A row a photo. It can be added back.',
                  onSelect: () => void library.save('table'),
                },
                !!things.length && {
                  id: 'to-do table',
                  label: 'To-do list for a spreadsheet',
                  description: 'A row for each thing seen.',
                  onSelect: () => void library.save('to-do table'),
                },
                !!things.length && {
                  id: 'to-do map',
                  label: 'To-do list for a map editor',
                  description: 'GeoJSON, with a place for each thing.',
                  onSelect: () => void library.save('to-do map'),
                },
              ]}
            />
          )}
        </div>
        {status}
        <JoinServer disabled={busy} />
        <ServerViews />
      </SidebarSection>
      {!!notes.length && (
        <InlineAlert tone="warning" title="Adding photos" className="mx-3 my-2">
          {notes.slice(0, 5).map((note) => (
            <p key={note}>{note}</p>
          ))}
          {notes.length > 5 && <p>And {notes.length - 5} more.</p>}
        </InlineAlert>
      )}
      {(!!photos.length || !!things.length) && (
        <SidebarSection className="space-y-2">
          <SegmentedControl
            label="Show the photos or the to-do list"
            value={onList ? 'todo' : 'photos'}
            onChange={(value) => (value === 'todo' ? open({ list: 'todo' }) : open({}, ['list']))}
            options={[
              { value: 'photos', label: `Photos (${photos.length})` },
              { value: 'todo', label: `To do (${things.filter(isToDo).length})` },
            ]}
          />
          {!!things.length && (
            <ToggleRow label="To-do pins on the map" active={showThings} onClick={() => setShowThings(!showThings)} />
          )}
          {!!photos.length && (
            <ToggleRow
              label="Ground the photos look over"
              description={`As far as ${SEEN_REACH} m, walls left aside`}
              active={showSeen}
              onClick={() => setShowSeen(!showSeen)}
            />
          )}
        </SidebarSection>
      )}
      {library.photos && !photos.length && !things.length && !reading && (
        <SidebarSection title="Start here" className="space-y-1 text-sm">
          <p>Add photos, a library file, or both. A folder downloaded from Google Drive works as it is.</p>
          <p>A whole walk can be added at once, a thousand photos too. It can be stopped and gone on with later.</p>
          <p>A photo with a location goes on the map by itself. Others can be placed by hand or by photos alike.</p>
        </SidebarSection>
      )}
      {onList && (
        <ToDoList
          things={things}
          shown={shownThings}
          filter={thingFilter}
          urls={urls}
          last={lastThing}
          onFilter={setThingFilter}
          onChoose={(id) => open({ thing: id })}
          onRemoveAll={() => library.removeThings(things.map(({ id }) => id))}
        />
      )}
      {!onList && !!photos.length && (
        <>
          <PhotoFilters
            photos={photos}
            walks={walks}
            walk={onWalk ? walk : ''}
            filter={filter}
            colouring={colouring}
            onWalk={setWalk}
            onFilter={setFilter}
            onColouring={setColouring}
          />
          {!!lost.length && (
            <SidebarSection title={`Not matched yet · ${lost.length}`} icon={ScanLine} className="space-y-2">
              {looking === undefined ? (
                <div className="flex flex-wrap gap-2">
                  {!!among.length && (
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void look(lost)}>
                      <Sparkles /> Compare with matched photos
                    </Button>
                  )}
                  {!!next.length && (
                    <Button size="sm" variant="outline" asChild>
                      <Link to={`?view=photo&photos=${next.map(({ id }) => id).join()}`}>
                        <ScanLine /> Match {next.length === 1 ? 'one' : `the next ${next.length}`} to the model
                      </Link>
                    </Button>
                  )}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <p role="status" className="text-xs">
                    Comparing with matched photos… {Math.round(looking * 100)}%
                  </p>
                  <Button size="xs" variant="outline" onClick={() => search.current?.abort()}>
                    Stop
                  </Button>
                </div>
              )}
              {trouble && <p className="text-xs">{trouble}</p>}
            </SidebarSection>
          )}
          {photoList}
          {/* On a server it is everyone's: photos are removed one by one there. */}
          {!server && (
            <SidebarSection>
              <ConfirmRemoveButton
                label="Remove the library from this browser"
                disabled={!!reading}
                question={`Remove all ${photos.length} photos?`}
                detail="Their places and notes go with them. Save the library first to keep it."
                onConfirm={() => library.remove(photos.map(({ id }) => id))}
              >
                Remove library
              </ConfirmRemoveButton>
            </SidebarSection>
          )}
        </>
      )}
    </>
  )
  const stepper = chosen && steps.length > 1 && (
    <div role="group" aria-label="Go through the photos" className="flex items-center gap-1">
      <Button
        size="icon-xs"
        touchSize="default"
        variant="outline"
        aria-label="Photo before"
        disabled={at < 1}
        onClick={() => step(-1)}
      >
        <ChevronLeft />
      </Button>
      <Button
        size="icon-xs"
        touchSize="default"
        variant="outline"
        aria-label="Next photo"
        disabled={at === steps.length - 1}
        onClick={() => step(1)}
      >
        <ChevronRight />
      </Button>
      <span className="whitespace-nowrap px-1 text-xs tabular-nums text-muted-foreground">
        {at + 1} of {steps.length}
      </span>
    </div>
  )
  const besideIn = (place?: BesidePlace) => {
    if (place === 'window') setOverPane(beside === 'pane')
    if (place) open({ beside: place })
    else open({}, ['beside'])
  }
  const turn = (angles: { bearing: number; pitch?: number; roll?: number }) =>
    chosen?.camera &&
    library.change(chosen.id, {
      camera: { ...chosen.camera, ...angles },
      how: BY_HAND,
      check: 'rough',
      points: undefined,
    })
  const locked = busy || chosen?.check === 'checked'
  const sheet: { to: MobileSheetState; key: string } | undefined = picking
    ? { to: thing ? 'half' : 'collapsed', key: thing ? thing.id : 'picking' }
    : thing
      ? { to: 'half', key: thing.id }
      : beside
        ? { to: 'collapsed', key: 'beside' }
        : chosen
          ? { to: 'half', key: chosen.id }
          : here && { to: 'half', key: here.join() }
  return (
    <MapSectionLayout
      desktopSidebarWidth={340}
      sidebar={
        <MapSidebarShell
          title="Campus photo map"
          icon={Images}
          className={MAP_SIDEBAR_CLASS}
          subtitle="UNBC · Where each photo was taken"
          back={
            <Button variant="ghost" size="icon-xs" touchSize="default" asChild>
              <Link to="?" aria-label="Back to campus map">
                <ArrowLeft />
              </Link>
            </Button>
          }
        >
          {thing ? (
            <ThingForm
              key={thing.id}
              thing={thing}
              photos={photos}
              urls={urls}
              picking={picking}
              onPicking={setPicking}
              onChange={changeThing}
              onPhoto={choose}
              onBack={() => open({}, ['thing'])}
            >
              {draft ? (
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      library.putThing(draft)
                      setLastKind(draft.kind)
                      open({})
                    }}
                  >
                    <Plus /> Add to the to-do list
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => open({})}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <ConfirmRemoveButton
                  label="Remove this from the to-do list"
                  question="Remove this from the list?"
                  detail="Its photos stay."
                  onConfirm={() => {
                    open({}, ['thing'])
                    library.removeThings([thing.id])
                  }}
                >
                  Remove
                </ConfirmRemoveButton>
              )}
            </ThingForm>
          ) : chosen ? (
            <>
              {trouble && <InlineAlert tone="warning">{trouble}</InlineAlert>}
              <PhotoDetails
                key={chosen.id}
                photo={chosen}
                url={urls.get(chosen.id)}
                busy={busy}
                stepper={stepper}
                hint={floorHint(chosen, photos)}
                things={things}
                beside={beside}
                placing={picking?.what === 'photo'}
                alike={found.get(chosen.id)}
                looking={looking}
                placed={among.filter(({ photo }) => photo !== chosen).length}
                trying={trying}
                backTo={here ? 'Photos from here' : 'All photos'}
                onBack={() => choose()}
                onChange={(patch) => library.change(chosen.id, patch)}
                onChecked={() => {
                  library.change(chosen.id, { check: tickedCheck(chosen, ticked.current.get(chosen.id)) })
                  if (chosen.check !== 'checked') ticked.current.set(chosen.id, chosen)
                }}
                onPlacing={(on) => setPicking(on ? { what: 'photo' } : undefined)}
                onBeside={besideIn}
                onMissing={() => missing(chosen)}
                onThing={(id) => open({ thing: id })}
                onThingChange={library.putThing}
                onLook={() => void look([chosen])}
                onStop={() => search.current?.abort()}
                onUse={(alike) => void take(chosen, alike)}
                onOpen={() => void openFile(chosen.id)}
                onRemove={() => {
                  choose()
                  library.remove([chosen.id])
                }}
              />
            </>
          ) : (
            list
          )}
        </MapSidebarShell>
      }
      mobilePeekTitle={chosen ? (chosen.title ?? chosen.name) : 'Campus photo map'}
      mobilePeekSubtitle={
        picking
          ? picking.what === 'photo'
            ? 'Tap the map where it was taken'
            : 'Tap the map where it is'
          : chosen
            ? `${at + 1} of ${steps.length} photos`
            : photos.length
              ? `${listed.length} photos${here ? ' from here' : ''}`
              : 'Add your photos'
      }
      mobileInitialSheetState={photos.length ? 'collapsed' : 'half'}
      // On a phone a photo, the photos of a dot and the form come up when they are asked for. The model has the screen to
      // itself, and so has the map while a place is picked on it.
      mobileSnapTo={sheet?.to}
      mobileSnapKey={sheet?.key ?? 'photos'}
      onMobileSheetStateChange={setSheetState}
    >
      {/* The map is always the second of the two, so opening the model does not make it again. */}
      <div className="absolute inset-0 flex flex-col">
        {beside && (
          <Suspense
            fallback={
              <p role="status" className="p-4 text-sm">
                Opening the model…
              </p>
            }
          >
            <BesideModel
              // On a phone there is no room for it beside the form and the map that is clicked for it.
              className={thing ? 'h-3/5 max-md:hidden' : 'h-3/5 max-md:h-2/3'}
              photo={chosen}
              url={urls.get(chosen.id)}
              locked={locked}
              place={beside}
              steps={stepper}
              onEnlarge={() => besideIn('window')}
              onTurn={turn}
              onAdd={() => {
                // It is put on the map, which the window would cover.
                if (beside === 'window') besideIn('pane')
                missing(chosen)
              }}
              onClose={() => besideIn(beside === 'window' && overPane ? 'pane' : undefined)}
            />
          </Suspense>
        )}
        <FileDropTarget
          className="relative min-h-0 flex-1"
          label="Drop photos or a library file"
          disabled={busy || !library.ready}
          onFiles={(files) => void library.add(files)}
        >
          <PhotoLibraryMap
            photos={shown}
            walks={onWalk ? [onWalk] : walks}
            things={showThings ? shownThings : []}
            urls={urls}
            colouring={colouring}
            showSeen={showSeen}
            chosen={chosen}
            thing={thing}
            picking={picking}
            locked={locked}
            here={here?.[0]}
            half={sheetState === 'half'}
            onChoose={(ids) => {
              setHere(ids.length > 1 ? ids : undefined)
              choose(ids.length > 1 ? undefined : ids[0])
            }}
            onChooseThing={(id) => open({ thing: id })}
            onPlace={(to) => chosen && place(chosen, to)}
            onPlaceThing={placeThing}
            onLine={(points, done) => {
              if (!done) return setPicking({ what: 'line', points })
              changeThing({ line: points, at: undefined })
              setPicking(undefined)
            }}
            onTurn={(bearing) => turn({ bearing })}
          />
        </FileDropTarget>
      </div>
    </MapSectionLayout>
  )
}
