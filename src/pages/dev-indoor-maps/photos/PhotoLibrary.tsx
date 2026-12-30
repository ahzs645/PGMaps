/**
 * The campus photo map (`?view=photos`): every photo in the library where it was taken and the way it looks, with ways
 * to add more and to place them. The library is the person's own and stays in this browser, or on their own server.
 */
import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  Images,
  LayoutDashboard,
  Plus,
  ScanLine,
  Sparkles,
} from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS, type MapSectionLayoutProps } from '@/components/layout/MapSectionLayout'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { TextButton } from '@/components/ui/text-button'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { GroundHeight } from '../campusGround'
import type { Storey } from '../mapFloors'
import type { Alike } from './alike'
import { photosAround, type Around } from './around'
import { nextOf, waiting } from './handPlacing'
import { LIBRARY_FILES } from './importFiles'
import { JoinServer } from './JoinServer'
import {
  BY_HAND,
  eyeHeight,
  filtered,
  floorOf,
  isMatched,
  noFilter,
  sideOf,
  stateOf,
  tickedCheck,
  type LibraryPhoto,
} from './library'
import { FixList, type FixesShown } from './FixList'
import { photosToFix } from './fixes'
import { photoFile } from './libraryStore'
import { server, serverAddress, serverAt } from './photoServer'
import type { BesidePlace } from './BesideModel'
import { PhotoDetails } from './PhotoDetails'
import { coloursFor, onSides, overGround, unhidden, type Colouring, type Hidden } from './colourings'
import { PhotoLibraryMap } from './PhotoLibraryMap'
import { PhotoFilters, PhotoList } from './PhotoList'
import { PlaceByHand } from './PlaceByHand'
import type { Found, GapsSoFar } from './PhotoModel'
import { SEEN_REACH } from './seenArea'
import { readSpot, spotText, type AskedSpot } from './sight'
import { SpotPhotos } from './SpotPhotos'
import { PhotoGaps, type MapShot } from './PhotoGaps'
import { ServerViews } from './ServerViews'
import { ThingForm, type Picking } from './ThingForm'
import { ahead, filteredThings, isToDo, pointOf, thingsBy, toDo, type Thing, type ThingKind } from './things'
import { SecondLook } from './SecondLook'
import { ToDoList } from './ToDoList'
import { UnplacedList } from './UnplacedList'
import type { Marking } from './useBesideNotes'
import { useCorrection } from './useCorrection'
import { FROM_ALIKE, type AlikeSearch } from './useAlikeSearch'
import { useAnswer, type Placing } from './usePlacing'
import type { PhotoLibrary as Library } from './usePhotoLibrary'
import { floorHint, walksOf, type Walk } from './walks'

/** Three.js comes with it, so it waits until it is asked for. */
const PhotoModel = lazy(() => import('./PhotoModel'))

const FROM_BESIDE = 'From a photo taken beside it'
/** Changes of cameras that can be taken back. */
const MOST_BACK = 30
/** Photos sent to the matching page together: a strip a person can still look over. */
const TOGETHER = 12

/** Where the arrow keys already have work to do. */
const ARROWS = [
  'input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"], [role="slider"]',
  // But not the large window of one photo, which goes from photo to photo itself.
  '[role="dialog"]:not(:has([data-photo-steps]))',
].join()
type MobileSheetState = NonNullable<MapSectionLayoutProps['mobileSnapTo']>
type Asked = 'photo' | 'thing' | 'list' | 'beside' | 'spot' | 'hand'
const PICK_PHOTO: Picking = { what: 'photo' }
const NONE: readonly MapShot[] = []
const NO_PHOTOS: readonly LibraryPhoto[] = []
const NO_WALKS: readonly Walk[] = []
const NO_THINGS: readonly Thing[] = []
const NOT_FOUND_YET: Found = { sightings: [], waits: 'Opening the model…' }

/** What the pages of the library share (`PhotoPages.tsx`). */
export interface LibraryPages {
  library: Library
  /** Every photo, by time. */
  photos: readonly LibraryPhoto[]
  ground?: GroundHeight
  /** The heights of the ground are not here yet. */
  waits: boolean
  placing: Placing
  search: AlikeSearch
  /** Opens the photo workplace at a photo. None on a phone, which has no room for it. */
  onDesk?: (photo?: string) => void
}

export function PhotoLibrary({ library, photos, ground, waits, placing, search, onDesk }: LibraryPages) {
  const { pictures, urls, reading, notes } = library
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
  const [hidden, setHidden] = useState<Hidden>({})
  const colours = useMemo(() => coloursFor(colouring, ground), [colouring, ground])
  const heightOf = (photo: LibraryPhoto) => {
    if (colouring === 'sea') return photo.camera && `${Math.round(photo.camera.altitudeMeters)} m`
    const over = colouring === 'ground' ? overGround(photo, ground) : undefined
    return over === undefined ? undefined : `${over.toFixed(1)} m up`
  }
  const [picking, setPicking] = useState<Picking>()
  /** Something being added, not on the list yet. */
  const [draft, setDraft] = useState<Thing>()
  const [lastKind, setLastKind] = useState<ThingKind>('path')
  /** Each photo as it was when it was ticked as checked here, for when the tick is taken back. */
  const ticked = useRef(new Map<string, LibraryPhoto>())
  const { found, among, looking, trouble, setTrouble, look, stop } = search
  const [trying, setTrying] = useState<string>()
  const busy = !!reading || !!trying
  /**
   * `hand` asks a person where the photos that nothing could place were taken: `1` all of them, one after another, and
   * `photo` the open one alone. A link to someone else's server is joined first.
   */
  const joins = params.get('server')
  const byHand = params.has('hand') && !!photos.length && (!joins || serverAddress(joins) === serverAt)
  const oneByHand = byHand && params.get('hand') === 'photo'
  const { withAreas, setWithAreas, othersToo, setOthersToo } = placing
  const queue = useMemo(() => waiting(photos, withAreas), [photos, withAreas])
  const chosen = photos.find(({ id }) => id === params.get('photo')) ?? (byHand && !oneByHand ? queue[0] : undefined)
  const { answer: given, asPlaced: withAnswer } = useAnswer(chosen, placing, ground)
  const answer = byHand ? given : undefined
  const thing = draft ?? things.find(({ id }) => id === params.get('thing'))
  const onList = params.get('list') === 'todo'
  const onFixes = params.get('list') === 'fixes'
  const onUnplaced = params.get('list') === 'unplaced'
  const beside = !!chosen && params.has('beside') && (params.get('beside') === 'window' ? 'window' : 'pane')
  /** The way out of the surface that was clicked, which the address does not have. */
  const [clicked, setClicked] = useState<AskedSpot>()
  const spotAsked = params.get('spot')
  // `spot=thing` asks for the photos of the thing that is open.
  const sought = spotAsked === 'thing' && !draft ? thing : undefined
  const spot = useMemo((): AskedSpot | undefined => {
    if (clicked && spotText(clicked) === spotAsked) return clicked
    if (spotAsked !== 'thing') return readSpot(spotAsked)
    const at = sought && pointOf(sought)
    return at && sought.level && sought.level !== 'indoors' ? { ...at, floor: floorOf(sought.level) } : undefined
  }, [spotAsked, clicked, sought])
  const [seenIn, setSeenIn] = useState<Found>(NOT_FOUND_YET)
  /** The open photo's own panel is asked for, over the photos of the spot. */
  const [about, setAbout] = useState(false)
  const onSpotList = !!spot && !about && !draft
  const [gapsOn, setGapsOn] = useState<Storey>()
  const [gaps, setGaps] = useState<GapsSoFar>()
  const [shot, setShot] = useState<number>()
  const shots = useMemo(() => (gaps && 'shots' in gaps ? gaps.shots : NONE), [gaps])
  /** Only while the list that they are on is open. */
  const onGaps = !!gapsOn && !spot && !thing && !chosen && !onList && !onFixes && !onUnplaced && !here
  const walks = useMemo(() => walksOf(photos), [photos])
  const onWalk = walks.find(({ id }) => id === walk)
  const passed = useMemo(() => filtered(onWalk?.photos ?? photos, filter), [photos, onWalk, filter])
  const shown = useMemo(() => unhidden(passed, hidden, colouring, colours), [passed, hidden, colouring, colours])
  const [fixesShown, setFixesShown] = useState<FixesShown>('left')
  const toFix = useMemo(() => photosToFix(photos, fixesShown), [photos, fixesShown])
  const listed = useMemo(
    () => (onFixes ? toFix : onUnplaced ? queue : here ? shown.filter(({ id }) => here.includes(id)) : shown),
    [shown, here, onFixes, toFix, onUnplaced, queue],
  )
  const correction = useCorrection(chosen, library.change)
  const [marking, setMarking] = useState<Marking>({ open: false })
  const around = useMemo(() => (beside && chosen ? photosAround(chosen, photos) : []), [beside, chosen, photos])
  /** The photo that is pointed at in the strip of those around the open one. */
  const [hint, setHint] = useState<string>()
  /** Each camera as it was before it was moved here, the last one last. */
  const [moves, setMoves] = useState<readonly Pick<LibraryPhoto, 'id' | 'camera' | 'how' | 'check' | 'points'>[]>([])
  const move = (photo: LibraryPhoto, patch: Partial<LibraryPhoto>) => {
    const { id, camera, how, check, points } = photo
    setMoves((was) => [...was.slice(1 - MOST_BACK), { id, camera, how, check, points }])
    library.change(id, { check: 'rough', points: undefined, ...patch })
  }
  const back = moves.findLast(({ id }) => id === chosen?.id)
  const takeBack = () => {
    if (!back) return
    const { id, ...was } = back
    setMoves(moves.filter((one) => one !== back))
    library.change(id, was)
  }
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
    setHint(undefined)
    // The bar stays from photo to photo. The note that was open is of the one before.
    if (next.photo && next.photo !== chosen?.id) setMarking(({ open }) => ({ open }))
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
  const ofSpot = useMemo(() => (spot ? seenIn.sightings.map(({ photo }) => photo) : []), [spot, seenIn])
  const showsSpot = !!chosen && ofSpot.some(({ id }) => id === chosen.id)
  const choose = (id?: string) => {
    if (!id) return open({}, ['photo', 'thing', 'beside', 'spot'])
    // Another photo than those of the spot leaves the spot.
    if (!ofSpot.some((photo) => photo.id === id)) setAbout(false)
    open({ photo: id }, ofSpot.some((photo) => photo.id === id) ? [] : ['thing', 'spot'])
  }
  const ask = (next: AskedSpot | 'thing') => {
    setSeenIn(NOT_FOUND_YET)
    setAbout(false)
    if (next === 'thing') return open({ spot: next }, ['photo', 'beside'])
    setClicked(next)
    open({ spot: spotText(next) }, ['thing'])
  }
  /** The photos to step through: those of the spot or on the list, or all when the open one is on neither. */
  const steps = byHand
    ? oneByHand
      ? []
      : queue
    : showsSpot
      ? ofSpot
      : chosen && !listed.includes(chosen)
        ? photos
        : listed
  const at = chosen ? steps.findIndex(({ id }) => id === chosen.id) : -1
  const step = (by: 1 | -1) => {
    const next = steps[at + by]
    if (next) choose(next.id)
  }
  const onArrow = useEffectEvent((event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (
      !by ||
      !chosen ||
      (thing && !onSpotList) ||
      picking ||
      byHand ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return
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
  function missing(photo?: LibraryPhoto, there?: AskedSpot) {
    setLastThing('')
    setDraft({
      id: crypto.randomUUID(),
      kind: lastKind,
      state: 'to add',
      ...(there ? { at: [there.lng, there.lat] } : photo?.camera && { at: ahead(photo.camera) }),
      ...(there ? { level: there.floor ?? 'outdoors' } : photo?.level && { level: photo.level }),
      photos: photo ? [photo.id] : ofSpot.slice(0, 1).map(({ id }) => id),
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
    // Only its place is said here, not the way it looks.
    if (!camera) return library.change(photo.id, { spot: { lng, lat }, how: BY_HAND })
    move(photo, {
      camera: { ...camera, lng, lat, ...(photo.how === BY_HAND && { altitudeMeters }) },
      how: BY_HAND,
    })
  }
  /** Where a photo beside it stands, looking the same way, through its own lens. */
  function stand(photo: LibraryPhoto, { photo: other }: Around) {
    const { camera, level } = other
    if (!camera) return
    const { lng, lat, altitudeMeters, bearing, pitch, roll } = camera
    const hfov = photo.camera?.hfov ?? photo.phone?.hfov ?? camera.hfov
    move(photo, {
      camera: { lng, lat, altitudeMeters, bearing, pitch, roll, hfov },
      level: photo.level ?? level,
      how: FROM_BESIDE,
    })
  }

  const lost = useMemo(
    () =>
      shown.filter(
        (photo) => !isMatched(photo) && stateOf(photo) !== 'cannot' && !photo.pano && pictures.has(photo.id),
      ),
    [shown, pictures],
  )
  /** The next to match on the model. Its outside is what is searched, so photos from indoors are left out. */
  const next = lost.filter((photo) => stateOf(photo) === 'phone' && sideOf(photo) !== 'indoors').slice(0, TOGETHER)
  /** Photos that were just added, looked up among those with a place as soon as their pictures are here. */
  const [came, setCame] = useState<readonly string[]>()
  const [arrived, setArrived] = useState<{ placed: number; left: number }>()
  const lookUp = useEffectEvent((ids: readonly string[]) => {
    const asked = photos.filter(
      (photo) => ids.includes(photo.id) && !isMatched(photo) && !photo.pano && !photo.fix && pictures.has(photo.id),
    )
    if (asked.length && among.length) void look(asked, { came: setArrived })
  })
  useEffect(() => {
    if (came) lookUp(came)
  }, [came])
  async function addPhotos(files: File[]) {
    stop()
    setArrived(undefined)
    const ids = await library.add(files)
    if (ids.length) setCame(ids)
  }
  async function take(photo: LibraryPhoto, alike: Alike) {
    const other = alike.photo
    if (!other.camera) return
    setTrying(other.id)
    setTrouble('')
    try {
      const camera = await search.cameraBeside(photo, alike)
      move(photo, {
        camera: camera ?? other.camera,
        level: photo.level ?? other.level,
        building: photo.building ?? other.building,
        how: camera ? FROM_ALIKE : 'Beside a photo alike',
      })
    } finally {
      setTrying(undefined)
    }
  }
  /** Asks where the open photo was taken, alone. */
  const askByHand = () => {
    if (onDesk) return onDesk(chosen?.id)
    setHere(undefined)
    open({ hand: 'photo' }, ['thing', 'spot', 'beside', 'list'])
  }
  /** Asks about one of those with no place, and then about the next. It goes back to their list. */
  const placeFromList = (id: string) => {
    if (onDesk) return onDesk(id)
    setHere(undefined)
    open({ hand: '1', photo: id }, ['thing', 'spot', 'beside'])
  }
  const leaveByHand = () => open({}, oneByHand ? ['hand'] : ['hand', 'photo'])
  /** Goes on to the next that waits, or back to the one photo it was about. */
  function nextByHand(id: string) {
    if (oneByHand) return leaveByHand()
    const following = nextOf(queue, id)
    if (following) open({ photo: following })
    else open({}, ['photo'])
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
      disabled={!library.ready || busy || waits}
      onFiles={(files) => void addPhotos(files)}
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
      colours={colours}
      height={heightOf}
      last={last}
      alike={(id) => !!found.get(id)?.length}
      onChoose={choose}
      onShowAll={() => {
        if (here) return setHere(undefined)
        setFilter(noFilter)
        setHidden({})
        setWalk('')
      }}
    />
  )
  const areas = photos.filter((photo) => stateOf(photo) === 'area').length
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
          {onDesk && !!photos.length && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onDesk()}
              title="The photo large, beside the map, a table and a form"
            >
              <LayoutDashboard /> Workplace
            </Button>
          )}
        </div>
        {status}
        {looking !== undefined && came && !reading && (
          <div className="flex items-center justify-between gap-2">
            <p role="status" className="text-xs">
              Looking for where the new photos were taken… {Math.round(looking * 100)}%
            </p>
            <Button size="xs" variant="outline" onClick={stop}>
              Stop
            </Button>
          </div>
        )}
        {arrived && (
          <p role="status" className="text-xs">
            {arrived.placed} placed by themselves, {arrived.left} still to place.{' '}
            <TextButton onClick={() => open({ list: 'fixes' }, ['photo', 'thing', 'beside', 'spot'])}>
              Look them over
            </TextButton>
          </p>
        )}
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
          <TabBar
            stretch
            stacked
            label="Show the photos, those with no place, the to-do list or the corrections"
            value={onList ? 'todo' : onFixes ? 'fixes' : onUnplaced ? 'unplaced' : 'photos'}
            onChange={(value) => (value === 'photos' ? open({}, ['list']) : open({ list: value }))}
            options={[
              { value: 'photos', label: 'Photos', marker: photos.length.toLocaleString() },
              { value: 'unplaced', label: 'No place', marker: queue.length.toLocaleString() },
              { value: 'todo', label: 'To do', marker: things.filter(isToDo).length.toLocaleString() },
              { value: 'fixes', label: 'Corrections', marker: photosToFix(photos).length.toLocaleString() },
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
      {onFixes && (
        <FixList
          photos={photos}
          shown={toFix}
          state={fixesShown}
          urls={urls}
          last={last}
          onState={setFixesShown}
          onChoose={(id) => open({ photo: id, beside: 'pane' })}
        />
      )}
      {onUnplaced && !!photos.length && (
        <UnplacedList
          photos={queue}
          areas={areas}
          withAreas={withAreas}
          urls={urls}
          last={last}
          busy={busy}
          onAreas={setWithAreas}
          onChoose={placeFromList}
        />
      )}
      {!onList && !onFixes && !onUnplaced && !!photos.length && (
        <>
          <PhotoFilters
            photos={photos}
            walks={walks}
            walk={onWalk ? walk : ''}
            filter={filter}
            colouring={colouring}
            colours={colours}
            counted={colouring === 'side' ? passed : onSides(passed, hidden)}
            hidden={hidden}
            onHidden={setHidden}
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
                  <Button size="xs" variant="outline" onClick={stop}>
                    Stop
                  </Button>
                </div>
              )}
              {trouble && <p className="text-xs">{trouble}</p>}
            </SidebarSection>
          )}
          {among.length > 0 && (
            <PhotoGaps
              floor={gapsOn}
              gaps={gaps}
              shots={shots}
              chosen={shot}
              onFloor={(floor) => {
                setGapsOn(floor)
                setGaps(undefined)
                setShot(undefined)
              }}
              onChoose={setShot}
            />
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
  const stepper = chosen && steps.length > 1 && at >= 0 && (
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
  /** The open photo as the map has it: where a person is putting it, before that is kept. */
  const asPlaced = byHand ? withAnswer : chosen
  const besideIn = (place?: BesidePlace) => {
    if (place === 'window') setOverPane(beside === 'pane')
    if (place) open({ beside: place })
    else open({}, ['beside'])
  }
  const turn = (angles: { bearing: number; pitch?: number; roll?: number }) =>
    chosen?.camera && move(chosen, { camera: { ...chosen.camera, ...angles }, how: BY_HAND })
  /** Only the photo that is being placed is on the map. */
  const alone = !!chosen && !othersToo && (byHand || picking?.what === 'photo')
  const locked = busy || (!byHand && chosen?.check === 'checked')
  const sheet: { to: MobileSheetState; key: string } | undefined = byHand
    ? // A tap on the map sends the sheet down: it comes back, with the place to save.
      { to: 'half', key: ['hand', chosen?.id, answer?.draft.at?.lng, answer?.draft.at?.lat].join(' ') }
    : onSpotList
      ? { to: beside ? 'collapsed' : 'half', key: 'spot ' + spotAsked }
      : picking
        ? { to: thing ? 'half' : 'collapsed', key: thing ? thing.id : 'picking' }
        : thing
          ? { to: 'half', key: thing.id }
          : beside
            ? { to: 'collapsed', key: 'beside' }
            : chosen
              ? { to: 'half', key: chosen.id }
              : here && { to: 'half', key: here.join() }
  return (
    // The whole page, as a photo dropped beside the target would take the page's place in the browser.
    <FileDropTarget
      className="h-full"
      label="Drop photos, folders or a library file"
      hint="Each new photo is looked up among those that have a place"
      disabled={busy || !library.ready || waits}
      onPickedFiles={(files) => void addPhotos(files.map(({ file }) => file))}
      onError={() => setTrouble('The files could not be read. Try “Add photos”.')}
    >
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
            {byHand ? (
              <PlaceByHand
                photo={chosen}
                answer={answer}
                url={chosen && urls.get(chosen.id)}
                left={oneByHand ? undefined : queue.length}
                areas={areas}
                othersToo={othersToo}
                onOthers={setOthersToo}
                withAreas={withAreas}
                placed={
                  <SecondLook
                    placed={placing.placed}
                    search={search}
                    urls={urls}
                    open={chosen?.id}
                    busy={busy}
                    onChoose={(id) => open({ photo: id })}
                  />
                }
                busy={busy || looking !== undefined}
                stepper={stepper}
                backTo={oneByHand ? 'About the photo' : onUnplaced ? 'Photos with no place' : 'All photos'}
                onBack={leaveByHand}
                onAreas={setWithAreas}
                onDraft={placing.say}
                onSave={() => {
                  if (chosen && answer && placing.save(chosen, answer)) nextByHand(chosen.id)
                }}
                onSkip={
                  !oneByHand && chosen && queue.length > 1
                    ? () => {
                        placing.forget(chosen.id)
                        nextByHand(chosen.id)
                      }
                    : undefined
                }
                onCannot={() => {
                  if (chosen && placing.cannot(chosen)) nextByHand(chosen.id)
                }}
                onOpen={() => chosen && void openFile(chosen.id)}
              />
            ) : onSpotList && spot ? (
              <SpotPhotos
                key={spotAsked}
                spot={spot}
                found={seenIn}
                thing={sought}
                things={sought ? [] : thingsBy(spot, things)}
                urls={urls}
                open={chosen}
                backTo={sought ? 'Back' : chosen ? 'About the photo' : 'All photos'}
                onBack={() => open({}, sought ? ['spot', 'photo', 'beside'] : ['spot'])}
                onChoose={(id) => {
                  setAbout(false)
                  open({ photo: id, ...(!beside && { beside: 'pane' }) })
                }}
                onAbout={() => setAbout(true)}
                onThing={(id) => open({ thing: id }, ['spot', 'beside'])}
                onMissing={() => {
                  // The map is needed for it, which the large window covers.
                  if (beside === 'window') besideIn('pane')
                  missing(chosen, spot)
                }}
                onAddToThing={(ids) => sought && library.putThing({ ...sought, photos: [...sought.photos, ...ids] })}
              />
            ) : thing && !(chosen && about) ? (
              <ThingForm
                key={thing.id}
                thing={thing}
                photos={photos}
                urls={urls}
                picking={picking}
                onPicking={setPicking}
                onChange={changeThing}
                onPhoto={(id) => open({ photo: id }, ['thing', 'spot'])}
                onFind={
                  !draft && pointOf(thing) && thing.level && thing.level !== 'indoors' ? () => ask('thing') : undefined
                }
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
                  over={overGround(chosen, ground)}
                  url={urls.get(chosen.id)}
                  busy={busy}
                  stepper={stepper}
                  hint={floorHint(chosen, photos)}
                  things={things}
                  correction={correction}
                  onDraw={
                    urls.has(chosen.id) && !marking.open
                      ? () => {
                          if (!beside) besideIn('pane')
                          setMarking({ open: true })
                        }
                      : undefined
                  }
                  onNote={(note) => {
                    if (!beside) besideIn('pane')
                    setMarking({ ...marking, note })
                  }}
                  writing={marking.open && beside === 'pane'}
                  beside={beside}
                  placing={picking?.what === 'photo'}
                  alike={found.get(chosen.id)}
                  looking={looking}
                  placed={among.filter(({ photo }) => photo !== chosen).length}
                  trying={trying}
                  backTo={spot ? 'Photos of this spot' : here ? 'Photos from here' : 'All photos'}
                  onBack={() => (spot ? setAbout(false) : choose())}
                  onChange={(patch) => library.change(chosen.id, patch)}
                  onChecked={() => {
                    library.change(chosen.id, { check: tickedCheck(chosen, ticked.current.get(chosen.id)) })
                    if (chosen.check === 'checked') return
                    ticked.current.set(chosen.id, chosen)
                    if (correction.fix?.about === 'camera' && correction.fix.state !== 'done')
                      correction.change({ state: 'done' })
                  }}
                  onPlacing={(on) => setPicking(on ? PICK_PHOTO : undefined)}
                  onByHand={askByHand}
                  onBeside={besideIn}
                  onMissing={() => missing(chosen)}
                  onThing={(id) => open({ thing: id })}
                  onThingChange={library.putThing}
                  onLook={() => void look([chosen])}
                  onStop={stop}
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
        mobilePeekTitle={byHand ? 'Where was it taken?' : chosen ? (chosen.title ?? chosen.name) : 'Campus photo map'}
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
          {(beside || spot || (onGaps && !shots.length)) && (
            <Suspense
              fallback={
                beside && (
                  <p role="status" className="p-4 text-sm">
                    Opening the model…
                  </p>
                )
              }
            >
              <PhotoModel
                photos={photos}
                spot={spot}
                ground={ground}
                onFound={setSeenIn}
                onSpot={ask}
                gapsOn={onGaps && !shots.length ? gapsOn : undefined}
                onGaps={setGaps}
                beside={
                  beside
                    ? {
                        // On a phone there is no room for it beside the form and the map that is clicked for it.
                        className: thing && !spot ? 'h-3/5 max-md:hidden' : 'h-3/5 max-md:h-2/3',
                        photo: chosen,
                        url: urls.get(chosen.id),
                        locked,
                        place: beside,
                        steps: stepper,
                        shows: showsSpot,
                        onEnlarge: () => besideIn('window'),
                        onTurn: turn,
                        correction,
                        marking,
                        onMarking: setMarking,
                        around,
                        urls,
                        onOpen: choose,
                        onStand: (one) => stand(chosen, one),
                        onHint: setHint,
                        onUndo: back && takeBack,
                        onAdd: () => {
                          // It is put on the map, which the window would cover.
                          if (beside === 'window') besideIn('pane')
                          missing(chosen)
                        },
                        onClose: () => besideIn(beside === 'window' && overPane ? 'pane' : undefined),
                      }
                    : undefined
                }
              />
            </Suspense>
          )}
          <div className="relative min-h-0 flex-1">
            <PhotoLibraryMap
              photos={alone ? NO_PHOTOS : onFixes ? toFix : shown}
              walks={alone ? NO_WALKS : onWalk ? [onWalk] : walks}
              things={showThings && !alone ? shownThings : NO_THINGS}
              urls={urls}
              colouring={colours}
              showSeen={showSeen && !alone}
              chosen={asPlaced}
              named={answer?.named?.id}
              spot={spot}
              sightings={spot ? seenIn.sightings : undefined}
              thing={spot ? undefined : thing}
              shots={onGaps ? shots : NONE}
              shot={shot}
              onShot={setShot}
              picking={byHand && chosen ? PICK_PHOTO : picking}
              locked={locked}
              here={here?.[0]}
              half={sheetState === 'half'}
              hint={beside ? photos.find(({ id }) => id === hint) : undefined}
              onChoose={(ids) => {
                setHere(ids.length > 1 ? ids : undefined)
                choose(ids.length > 1 ? undefined : ids[0])
              }}
              onChooseThing={(id) => open({ thing: id })}
              onPlace={(to) => {
                if (answer) placing.move(answer, to)
                else if (chosen) place(chosen, to)
              }}
              onPlaceThing={placeThing}
              onLine={(points, done) => {
                if (!done) return setPicking({ what: 'line', points })
                changeThing({ line: points, at: undefined })
                setPicking(undefined)
              }}
              onTurn={(bearing) => (answer ? placing.turn(answer, bearing) : turn({ bearing }))}
            />
          </div>
        </div>
      </MapSectionLayout>
    </FileDropTarget>
  )
}
