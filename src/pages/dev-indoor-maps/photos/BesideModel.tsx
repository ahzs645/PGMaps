/**
 * A photo beside the campus model from the same camera, and on to the next photo without leaving. The model is the one
 * of the first-person view (`?view=walk`), so its paths, stairs, railings, trees and rooms are all there to compare.
 * It is built once and one renderer stays open; only its camera changes.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { CompareModes, CompareSettings, type SharedCompareMode } from '@/components/photo-matching/CompareControls'
import { usePhotoComparison } from '@/components/photo-matching/PhotoComparison'
import type { CameraAngles, PhotoScene } from '@/components/photo-matching/photoScene'
import { PhotoStage } from '@/components/photo-matching/PhotoStage'
import { Button } from '@/components/ui/button'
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
import { useWorld } from '../walk/useWorld'
import type { World } from '../walk/world'
import { floorOf, type LibraryPhoto } from './library'
import { photoFile } from './libraryStore'

const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
const PLACE = { lng: -122.814, lat: 53.8925 }
/** The shape of a photo whose size is not on record. */
const SHAPE = { width: 3, height: 4 }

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
  const { width, height } = useElementSize(host)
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

export default function BesideModel({
  photo,
  url,
  locked,
  steps,
  className,
  onTurn,
  onAdd,
  onClose,
}: {
  photo: LibraryPhoto
  /** Its small picture. */
  url?: string
  /** Its camera is not to be turned. */
  locked: boolean
  /** The way to the photos before and after it. */
  steps: ReactNode
  className?: string
  onTurn: (angles: CameraAngles) => void
  onAdd: () => void
  onClose: () => void
}) {
  const [mode, setMode] = useState<SharedCompareMode>('side')
  const comparison = usePhotoComparison()
  const answer = useWorld(false)
  const world = answer && 'world' in answer ? answer.world : undefined
  const picture = usePicture(world)
  const floor = floorOf(photo.level)
  const { indoors, trouble } = useIndoors(floor)
  const src = useLargePicture(photo.id, url)
  const { camera, width, height } = photo
  const [measured, setMeasured] = useState<{ id: string; width: number; height: number }>()
  const id = photo.id
  const measure = useCallback(
    (image: HTMLImageElement) =>
      setMeasured((was) =>
        was?.id === id ? was : { id, width: image.naturalWidth || 3, height: image.naturalHeight || 4 },
      ),
    [id],
  )
  const size = useMemo(
    () => (width && height ? { width, height } : measured?.id === id ? measured : SHAPE),
    [width, height, measured, id],
  )
  const pose = useMemo(
    () => (camera ? cameraFromEye({ ...size, exif: NO_TAGS }, spot(camera), camera) : undefined),
    [size, camera],
  )
  const ready = picture && picture !== 'none' && (!floor || indoors)
  const scene: PhotoScene = {
    view: pose && ready ? <ModelView picture={picture} pose={pose} indoors={indoors} /> : null,
    live: false,
    camera: pose,
    turn: locked ? undefined : onTurn,
  }
  const note = !camera
    ? 'This photo has no direction yet. Place it on the map to see the model from there.'
    : answer && 'error' in answer
      ? answer.error
      : picture === 'none'
        ? 'This browser could not start 3D drawing.'
        : (trouble ?? (ready ? '' : world ? 'Building the floor…' : 'Building the campus…'))
  return (
    <section
      aria-label="The photo beside the model"
      className={cn('flex flex-col gap-2 border-b bg-background p-2 text-foreground', className)}
      style={{ paddingTop: 'calc(0.5rem + var(--map-mobile-toolbar-height, 0px))' }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {steps}
        <CompareModes<never> mode={mode} onMode={setMode} comparison={comparison} />
        <CompareSettings comparison={comparison} blink={mode === 'blink'} blend={mode === 'blend'} />
        <Button size="sm" onClick={onAdd}>
          Something is missing here
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Close the model" className="ml-auto" onClick={onClose}>
          <X />
        </Button>
      </div>
      <PhotoStage
        className="min-h-0 flex-1"
        label="the photo and the model"
        testId="beside"
        mode={mode}
        size={size}
        comparison={comparison}
        scene={scene}
        photo={
          src ? (
            <img
              src={src}
              alt={photo.title ?? photo.name}
              draggable={false}
              className="block size-full object-contain"
              onLoad={(event) => measure(event.currentTarget)}
            />
          ) : (
            <p className="p-4 text-xs text-muted-foreground">Its picture is not in this browser.</p>
          )
        }
      />
      <p role="status" className="text-xs text-muted-foreground">
        {note ||
          (locked
            ? 'A person checked this place, so it does not turn.'
            : 'The model stands where the photo is on the map. Drag either picture to turn it, or the red dot to move it.')}
      </p>
    </section>
  )
}
