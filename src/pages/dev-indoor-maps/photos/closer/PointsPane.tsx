/**
 * The matching points of the open photo with another photo, or with the 3D model. The points come by themselves; what a
 * person changes of them is kept, and the camera that they give the photo is worked out again each time.
 *
 * The model has few marks that a matcher could find in a photo, so its automatic points come by way of the photos near
 * the open one: a thing that is in both is looked up in the model from the camera of the other.
 */
import { useMemo, useState } from 'react'
import { Box, Crosshair } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { projectToPhoto } from '@/lib/photoMatching/photoPose'
import { useRealisticModel } from '../../walk/ModelPicture'
import { placeOf as onEarth } from '../../walk/outdoors'
import { useModelSettings } from '../../walk/useModelSettings'
import type { Around } from '../around'
import {
  floorOf,
  isMatched,
  isTrusted,
  monthOf,
  type LibraryPhoto,
  type PhotoCamera,
  type PhotoLevel,
} from '../library'
import { useFullPhoto } from '../desk/useFullPhoto'
import { PhotosAround } from '../PhotosAround'
import { eyeOf, spotsAt } from '../sightings'
import { Working } from '../Working'
import { useModelImage } from './modelImage'
import { pairOf, pointErrors, pointsOff, viewOf, type KnownPoint, type Size } from './pairs'
import { PairView, type PairSide } from './PairView'
import { degrees } from './pointColours'
import { cameraOn, pairFrom, pointsFrom, type End, type PairedPoint, type Share } from './points'
import type { PointEdits } from './usePointEdits'
import type { Pairs } from './usePairs'

/** Pixels on the longer side of the picture of the model. */
const SIDE = 1100
/** Of each photo that the model's points come by. */
const EACH = 60
const MODEL = 'model'
export type Beside = typeof MODEL | (string & {})
/** How a camera from points is written down in the library. */
export const FROM_POINTS = 'Placed from matching points'

const NONE: readonly PairedPoint[] = []

export default function PointsPane({
  photo,
  camera,
  beside,
  among,
  around,
  urls,
  work,
  edits,
  locked,
  onBeside,
  onPlace,
}: {
  /** As it is being placed. */
  photo: LibraryPhoto
  /** The camera it has, or the one that the model is looked at from until it has one. */
  camera?: PhotoCamera
  /** What it is compared with. The likeliest of `among`, where nobody said. */
  beside?: Beside
  /** The photos it is compared with by itself, the likeliest first. */
  among: readonly LibraryPhoto[]
  /** Others to choose from. */
  around: readonly Around[]
  urls: ReadonlyMap<string, string>
  work: Pairs
  edits: PointEdits
  /** A person checked its place, or a search has it. */
  locked: boolean
  onBeside: (beside: Beside) => void
  onPlace: (found: { camera: PhotoCamera; level?: PhotoLevel; how: string }) => void
}) {
  const shared = useMemo(
    () =>
      new Map(
        [...among, ...around.map((one) => one.photo)].flatMap(({ id }) => {
          const both = pairOf(work.pairs, photo.id, id)
          return both ? [[id, both.matches.length] as const] : []
        }),
      ),
    [among, around, work.pairs, photo.id],
  )
  const comparing = work.share !== undefined
  /** The first until all are compared, and then the one that shares the most. */
  const other = useMemo(() => {
    if (beside === MODEL) return
    const asked = beside && [...among, ...around.map((one) => one.photo)].find(({ id }) => id === beside)
    if (asked || comparing) return asked || among[0]
    return [...among].sort((a, b) => (shared.get(b.id) ?? 0) - (shared.get(a.id) ?? 0))[0]
  }, [beside, among, around, comparing, shared])
  const onModel = !other
  /** Those whose camera says where on the model the things in them are. */
  const guides = useMemo(() => {
    const known = among.filter((one) => one.camera && isMatched(one))
    const sure = known.filter(isTrusted)
    return sure.length ? sure : known
  }, [among])
  const level = (other ?? photo).level ?? guides[0]?.level
  const floor = floorOf(level)
  const view = useModelSettings()
  const { picture, indoors, note } = useRealisticModel(floor)

  /** How large the photo is, in the pixels that all is worked out in. */
  const size = useMemo((): Size => {
    const { width = 3, height = 4 } = photo
    const scale = SIDE / Math.max(width, height)
    return { width: Math.round(width * scale), height: Math.round(height * scale) }
  }, [photo])
  const placed = isMatched(photo) ? photo.camera : undefined
  const start = useMemo(() => {
    const from = placed ?? other?.camera ?? guides[0]?.camera ?? camera
    const lens = placed?.hfov ?? photo.phone?.hfov ?? photo.camera?.hfov
    // The crop of another photo is its own.
    return from && (from === placed ? from : { ...from, shiftX: 0, shiftY: 0, ...(lens && { hfov: lens }) })
  }, [placed, other, guides, camera, photo])
  const drawn = useMemo(() => {
    const from = camera ?? start
    return onModel && from ? viewOf(from, size) : undefined
  }, [onModel, camera, start, size])
  const light = useMemo(() => view.lightFor(photo.time), [view, photo.time])
  const modelUrl = useModelImage(picture, drawn, { indoors, light, month: monthOf(photo) })

  /** Where on the campus the things are that a camera has at places in its picture. */
  const lookUp = useMemo(() => {
    if (!picture) return
    return (from: PhotoCamera, of: Size, places: readonly Share[]) => {
      const pose = viewOf(from, of)
      picture.stage.show(indoors)
      return spotsAt(picture.stage, { eye: eyeOf(pose), pose }, places, floor).map((spot): PairedPoint['at'] => {
        if (!spot) return
        const [lng, lat] = onEarth(spot.at[0], spot.at[2])
        return { lng, lat, elevation: spot.at[1] }
      })
    }
  }, [picture, indoors, floor])

  const automatic = useMemo((): readonly PairedPoint[] => {
    if (other) {
      const both = pairOf(work.pairs, photo.id, other.id)
      return both ? pointsFrom(both) : NONE
    }
    if (!lookUp || comparing) return NONE
    const each = guides.map((guide): PairedPoint[] => {
      const both = pairOf(work.pairs, photo.id, guide.id)
      if (!both || floorOf(guide.level) !== floor) return []
      const some = pointsFrom(both).slice(0, EACH)
      const at = lookUp(guide.camera!, both.sizes[1], some.map(({ b }) => b!)) // prettier-ignore
      return some.flatMap(({ id, a }, i) => (at[i] ? [{ id: `${guide.id} ${id}`, a, at: at[i] }] : []))
    })
    // Of each photo in turn, as the first ones are those that show.
    return Array.from({ length: EACH }, (_, i) => each.flatMap((some) => some[i] ?? [])).flat()
  }, [other, lookUp, comparing, guides, floor, work.pairs, photo.id])
  const key = `${photo.id} ${other?.id ?? MODEL}`
  const edited = edits.of(key)
  const kept = edited ?? automatic
  const theirs = useMemo(() => (other ? { width: other.width ?? 3, height: other.height ?? 4 } : size), [other, size])
  const points = useMemo(() => {
    if (other || !drawn) return kept
    return kept.map((point) => {
      const { x, y } = (point.at && projectToPhoto(drawn, point.at.lng, point.at.lat, point.at.elevation)) ?? { x: -1, y: -1 } // prettier-ignore
      const b = { x: x / size.width, y: y / size.height }
      return { ...point, b: b.x >= 0 && b.y >= 0 && b.x <= 1 && b.y <= 1 ? b : undefined }
    })
  }, [other, drawn, kept, size])

  /** Each with its place on the campus, where it has one. */
  const known = useMemo(() => {
    const at = !other
      ? kept.map((one) => one.at)
      : lookUp && other.camera && isMatched(other) && !other.pano
        ? lookUp(other.camera, theirs, kept.map(({ b }) => b!)) // prettier-ignore
        : []
    return kept.flatMap(({ a }, i): KnownPoint[] => (at[i] ? [{ ...a, at: at[i] }] : []))
  }, [other, kept, lookUp, theirs])
  const fit = useMemo(() => (start ? cameraOn(start, size, known) : undefined), [start, size, known])
  const found = fit?.sound ? fit : undefined
  const off = useMemo(() => {
    const mine = found?.camera ?? photo.camera
    if (!mine) return
    if (other) return other.camera && pointsOff(pairFrom(kept, [size, theirs]), mine, other.camera)
    const pose = viewOf(mine, size)
    return kept.map(({ a, at }) => (at ? (pointErrors(pose, [{ ...a, at }])[0]?.off ?? 180) : 180))
  }, [found, photo.camera, other, kept, size, theirs])

  const [missed, setMissed] = useState(false)
  /** Where a place in the other picture is, once the model said what is there. */
  const landed = (b: Share): Pick<PairedPoint, 'b' | 'at'> | undefined => {
    if (other) return { b }
    const at = drawn && lookUp?.(drawn, size, [b])[0]
    setMissed(!at)
    return at && { at }
  }
  const change = (next: readonly PairedPoint[]) => edits.put(key, next)
  const add = (a: Share, b: Share) => {
    const there = landed(b)
    if (there) change([{ id: crypto.randomUUID(), a, own: true, ...there }, ...kept])
  }
  const move = (id: string, end: End, to: Share) => {
    const there = end === 'a' ? { a: to } : landed(to)
    if (there) change(kept.map((one) => (one.id === id ? { ...one, ...there, own: true } : one)))
  }

  const sides: [PairSide, PairSide] = [
    { name: photo.title ?? photo.name, src: useFullPhoto(photo.id) ?? urls.get(photo.id), ...size },
    { name: other ? (other.title ?? other.name) : 'The 3D model', ...theirs },
  ]
  const full = useFullPhoto(other?.id)
  sides[1].src = other ? (full ?? urls.get(other.id)) : modelUrl

  const agree = off?.filter((one) => one <= 1).length ?? 0
  const moves = found && camera && (found.metres > 0.05 || found.turned > 0.1)
  const said = work.trouble
    ? work.trouble
    : missed
      ? 'The model has nothing there. Click a wall, a door or the ground.'
      : onModel && note
        ? note
        : onModel && !drawn
          ? 'Say first about where it was taken, so the model can be seen from there.'
          : comparing && !kept.length
            ? ''
            : !kept.length
              ? onModel
                ? 'No photo near it gives points on the model. Add some: click a thing in the photo, then the same thing in the model.'
                : 'Nothing was found that is in both. Add points yourself, or choose another picture below.'
              : [
                  `${kept.length} points${off ? `, and ${found ? 'one camera agrees' : 'the cameras agree'} with ${agree === kept.length ? 'all' : agree || 'none'} of them` : ''}.`,
                  found && !locked && moves && placed
                    ? `It is ${found.metres < 0.05 ? 'turned' : `${found.metres.toFixed(1)} m and`} ${degrees(found.turned)} from the one the photo has.`
                    : found && !moves && placed
                      ? 'It is the one the photo has.'
                      : found
                        ? 'The photo can be placed from them.'
                        : note && known.length === 0
                          ? note
                          : known.length >= 2
                            ? 'They do not agree on a place. Remove those that are not the same thing.'
                            : '',
                ]
                  .filter(Boolean)
                  .join(' ')
  return (
    <PairView
      key={key}
      sides={sides}
      points={points}
      off={off}
      said={said}
      locked={locked}
      over={
        comparing && !kept.length ? (
          <Working
            title="Finding the points in both"
            detail={onModel ? 'Through the photos near it' : 'In this browser'}
            share={work.share}
            picture={sides[0].src}
            onStop={work.stop}
          />
        ) : onModel && drawn && !modelUrl && !(note && picture) ? (
          <Working title={note || 'Opening the model…'} />
        ) : undefined
      }
      onAdd={add}
      onMove={move}
      onRemove={(ids) => change(kept.filter(({ id }) => !ids.has(id)))}
      onUndo={edited && (() => edits.back(key))}
      onRestart={edited && automatic.length ? () => edits.back(key, true) : undefined}
      actions={
        <Button
          size="xs"
          className="ml-auto"
          disabled={locked || !found || (!!placed && !moves)}
          title="Puts the photo where these points say. It is kept once you save it."
          onClick={() => found && onPlace({ camera: found.camera, level, how: FROM_POINTS })}
        >
          <Crosshair /> Place it from these
        </Button>
      }
    >
      <PhotosAround
        around={around}
        urls={urls}
        marked={other ? [other.id] : []}
        points={shared}
        onOpen={onBeside}
        first={
          <li className="w-20 shrink-0">
            <button
              type="button"
              aria-pressed={onModel}
              className={cn(
                'flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-sm border bg-muted text-2xs hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                onModel && 'border-primary ring-1 ring-primary',
              )}
              onClick={() => onBeside(MODEL)}
            >
              <Box aria-hidden className="size-5" />
              3D model
            </button>
          </li>
        }
      />
    </PairView>
  )
}
