/**
 * The photos taken around the open one, hanging in the 3D campus where they were taken. One goes round the open photo:
 * a drag turns, the wheel comes nearer, and a click on another photo goes there.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { useElementSize } from '@/hooks/useElementSize'
import { pointInRing } from '@/lib/geo/pointInRing'
import { surfaceCamera, type Vec3 } from '@/lib/photoMatching/surfaceProjection'
import { cameraFromEye } from '../../campusPhoto'
import { useGateThen } from '../../state/gates'
import { ModelView, type RealisticModel } from '../../walk/ModelPicture'
import { metres, placeOf } from '../../walk/outdoors'
import type { ModelSettingsInUse } from '../../walk/useModelSettings'
import type { Around } from '../around'
import { floorOf, monthOf, type LibraryPhoto } from '../library'
import { eyeRound, FARS, hungAt, inTheWay, roundOf, turnedRound, type Hung, type Round } from './planes'
import { useRun } from './useRun'

const NO_TAGS = { position: null, heading: null, fov: null, takenAt: null, camera: null, altitudeMeters: null }
const LENS = 62
/** Metres before its camera that a photo hangs. */
const HANGS = { least: 0.5, inside: 0.5, outside: 2, most: 8 }
/** Degrees that a drag over the whole picture turns, and one press of a button. */
const DRAG = 200
const PRESS = 20
/** A hand may slip this far in a click, pixels. */
const STILL = 5
/** Kept from a wall behind, metres. */
const CLEAR = 0.25

export function PhotosInSpace({
  photo,
  around,
  urls,
  model: { picture, indoors, note },
  view,
  onOpen,
}: {
  photo: LibraryPhoto
  around: readonly Around[]
  urls: ReadonlyMap<string, string>
  model: RealisticModel
  view: ModelSettingsInUse
  onOpen: (id: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(host, { box: 'content' })
  const inside = floorOf(photo.level) !== undefined
  const gateOpen = useGateThen(view.settings.gate, photo.time)
  const [chosen, setHangs] = useState<number>()
  // In a room there is no space for large ones.
  const hangs = chosen ?? (inside ? HANGS.inside : HANGS.outside)
  const hung = useMemo(
    () =>
      [photo, ...around.map((one) => one.photo)].flatMap((one): Hung[] => {
        const url = urls.get(one.id)
        const at = url && hungAt(one, metres.at, hangs)
        return at ? [{ id: one.id, url, ...at, open: one.id === photo.id }] : []
      }),
    [photo, around, urls, hangs],
  )
  const { camera } = photo
  const middle = useMemo((): Vec3 | undefined => {
    if (!camera) return
    const [x, z] = metres.at([camera.lng, camera.lat])
    return [x, camera.altitudeMeters, z]
  }, [camera])
  const [round, setRound] = useState<Round>(() => roundOf(camera?.bearing ?? 0, inside))
  // From one photo to the next it goes there, and is not put there.
  const { share, start } = useRun(900)
  const [was, setWas] = useState<{ id: string; middle?: Vec3; from?: Vec3 }>({ id: photo.id, middle })
  if (was.id !== photo.id || was.middle !== middle)
    setWas({ id: photo.id, middle, from: was.id === photo.id ? undefined : was.middle })
  useEffect(() => {
    if (was.from) start()
  }, [was, start])
  const target =
    middle && was.from && share !== undefined
      ? (middle.map((v, i) => was.from![i] + (v - was.from![i]) * share) as unknown as Vec3)
      : middle
  const pose = useMemo(() => {
    if (!target || !width || !height) return
    let { far } = round
    if (picture && indoors) {
      // The eye stays on this side of the wall or the ceiling behind.
      picture.stage.show(indoors)
      const back = { bearing: (round.bearing + 180) % 360, pitch: -round.pitch, roll: 0 }
      const room = Math.min(
        ...picture.stage.sight({ eye: [...target], ...back }, 8, 8, 12).map((v) => v || far + CLEAR),
      )
      far = Math.max(0.05, Math.min(far, room - CLEAR))
    }
    const [x, y, z] = eyeRound(target, { ...round, far })
    const [lng, lat] = placeOf(x, z)
    const angles = { bearing: round.bearing, pitch: round.pitch, roll: 0, hfov: LENS }
    return cameraFromEye({ width, height, exif: NO_TAGS }, { lng, lat, elevation: y }, angles)
  }, [target, round, width, height, picture, indoors])
  /** All but those that the eye is right before, as they would hide the rest. */
  const seen = useMemo(() => {
    if (!pose) return hung
    const [x, z] = metres.at([pose.lng, pose.lat])
    return hung.filter((one) => one.open || !inTheWay(one, [x, pose.altitudeMeters, z]))
  }, [hung, pose])
  const [over, setOver] = useState<string>()
  /** The nearest photo under a place on the screen. */
  const at = (x: number, y: number) => {
    if (!pose) return
    const [ex, ez] = metres.at([pose.lng, pose.lat])
    const { transform, pixel } = surfaceCamera({ eye: [ex, pose.altitudeMeters, ez], pose })
    return seen
      .flatMap(({ id, corners }) => {
        const placed = corners.map((corner) => transform(...corner))
        if (placed.some(([, , away]) => away < 0.1)) return []
        const ring = placed.map((one) => pixel(one).slice(0, 2) as [number, number])
        return pointInRing(x, y, ring) ? [{ id, away: Math.min(...placed.map((one) => one[2])) }] : []
      })
      .sort((a, b) => a.away - b.away)[0]?.id
  }
  const grab = useRef<{ x: number; y: number; round: Round; moved: boolean }>(undefined)
  const nearer = (times: number) =>
    setRound((now) => ({ ...now, far: Math.max(FARS[0], Math.min(FARS[1], now.far * times)) }))
  // React's own wheel listener cannot keep the page from scrolling.
  useEffect(() => {
    const box = host.current
    if (!box) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const { deltaY } = event
      setRound((now) => ({ ...now, far: Math.max(FARS[0], Math.min(FARS[1], now.far * Math.exp(deltaY / 400))) }))
    }
    box.addEventListener('wheel', wheel, { passive: false })
    return () => box.removeEventListener('wheel', wheel)
  }, [])
  const light = useMemo(() => view.lightFor(photo.time), [view, photo.time])
  const named = [photo, ...around.map((one) => one.photo)].find(({ id }) => id === over)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-1">
          <Button
            size="icon-xs"
            variant="outline"
            aria-label="Go round to the left"
            onClick={() => setRound((now) => turnedRound(now, PRESS, 0))}
          >
            <RotateCcw />
          </Button>
          <Button
            size="icon-xs"
            variant="outline"
            aria-label="Go round to the right"
            onClick={() => setRound((now) => turnedRound(now, -PRESS, 0))}
          >
            <RotateCw />
          </Button>
          <Button size="icon-xs" variant="outline" aria-label="Nearer" onClick={() => nearer(0.75)}>
            <Plus />
          </Button>
          <Button size="icon-xs" variant="outline" aria-label="Farther off" onClick={() => nearer(1 / 0.75)}>
            <Minus />
          </Button>
        </div>
        <NumericRangeField
          className="w-40 text-xs [&_label]:text-xs"
          label="Photos hang at"
          unit="m"
          min={HANGS.least}
          max={HANGS.most}
          step={0.5}
          value={hangs}
          onChange={setHangs}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!camera}
          onClick={() => camera && setRound(roundOf(camera.bearing, inside))}
        >
          Behind the photographer
        </Button>
      </div>
      <div
        ref={host}
        data-testid="photos-in-space"
        className={`relative min-h-0 flex-1 touch-none overflow-hidden rounded-md bg-muted ${over ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          grab.current = { x: event.clientX, y: event.clientY, round, moved: false }
        }}
        onPointerMove={(event) => {
          const held = grab.current
          if (!held) {
            const rect = event.currentTarget.getBoundingClientRect()
            return setOver(at(event.clientX - rect.left, event.clientY - rect.top))
          }
          const [dx, dy] = [event.clientX - held.x, event.clientY - held.y]
          if (!held.moved && Math.hypot(dx, dy) < STILL) return
          held.moved = true
          setRound((now) => ({
            ...turnedRound(held.round, (dx / Math.max(1, width)) * DRAG, (-dy / Math.max(1, width)) * DRAG),
            far: now.far,
          }))
        }}
        onPointerUp={(event) => {
          const held = grab.current
          grab.current = undefined
          if (!held || held.moved) return
          const rect = event.currentTarget.getBoundingClientRect()
          const id = at(event.clientX - rect.left, event.clientY - rect.top)
          if (id && id !== photo.id) onOpen(id)
        }}
        onPointerCancel={() => (grab.current = undefined)}
        onPointerLeave={() => setOver(undefined)}
      >
        {pose && picture && (
          <ModelView {...{ picture, pose, indoors, light, hung: seen, gateOpen }} month={monthOf(photo)} />
        )}
      </div>
      <p role="status" className="truncate text-xs text-muted-foreground">
        {!camera
          ? 'This photo has no direction yet, so it cannot hang in the campus.'
          : note ||
            (named
              ? `${named.title ?? named.name}${named.id === photo.id ? ' (the open photo)' : ' · click to go there'}`
              : `${hung.length} photos hang where they were taken. Drag to go round, scroll to come nearer.`)}
      </p>
    </div>
  )
}
