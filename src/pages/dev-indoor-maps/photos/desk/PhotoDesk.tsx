/**
 * The photo workplace (`?view=photos&desk=…`): the photo as large as there is room for, the map, the table of photos
 * and the form, as panels under a ribbon, to go through many photos one after another. It has the same library, answers
 * and form as the photo map (`PhotoPages.tsx`), and stands in for its sidebar's *Place by hand* where there is room.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { CommandButton } from '@/components/interfaces/CommandButton'
import type { Opened } from '@/components/interfaces/stepTool'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import { workspaceNotice } from '@/components/interfaces/WorkspaceNotice'
import type { CommandState } from '@/components/interfaces/workspaceKit'
import { Button } from '@/components/ui/button'
import { takeInputFiles } from '@/components/ui/picked-files'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { ToggleRow } from '@/components/ui/toggle-row'
import { TileBarePane, TilePane } from '@/components/ui/tiled-workspace'
import { inertProps } from '@/lib/inertProps'
import { cn } from '@/lib/utils'
import type { Storey } from '../../mapFloors'
import { AddedPhotos } from '../AddedPhotos'
import type { Alike } from '../alike'
import { photosAround, type Around } from '../around'
import { MatchMatrix } from '../closer/MatchMatrix'
import { rowsOf } from '../closer/matrix'
import { pairKey } from '../closer/pairs'
import { FROM_LINES } from '../closer/lineLook'
import type { Beside } from '../closer/PointsPane'
import { SpotCompass } from '../closer/SpotCompass'
import { usePairs } from '../closer/usePairs'
import { usePlayWalk } from '../closer/usePlayWalk'
import { usePointEdits } from '../closer/usePointEdits'
import { between, walkPath } from '../closer/walkPath'
import { WalkPane } from '../closer/WalkPane'
import { coloursFor } from '../colourings'
import { FindAlike } from '../FindAlike'
import { FixForm } from '../FixForm'
import { FOLDER, LIBRARY_FILES } from '../importFiles'
import { lookingNorth, type HandDraft } from '../handPlacing'
import {
  BETWEEN,
  floorOf,
  isMatched,
  levelName,
  levels,
  placeOf,
  type LibraryPhoto,
  type PhotoCamera,
  type PhotoLevel,
} from '../library'
import { NoPlaceReason } from '../NoPlaceReason'
import { AskSomeone } from '../PlaceByHand'
import { serverAt } from '../photoServer'
import { PlaceForm } from '../PlaceForm'
import type { LibraryPages } from '../PhotoLibrary'
import { PhotoLibraryMap } from '../PhotoLibraryMap'
import type { Found } from '../PhotoModel'
import { PhotoWords } from '../PhotoWords'
import { SecondLook } from '../SecondLook'
import type { AskedSpot } from '../sight'
import type { Picking } from '../ThingForm'
import type { Marking } from '../useBesideNotes'
import { useChecked } from '../useChecked'
import { useCorrection } from '../useCorrection'
import { FROM_ALIKE } from '../useAlikeSearch'
import { useBuildingNumbers } from '../useBuildingNumbers'
import { useAnswer, type Answer } from '../usePlacing'
import { floorHint, walksOf } from '../walks'
import { Working } from '../Working'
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
const PointsPane = lazy(() => import('../closer/PointsPane'))
/** How many photos a new pair is looked for in. */
const PARTNERS = 5
const PICK: Picking = { what: 'photo' }
const NOTHING: readonly never[] = []
const NOT_FOUND_YET: Found = { sightings: [], waits: 'Opening the model…' }
/** What the photo's own panel shows in place of the photo. The other picture of a pair was chosen for one photo. */
type Closer = { show: 'space' | 'matrix' | 'walk' } | { show: 'pair'; of: string; other?: Beside }
const COLOURS = coloursFor('side')
const nothing = () => undefined
const NOT_MARKING: Marking = { open: false }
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
  onImmich,
  adding,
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

  /** Its place in a walk that plays is that of a moment. */
  const [passing, setPassing] = useState(false)
  const full = useFullPhoto(passing ? undefined : photo?.id)
  const url = photo && (full ?? urls.get(photo.id))
  const { answer, asPlaced } = useAnswer(photo, placing, ground)
  /** To compare with the model, where only its place is known. */
  const north = useMemo(
    () => (photo && answer ? lookingNorth(photo, answer.draft, ground) : undefined),
    [photo, answer, ground],
  )
  const correction = useCorrection(photo, change)
  /** Its place can be changed and kept: from its own form, or while it is compared. */
  const placingNow = step === 'place' || step === 'compare'
  /** What the search is for: the open photo, or how many of a list it found. The list leaves the form free. */
  const [finding, setFinding] = useState<{ one: string } | { of: number; found: number }>()
  const [trying, setTrying] = useState<string>()
  /** The camera that a photo had before a search gave it another. */
  const [cameFrom, setCameFrom] = useState<{ id: string; camera: PhotoCamera }>()
  const work = usePairs(library.pictures)
  const [asks, setCloser] = useState<Closer>()
  const closer: Closer | undefined =
    asks?.show === 'pair' && photo && asks.of !== photo.id
      ? // From photo to photo the points stay on, each with its own likeliest. The model is beside any.
        { show: 'pair', of: photo.id, other: asks.other === 'model' ? 'model' : undefined }
      : asks
  const edits = usePointEdits()
  /** The photo that is to be laid on the model's lines, once those are there. */
  const [snapAsked, setSnapAsked] = useState<string>()
  const snapHeard = useCallback(() => setSnapAsked(undefined), [])
  const [compassOn, setCompassOn] = useState(false)
  const [spot, setSpot] = useState<AskedSpot>()
  const [seenBy, setSeenBy] = useState(NOT_FOUND_YET)
  const wholeList = !!finding && 'of' in finding
  const busy = !!reading || !!trying || (search.looking !== undefined && !wholeList && !adding.lookingUp)
  const tick = useChecked(change, correction)
  /** A person checked its place: it stays until the tick is taken back. */
  const checked = photo?.check === 'checked' && !!photo.camera
  const [marks, setMarking] = useState<Marking>({ open: false })
  /** Whoever goes on to the photo's place is done commenting. */
  const marking = placingNow && marks.open ? NOT_MARKING : marks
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
  /** The one way to change a place: until it is asked for, nothing on the map or beside the model moves the photo. */
  const editing = !viewing && !marking.open
  const setEditing = (on: boolean) => {
    setUses((was) => ({ ...was, [list]: on ? 'place' : 'view' }))
    if (!on) return
    setMarking(NOT_MARKING)
    if (step !== 'place') workspace.showStep('place')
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
  const taking = step === 'place' && editing && !checked && !!photo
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
  const canSave = placingNow && !busy && !!answer?.draft.at && (editing || placing.answers.has(photo!.id))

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
  const compared = search.among.filter((one) => one.photo.id !== photo?.id).length
  /** Those of the table that nothing placed yet, and that nobody is placing now. */
  const lost = steps.filter(
    (one) => !isMatched(one) && !one.cannotPlace && !one.pano && urls.has(one.id) && !placing.answers.has(one.id),
  )
  /** Where a search has the photo: on the map and beside the model, to be seen before it is saved. */
  function standAt(
    one: LibraryPhoto,
    at: Parameters<typeof placing.found>[1],
    since: Answer | undefined,
    from: LibraryPhoto,
  ) {
    // One that had no direction comes from the photo it was found by.
    const camera = asPlaced?.id === one.id ? (asPlaced.camera ?? from.camera) : from.camera
    if (camera) setCameFrom({ id: one.id, camera })
    placing.found(one, at, since)
    // Another one may be open by now.
    const open = new URLSearchParams(window.location.search).get('photo')
    if (open && open !== one.id) return
    setCloser(undefined)
    showBeside(true)
  }
  async function find(then?: 'points') {
    if (!photo) return
    const since = placing.answers.get(photo.id)
    if (!placingNow) workspace.showStep('place')
    setFinding({ one: photo.id })
    const all = await search.look([photo])
    setFinding(undefined)
    if (then && all) return setCloser({ show: 'pair', of: photo.id })
    const solved = all && search.solvedOf(photo.id)
    if (solved) standAt(photo, { camera: solved.camera, level: solved.from.level, how: FROM_ALIKE }, since, solved.from)
  }
  async function take(alike: Alike) {
    if (!photo) return
    const since = placing.answers.get(photo.id)
    setTrying(alike.photo.id)
    try {
      const at = await search.placeBeside(photo, alike)
      if (at) standAt(photo, at, since, alike.photo)
    } finally {
      setTrying(undefined)
    }
  }
  async function findAll() {
    setFinding({ of: lost.length, found: 0 })
    await search.look(lost, {
      onFound: () => setFinding((was) => (was && 'of' in was ? { ...was, found: was.found + 1 } : was)),
    })
    setFinding(undefined)
  }
  const nearby = useMemo(() => (asPlaced ? photosAround(asPlaced, photos) : []), [asPlaced, photos])
  /** Two photos and the points in both, the first of them open. */
  function showPair(id: string, next: Beside) {
    // Of a table, the open photo is the one that stays open.
    const [of, to] = next === photo?.id ? [next, id] : [id, next]
    if (of !== photo?.id) go({ photo: of })
    setCloser({ show: 'pair', of, other: to })
  }
  const alikeNow = photo && search.found.get(photo.id)
  /** The likeliest to share something: what a search found, and then the nearest that look the same way. */
  const partners = useMemo(() => {
    if (!photo || photo.pano) return NOTHING
    const all = [...(alikeNow ?? NOTHING), ...nearby].flatMap((one) =>
      library.pictures.has(one.photo.id) && !one.photo.pano ? [one.photo] : [],
    )
    return [...new Map(all.map((one) => [one.id, one])).values()].slice(0, PARTNERS)
  }, [photo, alikeNow, nearby, library.pictures])
  /** Those to choose from beside it: the ones around it, or those that a search found where its place is not known. */
  const besides = useMemo((): readonly Around[] => {
    const near = nearby.filter((one) => library.pictures.has(one.photo.id) && !one.photo.pano)
    return near.length ? near : partners.map((one) => ({ photo: one, metres: Infinity, matched: isMatched(one) }))
  }, [nearby, partners, library.pictures])
  const { compare } = work
  /** What the pair in view has to be compared with, the one that was chosen first. */
  const pairOff =
    closer?.show === 'pair' && photo && !photo.pano && library.pictures.has(photo.id)
      ? [...new Set([closer.other ?? '', ...partners.map(({ id }) => id)])].filter((id) => library.pictures.has(id))
      : NOTHING
  const comparePair = useEffectEvent(() => {
    const missing = pairOff.filter((id) => !work.pairs.has(pairKey(photo!.id, id)))
    if (missing.length) void compare(missing.map((id) => [photo!.id, id]))
  })
  const pairing = pairOff.length ? [photo!.id, ...pairOff].join(' ') : ''
  useEffect(() => {
    if (pairing) comparePair()
  }, [pairing])
  const showsMatrix = closer?.show === 'matrix'
  const rows = useMemo(
    () =>
      photo && showsMatrix
        ? rowsOf(
            photo,
            photos.filter(({ id }) => library.pictures.has(id)),
          )
        : NOTHING,
    [photo, photos, showsMatrix, library.pictures],
  )
  const showsWalk = closer?.show === 'walk'
  /** With the open photo where it is being put, so that one sees at once whether it fits there. */
  const walk = useMemo(
    () =>
      photo && showsWalk
        ? walksOf(photos.flatMap((one) => (one.pano ? [] : [one.id === asPlaced?.id ? asPlaced : one]))).find((one) =>
            one.photos.some(({ id }) => id === photo.id),
          )
        : undefined,
    [photo, asPlaced, photos, showsWalk],
  )
  const path = useMemo(() => walk && walkPath(walk), [walk])
  const alongIds = useMemo(() => path?.steps.map((one) => one.photo.id) ?? NOTHING, [path])
  const play = usePlayWalk(alongIds, photo?.id, (id) => go({ photo: id }))
  if (passing !== play.playing) setPassing(play.playing)
  const inBetween = path && photo && between(path.steps, photo.id)
  const askSpot = (next: AskedSpot) => {
    setSpot(next)
    setSeenBy(NOT_FOUND_YET)
    workspace.showStep('compare')
  }
  const closeCompass = () => {
    setCompassOn(false)
    setSpot(undefined)
  }
  /** The matching page has the same panels, and comes back to this list. */
  const match = ({ id }: LibraryPhoto) => setParams({ view: 'photo', photos: id, desk: list })
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const [keysOpen, setKeysOpen] = useState(false)
  const [keys, setKeys] = useDeskKeys()
  function run(id: DeskCommand) {
    if (id === 'previous') open(before)
    else if (id === 'add') files.current?.click()
    else if (id === 'addFolder') folder.current?.click()
    else if (id === 'immich') onImmich()
    else if (id === 'next') open(after)
    else if (id === 'save') save()
    else if (id === 'numbers') setNumbered(!numbered)
    else if (id === 'edit') setEditing(!editing)
    else if (id === 'match' && photo) match(photo)
    else if (id === 'others') placing.setOthersToo(!placing.othersToo)
    else if (id === 'cannot' && photo) {
      if (placing.cannot(photo)) go({ photo: goOn(photo) })
    } else if (id === 'keys') setKeysOpen(true)
    else if (id === 'beside') {
      showBeside(!!closer || !beside)
      setCloser(undefined)
    } else if (id === 'snap' && photo) {
      setCloser(undefined)
      showBeside(true)
      setEditing(true)
      setSnapAsked(photo.id)
    } else if (id === 'points') {
      if (closer?.show === 'pair') setCloser(undefined)
      // With nothing near it, its place is looked for first.
      else if (photo && !partners.length && !asPlaced?.camera) void find('points')
      else if (photo) setCloser({ show: 'pair', of: photo.id })
    } else if (id === 'space' || id === 'matrix' || id === 'walk')
      setCloser(closer?.show === id ? undefined : { show: id })
    else if (id === 'compass') {
      if (compassOn) return closeCompass()
      setCompassOn(true)
      setCloser(undefined)
      showBeside(true)
      workspace.showStep('compare')
    } else if (id === 'find' || id === 'findAll') {
      if (search.looking !== undefined) search.stop()
      else void (id === 'find' ? find() : findAll())
    }
  }
  const none = { disabled: !photo, reason: 'No photo is open.' }
  const shortcut = (id: KeyedCommand) => keys[id] && keyName(keys[id])
  const withArrow = (id: KeyedCommand, arrow: string) => [shortcut(id), arrow].filter(Boolean).join(' or ')
  const commandStates: Record<DeskCommand, CommandState> = {
    add: { disabled: !adding.open || busy, reason: 'Photos are being read.' },
    addFolder: { disabled: !adding.open || busy, reason: 'Photos are being read.' },
    immich: { disabled: !adding.open || busy, reason: 'Photos are being read.' },
    previous: { disabled: !before, shortcut: withArrow('previous', '←') },
    next: { disabled: !after || after === photo, shortcut: withArrow('next', '→') },
    save: {
      disabled: !canSave,
      reason: !placingNow
        ? 'Open Place or Compare first.'
        : answer?.draft.at
          ? 'Nothing was changed. Press Edit place to change it.'
          : 'Say first where it was taken.',
      shortcut: [shortcut('save'), 'Enter'].filter(Boolean).join(' or '),
    },
    cannot: { ...none, shortcut: shortcut('cannot'), label: photo?.cannotPlace ? 'It can be placed' : undefined },
    numbers: { pressed: numbered, shortcut: shortcut('numbers') },
    edit: {
      pressed: editing && !checked,
      disabled: !photo || checked,
      reason: checked ? 'A person checked this place. Take that tick back to change it.' : 'No photo is open.',
      label: editing && !checked ? 'Done editing' : undefined,
      shortcut: shortcut('edit'),
    },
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
    find: {
      disabled: finding ? wholeList : !url || !!photo?.pano || checked || busy || adding.lookingUp || !compared,
      pressed: !!finding && !wholeList,
      label: finding && !wholeList ? 'Stop looking' : undefined,
      reason: adding.lookingUp
        ? 'The new photos are being looked up.'
        : wholeList
          ? 'The whole list is being looked up.'
          : checked
            ? 'A person checked this place.'
            : photo?.pano
              ? 'A panorama is not compared.'
              : compared
                ? 'Its picture is not here.'
                : 'No other photo has a place yet.',
      shortcut: shortcut('find'),
    },
    findAll: {
      disabled: finding ? !wholeList : busy || adding.lookingUp || !lost.length || !search.among.length,
      pressed: wholeList,
      label: wholeList ? 'Stop the list' : undefined,
      reason: finding
        ? 'The open photo is being looked up.'
        : 'Every photo in the table has a match, or cannot have one.',
    },
    snap: {
      disabled: !url || !!photo?.pano || !asPlaced?.camera || !!north || checked || busy,
      reason: checked
        ? 'A person checked this place.'
        : photo?.pano
          ? 'A panorama is not compared.'
          : !url
            ? 'Its picture is not here.'
            : 'It needs a place and a direction that are about right first.',
      shortcut: shortcut('snap'),
    },
    points: {
      pressed: closer?.show === 'pair',
      disabled:
        closer?.show !== 'pair' &&
        (!url ||
          !!photo?.pano ||
          !!finding ||
          (!partners.length && !asPlaced?.camera && (!compared || adding.lookingUp))),
      reason: photo?.pano
        ? 'A panorama is not compared.'
        : finding
          ? 'Its place is being looked for.'
          : url
            ? 'No other photo has a place yet.'
            : 'Its picture is not here.',
      shortcut: shortcut('points'),
    },
    compass: { ...none, pressed: compassOn, shortcut: shortcut('compass') },
    space: {
      pressed: closer?.show === 'space',
      disabled: closer?.show !== 'space' && !asPlaced?.camera,
      reason: 'It needs a place and a direction first.',
      shortcut: shortcut('space'),
    },
    walk: { ...none, pressed: showsWalk, shortcut: shortcut('walk') },
    matrix: { ...none, pressed: showsMatrix, shortcut: shortcut('matrix') },
    beside: { ...none, disabled: !beside && !photo, pressed: beside && !closer, shortcut: shortcut('beside') },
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
  const alikeSection = url && !checked && !photo.pano && (
    <FindAlike
      alike={alikeNow}
      urls={urls}
      onCompare={(id) => showPair(photo.id, id)}
      looking={finding && search.looking}
      doing={finding && 'of' in finding ? `Comparing ${finding.of} photos, ${finding.found} found so far…` : undefined}
      placed={compared}
      trying={trying}
      busy={busy}
      onLook={() => void find()}
      onStop={search.stop}
      onUse={(alike) => void take(alike)}
    >
      {answer?.draft.found && (
        <p role="status" className="text-xs">
          It has a new place that is not saved yet. If the photo and the model agree, save it.
        </p>
      )}
      {search.found.get(photo.id)?.length === 0 && !answer?.draft.found && (
        <p className="text-xs">
          {asPlaced && placeOf(asPlaced)
            ? 'Open Beside the model and turn it until the two agree, or use Match to the model.'
            : 'Click the map where it was taken, then turn it beside the model.'}
        </p>
      )}
      {search.trouble && <p className="text-xs">{search.trouble}</p>}
    </FindAlike>
  )
  /** The open photo is being looked up: nothing in its panel moves until that is done or stopped. */
  const looksUp = finding && 'one' in finding && finding.one === photo?.id
  const covered = (panel: ReactNode) => (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...inertProps(looksUp || !!trying)}>
        {panel}
      </div>
      {looksUp ? (
        <Working
          title="Looking for its place"
          detail="Comparing it with the placed photos near it or most like it."
          share={search.looking ?? 0}
          picture={search.comparing && urls.get(search.comparing)}
          onStop={search.stop}
        />
      ) : (
        trying && <Working title="Working out its camera…" picture={urls.get(trying)} />
      )}
    </div>
  )
  const closeCloser = (
    <Button size="icon-xs" variant="ghost" aria-label="Back to the photo" onClick={() => setCloser(undefined)}>
      <X />
    </Button>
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
        offer={
          <>
            {[files, folder].map((input, i) => (
              <input
                key={i}
                ref={input}
                type="file"
                multiple
                hidden
                aria-label={i ? 'Add a folder of photos' : 'Add photos or a library file'}
                {...(i ? FOLDER : { accept: LIBRARY_FILES })}
                onChange={(event) => {
                  const chosen = takeInputFiles(event.target)
                  if (chosen.length) void adding.add(chosen)
                }}
              />
            ))}
            <AddedPhotos
              {...{ library, adding, search }}
              className="mx-3 shrink-0 rounded-md bg-background p-2 text-foreground"
              onLookOver={() => go({ desk: 'look' })}
            />
          </>
        }
        presentations={{ save: { captionFrom: 'lg', emphasis: 'primary' } }}
        onCommand={run}
        steps={{
          place:
            photo && answer ? (
              <>
                {photo.cannotPlace && !photo.camera && !photo.spot && (
                  <SidebarSection>
                    <NoPlaceReason photo={photo} />
                  </SidebarSection>
                )}
                {editing || checked || placing.answers.has(photo.id) ? (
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
                ) : (
                  <SidebarSection className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                      Nothing moves this photo until you press Edit place. Then click the map, or drag the dots or the
                      pictures.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {button('edit', true)}
                      {button('cannot')}
                    </div>
                  </SidebarSection>
                )}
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
                {alikeSection}
                {!finding && (
                  <SecondLook
                    placed={placing.placed}
                    search={search}
                    urls={urls}
                    open={photo.id}
                    busy={busy}
                    onChoose={(id) => go({ photo: id })}
                  />
                )}
                {serverAt && (
                  <SidebarSection>
                    <AskSomeone />
                  </SidebarSection>
                )}
              </>
            ) : (
              nobody
            ),
          compare: photo ? (
            <>
              {compassOn && (
                <SpotCompass
                  spot={spot}
                  found={seenBy}
                  urls={urls}
                  open={photo.id}
                  onOpen={(id) => go({ photo: id })}
                  onClose={closeCompass}
                />
              )}
              {alikeSection}
              {(checked || photo.pano || !url) && !compassOn && (
                <p className="p-3 text-sm">
                  {photo.pano
                    ? 'A panorama is not compared.'
                    : checked
                      ? 'A person checked this place, so it is not looked for again.'
                      : 'Its picture is not here.'}
                </p>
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
            <SidebarSection>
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
          photo: covered(
            photo && closer?.show === 'pair' ? (
              <TilePane title="Matching points" actions={closeCloser}>
                {() => (
                  <Suspense fallback={<p className="p-3 text-sm">Opening the points…</p>}>
                    <PointsPane
                      photo={asPlaced ?? photo}
                      camera={asPlaced?.camera ?? north?.camera}
                      beside={closer.other}
                      among={partners}
                      around={besides}
                      urls={urls}
                      work={work}
                      edits={edits}
                      locked={busy || checked}
                      onBeside={(next) => showPair(photo.id, next)}
                      onPlace={(found) => {
                        if (asPlaced?.camera) setCameFrom({ id: photo.id, camera: asPlaced.camera })
                        placing.found(photo, found, placing.answers.get(photo.id))
                        if (!placingNow) workspace.showStep('compare')
                      }}
                    />
                  </Suspense>
                )}
              </TilePane>
            ) : photo && showsMatrix ? (
              <TilePane title="Walk matrix" aside={`${rows.length} photos`} actions={closeCloser}>
                {() => <MatchMatrix photo={photo} rows={rows} urls={urls} work={work} onPair={showPair} />}
              </TilePane>
            ) : photo && showsWalk ? (
              <TilePane title="Along the walk" aside={photo.title ?? photo.name} actions={closeCloser}>
                {() => (
                  <WalkPane
                    photo={photo}
                    url={url}
                    walk={walk}
                    path={path}
                    play={play}
                    locked={busy || checked}
                    onOpen={(id) => go({ photo: id })}
                    onBetween={
                      inBetween &&
                      (() => {
                        if (asPlaced?.camera) setCameFrom({ id: photo.id, camera: asPlaced.camera })
                        placing.found(photo, { ...inBetween, how: BETWEEN }, placing.answers.get(photo.id))
                        if (!placingNow) workspace.showStep('compare')
                      })
                    }
                  />
                )}
              </TilePane>
            ) : beside || closer?.show === 'space' ? (
              <BesidePane
                inSpace={closer?.show === 'space'}
                actions={closer && closeCloser}
                spot={compassOn ? spot : undefined}
                onSpot={compassOn ? askSpot : undefined}
                onFound={setSeenBy}
                cameFrom={cameFrom && cameFrom.id === photo?.id && answer?.draft.found ? cameFrom.camera : undefined}
                points={photo && search.solvedOf(photo.id)?.points}
                photo={north ?? asPlaced}
                undirected={!!north}
                photos={photos}
                count={count}
                url={url}
                urls={urls}
                locked={busy || checked}
                editing={editing}
                onEditing={setEditing}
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
                snapAsked={photo && snapAsked === photo.id ? snapHeard : undefined}
                onSnap={(camera) => {
                  if (!photo) return
                  setCameFrom(asPlaced?.camera && { id: photo.id, camera: asPlaced.camera })
                  placing.found(
                    photo,
                    { camera, level: asPlaced?.level, how: FROM_LINES },
                    placing.answers.get(photo.id),
                  )
                  if (!placingNow) workspace.showStep('compare')
                }}
                onUndo={photo && placing.answers.has(photo.id) ? () => placing.forget(photo.id) : undefined}
              >
                {nobody}
              </BesidePane>
            ) : (
              <PhotoPane photo={photo} url={url} count={count}>
                {nobody}
              </PhotoPane>
            ),
          ),
          map: (
            <TilePane
              title="Map"
              actions={
                <SegmentedControl<MapUse>
                  label="What the map is for"
                  size="sm"
                  value={editing ? 'place' : 'view'}
                  onChange={(next) => setEditing(next === 'place')}
                  options={[
                    { value: 'view', label: 'View photos' },
                    { value: 'place', label: 'Edit place' },
                  ]}
                />
              }
            >
              {() => (
                <div className="relative min-h-0 flex-1 overflow-hidden rounded-md">
                  <div className="absolute left-2 top-2 z-10">
                    <StyledSelect
                      aria-label="Floor on the map"
                      className={cn(FORM_INPUT_CLASS, 'h-8 w-32 py-1 shadow-sm md:text-xs')}
                      value={floor ?? 'outdoors'}
                      disabled={editing && (busy || checked)}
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
                    spot={compassOn ? spot : undefined}
                    sightings={compassOn && spot ? seenBy.sightings : undefined}
                    walks={NOTHING}
                    path={path}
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
