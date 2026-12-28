/**
 * A photo beside the campus model from the same camera, and on to the next photo without leaving. The model is the one
 * of the first-person view (`?view=walk`), so its paths, stairs, railings, trees and rooms are all there to compare.
 * It is built once and one renderer stays open; only its camera changes, or the place it is shown in: a pane over the
 * map, or a window of its own. In a panorama one looks around, and the model turns with it.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Maximize2, Move3d, X } from 'lucide-react'
import { CompareModes, CompareSettings, type SharedCompareMode } from '@/components/photo-matching/CompareControls'
import { usePhotoComparison } from '@/components/photo-matching/PhotoComparison'
import { PHOTO_WINDOW_CLASS, photoLayerItem, PhotoLayersButton } from '@/components/photo-matching/PhotoLayers'
import { keepLayerChoices, keptLayerChoices } from '@/components/photo-matching/photoLayerChoices'
import type { CameraAngles, PhotoScene } from '@/components/photo-matching/photoScene'
import { PhotoStage } from '@/components/photo-matching/PhotoStage'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { LayerList } from '@/components/ui/layer-list'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { useElementSize } from '@/hooks/useElementSize'
import { resolveLight } from '@/lib/engines/conditions'
import { cn } from '@/lib/utils'
import { cameraFromEye, photoCamera, photoFrame, type Camera } from '../campusPhoto'
import { spot } from '../campusShot'
import { WALK_CONDITIONS, WALK_LIGHT } from '../walk/engines'
import type { Indoors } from '../walk/indoor.worker'
import { metres } from '../walk/outdoors'
import { createWalkStage, type WalkStage } from '../walk/stage'
import { useIndoors } from '../walk/useIndoors'
import { useOutdoorLines } from '../walk/useOutdoorLines'
import { useWorld } from '../walk/useWorld'
import type { World } from '../walk/world'
import { floorOf, type LibraryPhoto } from './library'
import { photoFile } from './libraryStore'
import { layerGroups, layersOn, photoLayerIds, photoLayers, type CampusPhotoLayer } from './photoLines'
import { useModelLines, type LineDrawing } from './useModelLines'

/** Three.js comes with it, and most photos are flat. */
const PanoramaView = lazy(() => import('@/components/photo-matching/PanoramaView'))

const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
const PLACE = { lng: -122.814, lat: 53.8925 }
/** The shape of a photo whose size is not on record. */
const SHAPE = { width: 3, height: 4 }
/** What is seen of a panorama at once: its shape, and degrees across to start with, at the least and at the most. */
const LOOK = { width: 1600, height: 1000 }
const LENS = { start: 85, min: 30, max: 110 }
const LAYERS_KEY = 'pgmaps.campus-photo-map.photo-layers'
/** Pixels across at which a line has its own width. A smaller picture has it heavier, to be seen. */
const FULL_WIDTH = 900

type Picture = { canvas: HTMLCanvasElement; stage: WalkStage }

/** One renderer for as long as the pane is open, on a canvas that moves with the way of comparing. */
function usePicture(world: World | undefined) {
  const [picture, setPicture] = useState<Picture | 'none'>()
  useEffect(() => {
    if (!world) return
    let made: Picture | 'none' | undefined
    // After the pane itself is drawn: this takes a moment.
    const frame = requestAnimationFrame(() => {
      try {
        const canvas = document.createElement('canvas')
        canvas.className = 'absolute inset-0 size-full'
        made = { canvas, stage: createWalkStage(canvas, world) }
        made.stage.light(resolveLight(WALK_CONDITIONS, { place: PLACE, today: new Date(), page: WALK_LIGHT }))
      } catch {
        // No 3D drawing here: the photo is still shown.
        made = 'none'
      }
      setPicture(made)
    })
    return () => {
      cancelAnimationFrame(frame)
      if (made && made !== 'none') made.stage.dispose()
      setPicture(undefined)
    }
  }, [world])
  return picture
}

function ModelView({ picture, pose, indoors }: { picture: Picture; pose: Camera; indoors?: Indoors }) {
  const host = useRef<HTMLDivElement>(null)
  // Its own size: on screen it is turned, and the box round a turned picture has another shape.
  const { width, height } = useElementSize(host, { box: 'content' })
  // The renderer's camera is upright. A bigger picture is drawn, turned by the roll, and its corners cut off.
  const { scale, camera } = useMemo(() => photoCamera(photoFrame(PLACE), pose), [pose])
  useEffect(() => {
    host.current?.replaceChildren(picture.canvas)
  }, [picture])
  useEffect(() => {
    if (!width || !height) return
    const { stage } = picture
    const [x, z] = metres.at([pose.lng, pose.lat])
    stage.show(indoors)
    stage.size(width, height, Math.min(window.devicePixelRatio, 2), camera.verticalFovDegrees)
    stage.draw({ eye: [x, pose.altitudeMeters, z], bearing: pose.bearing, pitch: pose.pitch })
  }, [picture, pose, camera, indoors, width, height])
  return (
    <div
      ref={host}
      className="pointer-events-none absolute left-1/2 top-1/2"
      style={{
        width: scale * 100 + '%',
        height: scale * 100 + '%',
        transform: `translate(-50%, -50%) rotate(${pose.roll}deg)`,
      }}
    />
  )
}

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

/** The photo at a size to read signs in, once it is open; its small picture until then. */
function useLargePicture(id: string, small: string | undefined) {
  const [large, setLarge] = useState<{ id: string; url: string }>()
  useEffect(() => {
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
  }, [id])
  return large?.id === id ? large.url : small
}

export type BesidePlace = 'pane' | 'window'

export default function BesideModel({
  photo,
  url,
  locked,
  place,
  steps,
  className,
  onEnlarge,
  onTurn,
  onAdd,
  onClose,
}: {
  photo: LibraryPhoto
  /** Its small picture. */
  url?: string
  /** Its camera is not to be turned. */
  locked: boolean
  /** Over the map, or in a window as large as the screen has room for. */
  place: BesidePlace
  /** The way to the photos before and after it. */
  steps: ReactNode
  /** For the pane. */
  className?: string
  /** From the pane to the window. */
  onEnlarge: () => void
  onTurn: (angles: Partial<CameraAngles> & Pick<CameraAngles, 'bearing'>) => void
  onAdd: () => void
  /** Leaves the pane or the window. */
  onClose: () => void
}) {
  const { camera, width, height, pano } = photo
  const [asked, setMode] = useState<SharedCompareMode>('side')
  // With no camera there is no model to hold the photo against.
  const mode = camera ? asked : 'photo'
  const comparison = usePhotoComparison()
  const answer = useWorld(false)
  const world = answer && 'world' in answer ? answer.world : undefined
  const picture = usePicture(world)
  const floor = floorOf(photo.level)
  const [on, setOn] = useState(() => layersOn(keptLayerChoices(LAYERS_KEY)))
  const outdoors = useOutdoorLines(photoLayerIds.some((id) => id !== 'walls' && id !== 'hiddenLines' && on[id]))
  const { indoors, lines: inside, trouble } = useIndoors(floor, !!floor && (on.walls || on.stairs))
  const src = useLargePicture(photo.id, url)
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
  const stage = picture && picture !== 'none' && (!floor || indoors) ? picture.stage : undefined
  const drawing = useModelLines({
    stage,
    pose,
    outdoors: outdoors && 'lines' in outdoors ? outdoors.lines : undefined,
    inside,
    indoors,
    on,
  })
  const ready = !!stage
  const scene: PhotoScene = {
    view: pose && picture && picture !== 'none' && ready ? <ModelView {...{ picture, pose, indoors }} /> : null,
    live: !!pano && !lining,
    camera: pose,
    turn: pano || !locked ? turn : undefined,
    guides: drawing && <Lines draw={drawing} />,
  }
  const failed = outdoors && 'error' in outdoors ? outdoors.error : undefined
  const why = (layer: CampusPhotoLayer) => {
    if (layer === 'walls' && !floor) return { unavailable: 'Indoors only' }
    if (layer === 'hiddenLines') return {}
    if (layer !== 'walls' && failed) return { unavailable: 'Not made' }
    return on[layer] && !(layer === 'walls' ? inside : outdoors) ? { status: 'Being made' } : {}
  }
  const choose = (next: typeof on) => {
    setOn(next)
    keepLayerChoices(LAYERS_KEY, next)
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

  const note = !camera
    ? 'This photo has no direction yet. Place it on the map to see the model from there.'
    : answer && 'error' in answer
      ? answer.error
      : picture === 'none'
        ? 'This browser could not start 3D drawing.'
        : (trouble ?? (ready ? '' : world ? 'Building the floor…' : 'Building the campus…'))
  const hint = lining
    ? 'Drag either picture until the model is where the panorama has it.'
    : pano
      ? 'Drag either picture to look around. The model turns with you.'
      : locked
        ? 'A person checked this place, so it does not turn.'
        : `The model stands where the photo is on the map. Drag either picture to turn it${place === 'pane' ? ', or the red dot to move it' : ''}.`
  const name = photo.title ?? photo.name
  const controls = (
    <>
      {camera && (
        <>
          <CompareModes<never> mode={asked} onMode={setMode} comparison={comparison} />
          <CompareSettings comparison={comparison} blink={mode === 'blink'} blend={mode === 'blend'} />
        </>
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
          <Button
            size="sm"
            variant={lining ? 'default' : 'outline'}
            aria-pressed={lining}
            disabled={locked}
            onClick={() => setTurning(!turning)}
          >
            <Move3d /> Line it up
          </Button>
        </>
      )}
      <Button size="sm" variant={place === 'pane' ? 'default' : 'outline'} onClick={onAdd}>
        Something is missing here
      </Button>
    </>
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
      <p role="status" className="text-xs text-muted-foreground">
        {note || hint}
      </p>
    </>
  )
  if (place === 'window')
    return (
      <DialogShell
        title={name}
        subtitle="Beside the campus model"
        className={PHOTO_WINDOW_CLASS}
        bodyClassName="flex min-h-[70dvh] flex-col gap-2 workspace-sm:min-h-0"
        expandable
        onClose={onClose}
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
        {controls}
        <div className="ml-auto flex gap-1">
          <Button size="icon-xs" variant="ghost" aria-label="Full screen" onClick={onEnlarge}>
            <Maximize2 />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label="Close the model" onClick={onClose}>
            <X />
          </Button>
        </div>
      </div>
      {compared}
    </section>
  )
}
