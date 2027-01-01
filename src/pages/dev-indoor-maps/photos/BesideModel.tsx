/**
 * A photo beside the campus model from the same camera, and on to the next photo without leaving. The model is the one
 * of the first-person view (`?view=walk`), so its paths, stairs, railings, trees and rooms are all there to compare.
 * It is built once and one renderer stays open; only its camera changes, or the place it is shown in: a pane over the
 * map, or a window of its own. In a panorama one looks around, and the model turns with it.
 */
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  Images,
  LineSquiggle,
  Magnet,
  Maximize2,
  MessageSquarePlus,
  Move3d,
  Pencil,
  Play,
  RotateCcw,
  Spline,
  Undo2,
  X,
} from 'lucide-react'
import { CompareModes, CompareSettings, type SharedCompareMode } from '@/components/photo-matching/CompareControls'
import { usePhotoComparison } from '@/components/photo-matching/PhotoComparison'
import { PHOTO_WINDOW_CLASS, photoLayerItem, PhotoLayersButton } from '@/components/photo-matching/PhotoLayers'
import type { CameraAngles, PhotoScene } from '@/components/photo-matching/photoScene'
import { KEEP_SIZE, PhotoStage } from '@/components/photo-matching/PhotoStage'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { LayerList } from '@/components/ui/layer-list'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { surfaceCamera } from '@/lib/photoMatching/surfaceProjection'
import { inertProps } from '@/lib/inertProps'
import { cn } from '@/lib/utils'
import { cameraFromEye } from '../campusPhoto'
import { spot } from '../campusShot'
import { useGateThen } from '../state/gates'
import { ModelView, type RealisticModel } from '../walk/ModelPicture'
import { placeOf } from '../walk/outdoors'
import { ModelViewOptions } from '../walk/ModelViewOptions'
import type { ModelSettingsInUse } from '../walk/useModelSettings'
import { pastRooms } from '../walk/pastRooms'
import { useOutdoorLines } from '../walk/useOutdoorLines'
import { beforeOf, moveWords } from './agentWork'
import type { Around } from './around'
import { cameraBetween, middle, pointErrors, type KnownPoint } from './closer/pairs'
import { LineFitMarks } from './closer/LineFitMarks'
import { degrees } from './closer/pointColours'
import { PointErrors } from './closer/PointErrors'
import { nowInUse } from './closer/checkViews'
import { useLineFit } from './closer/useLineFit'
import { useRun } from './closer/useRun'
import { FixForm } from './FixForm'
import type { Share } from './fixes'
import {
  cameraOf,
  floorOf,
  monthOf,
  stateOf,
  states,
  type LibraryPhoto,
  type PhotoCamera as LibraryCamera,
} from './library'
import { photoFile } from './libraryStore'
import {
  isOutdoors,
  layerGroups,
  layersOn,
  photoLayerIds,
  photoLayers,
  type CampusPhotoLayer,
  type LayersOn,
} from './photoLines'
import { seenShare, wholeShare } from './panoShares'
import { PhotosAround } from './PhotosAround'
import type { ModelSpot } from './sight'
import { eyeOf, spotAt, spotsAt } from './sightings'
import { useBesideNotes, type Marking } from './useBesideNotes'
import type { Correction } from './useCorrection'
import { useModelLines, type LineDrawing } from './useModelLines'

/** Three.js comes with it, and most photos are flat. */
const PanoramaView = lazy(() => import('@/components/photo-matching/PanoramaView'))

const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
/** The shape of a photo whose size is not on record. */
const SHAPE = { width: 3, height: 4 }
/** What is seen of a panorama at once: its shape, and degrees across to start with, at the least and at the most. */
const LOOK = { width: 1600, height: 1000 }
const LENS = { start: 85, min: 30, max: 110 }
/** Pixels across at which a line has its own width. A smaller picture has it heavier, to be seen. */
const FULL_WIDTH = 900

const FIND = 'Click anything in either picture to find every photo of it.'

/** One line on a phone, so the pictures do not move when a tool is taken up. */
const DRAW = {
  with: 'Click what is off in either picture, or draw round it. Nothing moves.',
  without: 'Click a note to read or answer it, or take a tool for another one.',
}

/** How a hint about dragging starts while nothing may be dragged. */
const EDIT = 'Press Edit place, then drag'

/** The lines in a box the size of the photo, at a weight for how large it is shown. */
function Lines({ draw }: { draw: LineDrawing }) {
  const box = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(box, { box: 'content' })
  const url = width ? draw(Math.min(3, Math.max(1, Math.round((FULL_WIDTH / width) * 4) / 4))) : null
  return (
    <div ref={box} className="absolute inset-0" data-testid="photo-lines">
      {url && <img src={url} alt="" aria-hidden="true" className="block size-full" />}
    </div>
  )
}

/** The share of the lines that a camera has to lay on edges more, to be moved to. */
const WORTH = 0.02
/** The form keeps a camera's numbers a little shorter. */
const sameCamera = (a: LibraryCamera, b?: LibraryCamera) =>
  !!b && Math.abs(a.bearing - b.bearing) < 0.1 && Math.abs(a.pitch - b.pitch) < 0.1

/** The photo at a size to read signs in, once it is open; its small picture until then. */
function useLargePicture(id: string, small: string | undefined, sharedUrl?: string) {
  const [large, setLarge] = useState<{ id: string; url: string }>()
  useEffect(() => {
    if (sharedUrl) return
    const control = new AbortController()
    let url = ''
    const open = async () => {
      const file = await photoFile(id)
      if (!file || control.signal.aborted) return
      const { showablePhoto } = await import('@/lib/heic/heicDecodeClient')
      const { blob } = await showablePhoto(file, { signal: control.signal })
      if (control.signal.aborted) return
      url = URL.createObjectURL(blob)
      setLarge({ id, url })
    }
    // The small picture stays when the photo does not open.
    open().catch(() => undefined)
    return () => {
      control.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [id, sharedUrl])
  return sharedUrl ?? (large?.id === id ? large.url : small)
}

export type BesidePlace = 'pane' | 'window'

/** A ring round the spot whose photos are looked for, where this picture has it. */
function SpotRing({ at: [x, y], hidden }: { at: readonly [number, number]; hidden: boolean }) {
  return (
    <span
      role="img"
      aria-label={hidden ? 'The spot, behind something here' : 'The spot'}
      data-testid="spot-ring"
      className={cn(
        'absolute size-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-fuchsia-500 shadow-[0_0_0_1.5px_white,inset_0_0_0_1.5px_white]',
        hidden && 'border-dashed opacity-70',
      )}
      style={{ left: `${x * 100}%`, top: `${y * 100}%`, scale: KEEP_SIZE }}
    />
  )
}

export interface BesideProps {
  photo: LibraryPhoto
  /** Its small picture. */
  url?: string
  /** A public rendition. Private files and the correction notebook are unavailable. */
  sharedUrl?: string
  /** Its place is known and its direction is not: the camera looks north, until someone turns it. */
  undirected?: boolean
  /** The camera it had before a search gave it this one: the model goes from there to here, to see what changed. */
  cameFrom?: LibraryCamera
  /** Things in it whose place is known, to show what the camera is out by. */
  points?: readonly KnownPoint[]
  /** Its camera cannot be changed: a person checked it, or the page is at work. */
  locked: boolean
  /** Somebody asked to change its place. Until then a drag on the pictures moves nothing. */
  editing: boolean
  /** Starts that and ends it. None where the page around it does. */
  onEditing?: (editing: boolean) => void
  /** Over the map, in a window as large as the screen has room for, or in a panel of the workplace, which has its own title bar. */
  place: BesidePlace | 'panel'
  /** The way to the photos before and after it. */
  steps?: ReactNode
  /** For the pane. */
  className?: string
  /** The spot whose photos are looked for, and whether this photo is one that shows it. */
  spot?: ModelSpot
  shows?: boolean
  /** Asks for the photos of a spot that was clicked. */
  onSpot?: (spot: ModelSpot) => void
  /** From the pane to the window. */
  onEnlarge?: () => void
  onTurn: (angles: Partial<CameraAngles> & Pick<CameraAngles, 'bearing'>) => void
  /** Something it shows is not in the model. */
  onAdd?: () => void
  /** What is said to be wrong with it, and whether that is being written or drawn. */
  correction: Correction
  marking: Marking
  onMarking: (marking: Marking) => void
  /** The photos taken around it, with the small pictures of all. */
  around: readonly Around[]
  urls: ReadonlyMap<string, string>
  onOpen: (id: string) => void
  /** Puts it where one of those stands. */
  onStand: (one: Around) => void
  onHint: (id?: string) => void
  /** Moves it to the camera that lays the model's lines on the photo. */
  onSnap?: (camera: LibraryCamera) => void
  /** Asked for from elsewhere, until this tells that it was heard. */
  snapAsked?: () => void
  /** Takes back the last change of its camera that was made here. */
  onUndo?: () => void
  /** Where it stood before an agent moved it, while that is shown. */
  onBefore?: (stood?: { id: string; camera: LibraryCamera }) => void
  /** Puts it back to where it stood then. */
  onRestore?: (camera: LibraryCamera) => void
  /** Leaves the pane or the window. */
  onClose?: () => void
}

export function BesideModel({
  photo,
  url,
  sharedUrl,
  undirected,
  cameFrom,
  points,
  locked: held,
  editing,
  onEditing,
  place,
  steps,
  className,
  spot: sought,
  shows,
  onSpot,
  model: { picture, engine, engineTrouble, indoors, lines: inside, note: waiting },
  view,
  on,
  onLayers: choose,
  onEnlarge,
  onTurn,
  onAdd,
  correction,
  marking,
  onMarking,
  around,
  urls,
  onOpen,
  onStand,
  onHint,
  onSnap,
  snapAsked,
  onUndo,
  onBefore,
  onRestore,
  onClose,
}: BesideProps & {
  model: RealisticModel
  /** Its light, and what draws it. */
  view: ModelSettingsInUse
  /** The lines over the photo that are on. */
  on: LayersOn
  onLayers: (on: LayersOn) => void
}) {
  const { width, height, pano } = photo
  const { share: moved, start: goThere } = useRun(1600)
  const moving = moved !== undefined
  // Once the model is there to be seen moving.
  const shown = !!picture
  useEffect(() => {
    if (cameFrom && shown) goThere()
  }, [cameFrom, shown, goThere])
  const { fix } = correction
  /** How it stood before an agent or a search moved it. */
  const before = useMemo(
    () => (cameFrom ? undefined : beforeOf({ fix, camera: photo.camera })),
    [cameFrom, fix, photo.camera],
  )
  const from = cameFrom ?? before
  /** The photo that is shown as it was. The next one is shown as it is. */
  const [asBefore, setAsBefore] = useState<string>()
  const wasShown = !!before && asBefore === photo.id && !moving
  const camera = useMemo(
    () =>
      moving && from && photo.camera ? cameraBetween(from, photo.camera, moved) : wasShown ? before : photo.camera,
    [moving, moved, from, photo.camera, wasShown, before],
  )
  const showBefore = (on: boolean) => {
    setAsBefore(on ? photo.id : undefined)
    onBefore?.(on && before ? { id: photo.id, camera: before } : undefined)
    // It is seen to go from the one to the other.
    if (!on && !pano) goThere()
  }
  const locked = held || !editing || marking.open || moving || wasShown
  const [showErrors, setShowErrors] = useState(true)
  const [asked, setMode] = useState<SharedCompareMode>('side')
  // With no camera there is no model to hold the photo against.
  const mode = camera ? asked : 'photo'
  const comparison = usePhotoComparison()
  const touch = useMediaQuery('(pointer: coarse)')
  const floor = floorOf(photo.level)
  const [missed, setMissed] = useState(false)
  const outdoors = useOutdoorLines(photoLayerIds.some((id) => isOutdoors(id) && on[id]))
  const src = useLargePicture(photo.id, url, sharedUrl)
  const [measured, setMeasured] = useState<{ id: string; width: number; height: number }>()
  const id = photo.id
  const measure = useCallback(
    (image: HTMLImageElement) =>
      setMeasured((was) =>
        was?.id === id ? was : { id, width: image.naturalWidth || 3, height: image.naturalHeight || 4 },
      ),
    [id],
  )
  // Where one looks in a panorama. It stays from one to the next, as on a walk; the first is looked at in its middle.
  const [look, setLook] = useState<{ bearing: number; pitch: number }>()
  const [lens, setLens] = useState(LENS.start)
  /** A drag turns the panorama itself against the model, and not the one who looks. */
  const [turning, setTurning] = useState(false)
  const lining = !!pano && turning && !locked
  const size = useMemo(
    () => (pano ? LOOK : width && height ? { width, height } : measured?.id === id ? measured : SHAPE),
    [pano, width, height, measured, id],
  )
  const pose = useMemo(() => {
    if (!camera) return
    const eye = spot(camera)
    const seen = pano ? { pitch: 0, bearing: camera.bearing, ...look, roll: 0, hfov: lens } : camera
    return cameraFromEye({ ...size, exif: NO_TAGS }, eye, seen)
  }, [size, camera, pano, look, lens])
  const turn = ({ bearing, pitch, roll }: CameraAngles) => {
    if (!pano) return onTurn({ bearing, pitch, roll })
    setLook({ bearing, pitch: lining ? (pose?.pitch ?? 0) : pitch })
    // What is seen of it stays, and the model is what turns.
    if (lining && camera && pose) onTurn({ bearing: (camera.bearing + bearing - pose.bearing + 360) % 360 })
  }
  const outdoorLines = useMemo(() => {
    const lines = outdoors && 'lines' in outdoors ? outdoors.lines : undefined
    return lines && indoors ? pastRooms(lines, indoors.covered) : lines
  }, [outdoors, indoors])
  const fit = useLineFit({
    on: on.fit && !pano,
    id,
    src,
    // Which way it looks is only a guess: no line is where it should be.
    pose: moving || undirected ? undefined : pose,
    stage: picture?.stage,
    indoors,
    outdoors: outdoorLines,
    inside,
  })
  /** What came of laying the lines on the photo, for as long as its camera stays the one that did. */
  const [snapped, setSnapped] = useState<{ id: string; camera?: LibraryCamera; said: string }>()
  const [snapWaits, setSnapWaits] = useState<string>()
  async function snap() {
    if (!onSnap) return
    const found = await fit.snap()
    if (!found) return
    if (found === 'none')
      return setSnapped({
        id,
        said: 'Too few lines of the model are in sight, or none lie on the photo from near here.',
      })
    const { camera: next, before, after, clear } = found
    const shares = `${Math.round(100 * after)}% of the model’s lines lie on edges of the photo, ${Math.round(100 * before)}% before.`
    if (after < before + WORTH)
      return setSnapped({
        id,
        said: `No camera near it fits better: ${Math.round(100 * before)}% of the lines lie on edges.`,
      })
    setSnapped({
      id,
      camera: next,
      said: `${shares} ${clear ? 'Nothing else near it fits as well.' : 'Another direction fits about as well, so look closely, and undo it if it is wrong.'}`,
    })
    onSnap(next)
  }
  const snapNow = useEffectEvent(() => {
    setSnapWaits(undefined)
    void snap()
  })
  const askSnap = () => {
    if (!on.fit) choose({ ...on, fit: true })
    setSnapWaits(id)
  }
  const askedElsewhere = useEffectEvent(askSnap)
  useEffect(() => {
    if (!snapAsked) return
    snapAsked()
    askedElsewhere()
  }, [snapAsked])
  // The first time, the photo has to be read and the lines made.
  const goSnap = snapWaits === id && fit.ready && !moving
  useEffect(() => {
    if (goSnap) snapNow()
  }, [goSnap])
  const drawing = useModelLines({
    stage: picture?.stage,
    // Worked out again at each step of a movement, they would hold it up.
    pose: moving || fit.fitted ? undefined : pose,
    outdoors: outdoorLines,
    inside,
    indoors,
    on,
  })
  // The spot is of one floor's model: in another's it is somewhere else.
  const ring = useMemo(() => {
    if (!pose || !sought || sought.floor !== floor) return
    const { transform, pixel } = surfaceCamera({ eye: eyeOf(pose), pose })
    const seen = transform(...sought.at)
    if (seen[2] < 0.1) return
    const [x, y] = pixel(seen)
    const at = [x / pose.width, y / pose.height] as const
    return at.every((share) => share > 0 && share < 1) ? at : undefined
  }, [pose, sought, floor])
  const [showAround, setShowAround] = useState(true)
  const errors = useMemo(() => (pose && points?.length && !pano ? pointErrors(pose, points) : []), [pose, points, pano])
  const out = middle(errors.map(({ off }) => off))
  const notes = useBesideNotes({
    correction,
    marking,
    onMarking,
    shape: size.width / size.height,
    ...(pano &&
      camera &&
      pose && {
        toWhole: (at: Share) => wholeShare(pose, camera, at),
        toSeen: (at: Share) => seenShare(pose, camera, at),
      }),
    spotsOf: (points) => {
      // From a direction that nobody gave, a drawing is on nothing of the model.
      if (!pose || !picture || !camera || undirected) return {}
      const { stage } = picture
      stage.show(indoors)
      const found = spotsAt(
        stage,
        { eye: eyeOf(pose), pose },
        points.map(([x, y]) => ({ x, y })),
        floor,
      )
      return {
        spots: found.map((one) => {
          if (!one) return null
          const [x, y, z] = one.at
          const [lng, lat] = placeOf(x, z)
          return [Number(lng.toFixed(7)), Number(lat.toFixed(7)), Number(y.toFixed(2))]
        }),
        camera: cameraOf(camera),
      }
    },
  })
  const { lightFor } = view
  const gateOpen = useGateThen(view.settings.gate, photo.time)
  const light = useMemo(() => lightFor(photo.time), [lightFor, photo.time])
  // What `npm run photo-corrections -- check` holds many photos against, from outside.
  useEffect(() => {
    nowInUse(picture && { model: { stage: picture.stage, indoors, outdoors: outdoorLines, inside }, picture, light })
    return () => nowInUse(undefined)
  }, [picture, indoors, outdoorLines, inside, light])
  const scene: PhotoScene = {
    view:
      pose && picture ? (
        <ModelView
          {...{ picture, engine, pose, indoors, light }}
          theatre={view.settings.theatre}
          gateOpen={gateOpen}
          month={monthOf(photo)}
        />
      ) : null,
    live: !!pano && !lining,
    camera: pose,
    turn: pano || !locked ? turn : undefined,
    // Looking around in a panorama keeps nothing. Any other drag is saved, on a server for everyone.
    askOnTouch: !pano || lining,
    guides: (drawing || fit.fitted || ring || errors.length > 0) && (
      <>
        {showErrors && <PointErrors errors={errors} />}
        {fit.fitted ? <LineFitMarks fitted={fit.fitted} /> : drawing && <Lines draw={drawing} />}
        {ring && <SpotRing at={ring} hidden={!shows} />}
      </>
    ),
    pick:
      // A comment is no question about the spot.
      pose && picture && onSpot && !marking.open
        ? (at) => {
            const { stage } = picture
            stage.show(indoors)
            const found = spotAt(stage, { eye: eyeOf(pose), pose }, at, floor)
            setMissed(!found)
            if (found) onSpot(found)
          }
        : undefined,
    over: notes.over,
  }
  const failed = outdoors && 'error' in outdoors ? outdoors.error : undefined
  const why = (layer: CampusPhotoLayer) => {
    if (layer === 'walls' && !floor) return { unavailable: 'Indoors only' }
    if (layer === 'hiddenLines') return {}
    if (layer === 'fit')
      return pano ? { unavailable: 'Not on a panorama' } : on.fit && !fit.ready ? { status: 'Being made' } : {}
    if (layer !== 'walls' && failed) return { unavailable: 'Not made' }
    return on[layer] && !(layer === 'walls' ? inside : outdoors) ? { status: 'Being made' } : {}
  }
  const count = photoLayerIds.filter((layer) => on[layer] && !('unavailable' in why(layer))).length
  const layers = camera && (
    <PhotoLayersButton on={count} testId="beside-layers">
      <LayerList
        subject="the photo"
        groups={layerGroups.map((group) => ({
          ...group,
          items: photoLayerIds.flatMap((layer) => {
            const { label, source, symbol, ...facts } = photoLayers[layer]
            return facts.group === group.id ? [photoLayerItem({ id: layer, label, source, symbol, ...why(layer) })] : []
          }),
        }))}
        visibility={on}
        onChange={(layer, shown) => choose({ ...on, [layer]: shown })}
        onReset={() => choose(layersOn())}
      />
    </PhotoLayersButton>
  )

  const note = !camera ? 'This photo has no direction yet. Place it on the map to see the model from there.' : waiting
  const hint = undirected
    ? `Which way it looks is not known, so the model looks north from its place. ${locked ? EDIT : 'Drag'} either picture until the two agree, then save.`
    : lining
      ? 'Drag either picture until the model is where the panorama has it.'
      : wasShown
        ? `As it was before. Since then: ${moveWords(before, photo.camera!)}.`
        : pano
          ? 'Drag either picture to look around. The model turns with you.'
          : held
            ? `The model stands where the photo is on the map. ${photo.check === 'checked' ? 'A person checked this place.' : `${states[stateOf(photo)]}: no person has checked it.`}`
            : locked
              ? `The model stands where the photo is on the map.${onEditing ? ' Edit place lets you move and turn it.' : ''}`
              : touch
                ? 'The model stands where the photo is on the map. Press Turn, then drag either picture, to turn it.'
                : `The model stands where the photo is on the map. Drag either picture to turn it${place === 'pane' ? ', or the red dot to move it' : ''}.`
  const name = photo.title ?? photo.name
  const inPane = place === 'pane'
  const inWindow = place === 'window'
  const modes = camera && (
    <>
      <CompareModes<never> mode={asked} onMode={setMode} comparison={comparison} />
      <CompareSettings comparison={comparison} blink={mode === 'blink'} blend={mode === 'blend'} />
    </>
  )
  const buttons = (
    <>
      {modes}
      {onEditing && camera && (
        <Button
          size="sm"
          touchSize="default"
          variant={editing ? 'default' : 'outline'}
          aria-pressed={editing}
          disabled={held}
          title={
            held
              ? photo.check === 'checked'
                ? 'A person checked this place. Take that tick back to change it.'
                : 'It can be changed when the page is done with what it is doing.'
              : 'Move and turn the photo on the map and beside the model. Until then nothing moves it.'
          }
          onClick={() => onEditing(!editing)}
        >
          <Pencil /> {editing ? 'Done editing' : 'Edit place'}
        </Button>
      )}
      {!sharedUrl && (
        <Button size="sm" touchSize="default" variant="outline" onClick={() => onMarking({ open: true })}>
          <MessageSquarePlus /> Comment
        </Button>
      )}
      {camera && (
        <ModelViewOptions
          model={view}
          time={photo.time}
          indoors={!!floor}
          rooms={indoors}
          trouble={engineTrouble}
          className={inPane ? 'max-md:hidden' : undefined}
        />
      )}
      {camera && pano && (
        <>
          <NumericRangeField
            className="w-36"
            label="Lens"
            unit="°"
            min={LENS.min}
            max={LENS.max}
            step={5}
            value={lens}
            onChange={setLens}
          />
          {editing && (
            <Button
              size="sm"
              variant={lining ? 'default' : 'outline'}
              aria-pressed={lining}
              disabled={locked}
              onClick={() => setTurning(!turning)}
            >
              <Move3d /> Line it up
            </Button>
          )}
        </>
      )}
      {!!around.length && (
        <Button
          size="sm"
          touchSize="default"
          variant="outline"
          aria-pressed={showAround}
          className={cn(showAround && 'bg-accent text-accent-foreground', inPane && 'max-md:hidden')}
          onClick={() => setShowAround(!showAround)}
        >
          <Images /> Around it ({around.length})
        </Button>
      )}
      {before && (
        <SegmentedControl
          label="The camera as it was before, or now"
          size="sm"
          fullWidth={false}
          value={wasShown ? 'before' : 'now'}
          onChange={(value) => showBefore(value === 'before')}
          options={[
            {
              value: 'before',
              label: 'Before',
              title: 'Before the agent changed it',
            },
            { value: 'now', label: 'Now' },
          ]}
        />
      )}
      {wasShown && onRestore && !held && (
        <Button
          size="sm"
          touchSize="default"
          variant="outline"
          onClick={() => {
            onRestore(before)
            setAsBefore(undefined)
            onBefore?.(undefined)
          }}
        >
          <RotateCcw /> Put it back so
        </Button>
      )}
      {cameFrom && !pano && (
        <Button size="sm" touchSize="default" variant="outline" disabled={moving || !picture} onClick={goThere}>
          <Play /> Play the move
        </Button>
      )}
      {onSnap && editing && camera && !pano && (
        <Button
          size="sm"
          touchSize="default"
          variant="outline"
          disabled={locked || undirected || !picture || !!snapWaits || fit.snapping}
          title={
            undirected
              ? 'Turn it first until it looks about the right way.'
              : 'Moves and turns the camera a little, until the lines of the model lie on the edges of the photo.'
          }
          onClick={askSnap}
        >
          <Magnet /> {snapWaits || fit.snapping ? 'Snapping…' : 'Snap to the lines'}
        </Button>
      )}
      {camera && !pano && (
        <Button
          size="sm"
          touchSize="default"
          variant="outline"
          aria-pressed={on.fit}
          className={cn('tabular-nums', on.fit && 'bg-accent text-accent-foreground')}
          title="Colours the lines of the model by how they lie on the photo: green on an edge, amber beside one, red where there is none."
          onClick={() => choose({ ...on, fit: !on.fit })}
        >
          <LineSquiggle /> Lines{fit.fitted ? ` ${Math.round(100 * fit.fitted.share)}%` : ' by fit'}
        </Button>
      )}
      {out !== undefined && (
        <Button
          size="sm"
          touchSize="default"
          variant="outline"
          aria-pressed={showErrors}
          className={cn('tabular-nums', showErrors && 'bg-accent text-accent-foreground')}
          title={`${errors.length} known points. Each line goes from a thing in the photo to where this camera puts it.`}
          onClick={() => setShowErrors(!showErrors)}
        >
          <Spline /> Off by {degrees(out)}
        </Button>
      )}
      {onUndo && (
        <Button size="sm" touchSize="default" variant="outline" disabled={held || moving || wasShown} onClick={onUndo}>
          <Undo2 /> Undo
        </Button>
      )}
      {onAdd && (
        <Button
          size="sm"
          touchSize="default"
          variant={inPane ? 'default' : 'outline'}
          // A phone's pane has no room for it over the picture. The photo's own panel has it too.
          className={inPane ? 'max-md:hidden' : undefined}
          onClick={onAdd}
        >
          Something is missing here
        </Button>
      )}
    </>
  )
  // The way to comment lies where the buttons were, as large as they are, so the pictures do not move under it.
  const controls = (
    <div className="grid min-w-0 flex-1">
      <div
        className={cn('flex flex-wrap items-center gap-2 [grid-area:1/1]', marking.open && 'invisible')}
        {...inertProps(marking.open)}
      >
        {buttons}
      </div>
      {marking.open && (
        <div className="flex flex-wrap content-start items-center gap-2 [grid-area:1/1]">
          {modes}
          {notes.bar}
        </div>
      )}
    </div>
  )
  const compared = (
    <>
      <div className="relative min-h-0 flex-1">
        <PhotoStage
          className="absolute inset-0"
          label="the photo and the model"
          testId="beside"
          mode={mode}
          size={size}
          comparison={comparison}
          scene={scene}
          photo={
            !src ? (
              <p className="p-4 text-xs text-muted-foreground">Its picture is not in this browser.</p>
            ) : pano && pose && camera ? (
              <Suspense fallback={null}>
                <PanoramaView src={src} alt={name} camera={pose} facing={camera} />
              </Suspense>
            ) : (
              <img
                src={src}
                alt={name}
                draggable={false}
                className="block size-full object-contain"
                onLoad={(event) => measure(event.currentTarget)}
              />
            )
          }
        />
        {layers}
      </div>
      <p role="status" className={cn('text-xs text-muted-foreground', inPane && 'md:pl-6')}>
        {note ||
          ((snapWaits || fit.snapping) && 'Laying the lines of the model on the photo…') ||
          (snapped?.id === id && (!snapped.camera || sameCamera(snapped.camera, camera)) && snapped.said) ||
          (missed && 'The model has nothing there. Click a wall, a door or the ground.') ||
          (notes.drawing ? DRAW.with : marking.open ? DRAW.without : onSpot ? `${FIND} ${hint}` : hint)}
      </p>
      {/* The sidebar has it beside the pane. */}
      {inWindow && marking.open && (
        // One height, so the pictures stay where they are once there is more to write in.
        <div className="max-h-48 shrink-0 overflow-y-auto border-t pt-2 md:h-44">
          <FixForm wide correction={correction} onNote={(note) => onMarking({ open: true, note })} />
        </div>
      )}
      {showAround && !!around.length && (
        <PhotosAround
          // The handle that puts the sidebar away lies over the pane's left edge.
          className={inPane ? 'max-md:hidden md:pl-6' : undefined}
          around={around}
          urls={urls}
          onOpen={onOpen}
          onStand={locked ? undefined : onStand}
          onHint={onHint}
        />
      )}
    </>
  )
  if (place === 'panel')
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex shrink-0">{controls}</div>
        {compared}
      </div>
    )
  if (inWindow)
    return (
      <DialogShell
        title={name}
        subtitle="Beside the campus model"
        className={PHOTO_WINDOW_CLASS}
        // On a phone the whole picture is in view under the window's name and buttons, with nothing to scroll.
        bodyClassName="flex h-[max(18rem,calc(96dvh-17rem))] flex-col gap-2 sm:h-auto workspace-sm:min-h-0"
        expandable
        onClose={() => onClose?.()}
        toolbar={
          // The arrow keys go through the photos here too (`PhotoLibrary.tsx`).
          <div data-photo-steps className="flex flex-wrap items-center gap-2">
            {steps}
            {controls}
          </div>
        }
      >
        {compared}
      </DialogShell>
    )
  return (
    <section
      aria-label="The photo beside the model"
      className={cn('flex flex-col gap-2 border-b bg-background p-2 text-foreground', className)}
      style={{ paddingTop: 'calc(0.5rem + var(--map-mobile-toolbar-height, 0px))' }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {steps}
        <div className="flex min-w-0 flex-1 max-md:order-last max-md:w-full max-md:flex-none">{controls}</div>
        <div className="ml-auto flex gap-1">
          <Button size="icon-xs" touchSize="default" variant="ghost" aria-label="Full screen" onClick={onEnlarge}>
            <Maximize2 />
          </Button>
          <Button size="icon-xs" touchSize="default" variant="ghost" aria-label="Close the model" onClick={onClose}>
            <X />
          </Button>
        </div>
      </div>
      {compared}
    </section>
  )
}
