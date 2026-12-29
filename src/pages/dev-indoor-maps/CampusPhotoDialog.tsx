import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Camera, Focus, Magnet, Move, Undo2 } from 'lucide-react'
import { DrawnToggle } from '@/components/photo-matching/CompareControls'
import { PairMarks, PointPairsTable } from '@/components/photo-matching/PointPairs'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { InlineAlert } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { ZoomPan } from '@/components/ui/zoom-pan'
import { cameraCase } from '@/lib/photoMatching/matchedCamera'
import type { ControlPair } from '@/lib/photoMatching/controlPose'
import { pairResiduals } from '@/lib/photoMatching/pairResiduals'
import {
  pairsInSolve,
  withoutPair,
  withPair,
  withPairOn,
  withPixel,
  type PointPairs,
} from '@/lib/photoMatching/pointPairs'
import {
  EYE_HEIGHT,
  groundNear,
  matchPhoto,
  metresUnderground,
  MIN_PAIRS,
  frameOver,
  photoCamera,
  type Holds,
  type Picture,
  type Spot,
} from './campusPhoto'
import { campusPicker, type Model, type PickedOn, renderPerspective } from './campusPhotoScene'
import type { GroundHeight } from './campusGround'

type Photo = Picture & { blob: Blob }
type Fit = NonNullable<ReturnType<typeof matchPhoto>>

export default function CampusPhotoDialog({
  name,
  photo,
  model,
  ground,
  initial,
  bearing,
  lens,
  points,
  onChange,
  onApply,
  onClose,
}: {
  name: string
  photo: Photo
  model: Model
  ground?: GroundHeight
  initial?: Spot
  /** The way the camera faces, where it is known: the model opens looking that way. */
  bearing?: number
  /** The camera's lens so far: degrees across, and how far it looks off the middle. */
  lens?: Pick<Fit['pose'], 'hfov' | 'shiftX' | 'shiftY'>
  /** The pairs kept with the photo. */
  points: PointPairs
  /** Keeps the pairs, and the place they start from, as they change. */
  onChange: (points: PointPairs, eye?: Spot) => void
  onApply: (fit: Fit) => void
  onClose: () => void
}) {
  const [eye, setEye] = useState<Spot | undefined>(() => {
    if (initial) return initial
    const gps = photo.exif.position
    if (!gps || !ground) return
    const h = ground([gps.lng, gps.lat])
    if (h == null) return
    const spot = { ...gps, elevation: h + EYE_HEIGHT }
    const [x, , z] = model.point(spot)
    return Math.hypot(x, z) < 260 ? spot : undefined
  })
  // The points before each change here, for *Undo*.
  const [before, setBefore] = useState<PointPairs[]>([])
  const [pending, setPending] = useState<ControlPair['pixel']>()
  const [moving, setMoving] = useState(false)
  const [snap, setSnap] = useState(true)
  const [holds, setHolds] = useState<Holds>({ height: false, place: false, lens: !!photo.exif.fov, middle: true })
  const [problem, setProblem] = useState('')
  const [match, setMatch] = useState<Fit>()
  const { pairs } = points
  const solving = pairsInSolve(points)
  function edit(next: PointPairs) {
    setBefore([...before, points])
    setProblem('')
    setMatch(undefined)
    setEngine('')
    onChange(next, eye)
  }
  const [mix, setMix] = useState(55)
  const [engine, setEngine] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const picker = useRef<ReturnType<typeof campusPicker> | undefined>(undefined)
  const preview = useRef<HTMLDivElement>(null)
  const { width, height, blob } = photo
  const show = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return
      const url = URL.createObjectURL(blob)
      img.src = url
      return () => URL.revokeObjectURL(url)
    },
    [blob],
  )
  const pick = useEffectEvent((spot: Spot, on: PickedOn) => {
    if (match) return
    setProblem('')
    if (!eye) {
      const h = on === 'building' ? spot.elevation : (ground?.([spot.lng, spot.lat]) ?? spot.elevation)
      const from = { ...spot, elevation: h + EYE_HEIGHT }
      setEye(from)
      onChange(points, from)
    } else if (!pending) setProblem('Choose the point in the photo first.')
    else if (on === 'ground') setProblem('Pick a visible surface on a building, stairs, a railing or a lamp.')
    else {
      edit(withPair(points, { ...spot, pixel: pending }))
      setPending(undefined)
    }
  })
  const lookAround = useEffectEvent((map: ReturnType<typeof campusPicker>) => {
    if (eye) map.lookFrom(eye, bearing ?? photo.exif.heading?.degrees)
  })
  useEffect(() => {
    if (!host.current) return
    const map = campusPicker(host.current, model, (spot, on) => pick(spot, on), { landmarks: true })
    picker.current = map
    lookAround(map)
    return () => {
      map.dispose()
      picker.current = undefined
    }
  }, [model])
  // The camera's own place is a spot on the ground or a deck, never a corner.
  const cornered = snap && !!eye
  useEffect(() => picker.current?.snap(cornered), [cornered, model])
  const pose = match?.pose
  const view = useMemo(() => pose && photoCamera(model, pose), [model, pose])
  useEffect(() => {
    const location = pose ? { ...pose, elevation: pose.altitudeMeters } : eye
    picker.current?.mark(location ? [location, ...pairs] : [], pose?.bearing)
  }, [eye, pairs, pose])
  useEffect(() => {
    if (preview.current && view) return renderPerspective(preview.current, model, view.camera, setEngine).dispose
  }, [model, view])
  function solve(held = holds) {
    if (!eye) return
    // A start under the ground is an earlier estimate's mistake: stand it up before holding its height.
    const buried = metresUnderground({ ...eye, altitudeMeters: eye.elevation }, ground)
    const from = buried && ground ? { ...eye, elevation: groundNear(ground, [eye.lng, eye.lat])! + EYE_HEIGHT } : eye
    const result = matchPhoto(photo, from, solving, held, lens)
    if (!result) {
      setMatch(undefined)
      return setProblem(
        held.height || held.place
          ? 'No camera fits with that held. Let go of the height or place, or check the points.'
          : 'The camera could not be located. Spread points across the picture at different heights and distances.',
      )
    }
    setProblem('')
    setMatch(result)
  }
  const hold = (change: Partial<Holds>) => {
    const next = { ...holds, ...change }
    setHolds(next)
    if (match) solve(next)
  }
  const buried = pose && metresUnderground(pose, ground)
  const rows = pairResiduals(pairs, points.off, match ?? null)
  const worst = match && rows.find((row) => row.id === match.worstId)?.n
  const tip = !eye
    ? 'Click the approximate camera location on the model. The starting eye is 1.6 m above that surface.'
    : pending
      ? 'Now pick the same corner on the model.'
      : 'Pick a corner in the photo, then on the model. Use at least six points at different heights and distances.'
  return (
    <DialogShell
      title="Match landmarks"
      subtitle="Check the camera with points you recognize in the photo and the model."
      expandable
      size="xl"
      onClose={onClose}
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {!match ? (
            <>
              <span className="mr-auto text-sm font-medium tabular-nums">
                {solving.length < MIN_PAIRS
                  ? solving.length + ' of ' + MIN_PAIRS + ' pairs needed'
                  : solving.length + ' pairs'}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={!eye}
                onClick={() => {
                  setEye(undefined)
                  setPending(undefined)
                  setProblem('')
                }}
              >
                <Camera /> Move camera
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!pending && !before.length && !pairs.length}
                onClick={() => {
                  setProblem('')
                  if (pending) setPending(undefined)
                  else if (before.length) {
                    onChange(before[before.length - 1], eye)
                    setBefore(before.slice(0, -1))
                  } else onChange(withoutPair(points, pairs[pairs.length - 1].id), eye)
                }}
              >
                <Undo2 /> Undo
              </Button>
              <Button size="sm" variant="outline" onClick={() => picker.current?.reset()}>
                <Focus /> Fit model
              </Button>
              <Button size="sm" disabled={!eye || !!pending || solving.length < MIN_PAIRS} onClick={() => solve()}>
                Compare view
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setMatch(undefined)
                  setEngine('')
                }}
              >
                Edit points
              </Button>
              <Button size="sm" variant="outline" onClick={() => edit(withoutPair(points, match.worstId))}>
                Remove point {worst}
              </Button>
              <span className="text-xs">Photo</span>
              <Slider
                aria-label="Model opacity"
                className="min-w-24 flex-1"
                value={[mix]}
                onValueChange={(v) => setMix(v[0])}
              />
              <span className="text-xs">Model</span>
              <Button
                size="sm"
                variant={buried ? 'outline' : 'default'}
                disabled={match.heldOutMetresMax === null}
                onClick={() => onApply(match)}
              >
                {buried ? 'Use it anyway' : 'Use camera'}
              </Button>
              {match.heldOutMetresMax !== null && (
                <CopyButton
                  className={buttonVariants({ size: 'sm', variant: 'outline' })}
                  text={() =>
                    JSON.stringify(
                      {
                        ...cameraCase({ name, pose: match.pose }),
                        heldOutMetresMax: match.heldOutMetresMax,
                        rmsPx: match.rmsPx,
                      },
                      null,
                      2,
                    )
                  }
                >
                  Copy estimate
                </CopyButton>
              )}
            </>
          )}
        </div>
        <p className="min-h-5 text-sm" role="status">
          {match ? engine : tip}
        </p>
        {problem && (
          <InlineAlert title="Check the landmark" tone="warning">
            {problem}
          </InlineAlert>
        )}
        {buried && (
          <InlineAlert title={'This camera is ' + buried.toFixed(1) + ' m under the ground'} tone="warning">
            <div className="flex flex-wrap items-center gap-2">
              <span>The points can fit from there, but nobody stood there.</span>
              {!holds.height && (
                <Button size="sm" variant="outline" onClick={() => hold({ height: true })}>
                  Hold eye height
                </Button>
              )}
            </div>
          </InlineAlert>
        )}
        <div className={match ? 'flex flex-wrap gap-2' : 'grid gap-2 workspace-sm:grid-cols-2'}>
          <ZoomPan
            label="campus photo"
            resetKey={match ? 'compare' : 'edit'}
            doubleClick={false}
            className={
              match
                ? 'h-[min(48dvh,35rem)] min-w-0 flex-[3_1_26rem] rounded-lg bg-muted'
                : 'h-[min(41dvh,27rem)] rounded-lg bg-muted'
            }
          >
            <div className="flex size-full items-center justify-center [container-type:size]">
              <div
                className="relative max-h-full max-w-full overflow-hidden"
                style={{
                  aspectRatio: width + '/' + height,
                  width: '100%',
                  maxWidth: 'min(100%, ' + (width / height) * 100 + 'cqh)',
                }}
              >
                <img
                  ref={show}
                  alt="Campus reference"
                  draggable={false}
                  className="block size-full"
                  onClick={(e) => {
                    if (match || !eye || moving) return
                    const r = e.currentTarget.getBoundingClientRect()
                    setProblem('')
                    setPending([((e.clientX - r.left) * width) / r.width, ((e.clientY - r.top) * height) / r.height])
                  }}
                />
                {view && pose && (
                  <div
                    className="pointer-events-none absolute"
                    ref={preview}
                    style={{ ...frameOver(view, pose.roll), opacity: mix / 100 }}
                  />
                )}
                <PairMarks
                  size={photo}
                  marks={rows}
                  pending={match ? null : pending}
                  pendingLabel={String(pairs.length + 1)}
                  onMove={moving && !match ? (id, pixel) => edit(withPixel(points, id, pixel)) : undefined}
                />
              </div>
            </div>
          </ZoomPan>
          <div
            ref={host}
            className={
              match
                ? 'relative h-[min(48dvh,35rem)] min-w-0 flex-[1_1_12rem] overflow-hidden rounded-lg bg-muted'
                : 'relative h-[min(41dvh,27rem)] overflow-hidden rounded-lg bg-muted'
            }
          />
        </div>
        {eye && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            Hold
            <DrawnToggle on={holds.height} onChange={(height) => hold({ height })}>
              Eye height
            </DrawnToggle>
            <DrawnToggle on={holds.place} onChange={(place) => hold({ place })}>
              Place
            </DrawnToggle>
            <DrawnToggle on={holds.lens} onChange={(lens) => hold({ lens })}>
              Lens
            </DrawnToggle>
            <DrawnToggle on={holds.middle} onChange={(middle) => hold({ middle })}>
              Lens in the middle
            </DrawnToggle>
            {!holds.middle && 'For a photo that was cropped or straightened. Spread the points to its edges.'}
            {!match && (
              <DrawnToggle on={snap} onChange={setSnap}>
                <Magnet className="size-3.5" />
                Snap to corners
              </DrawnToggle>
            )}
          </div>
        )}
        {pairs.length > 0 && (
          <>
            {!match && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <DrawnToggle on={moving} onChange={setMoving}>
                  <Move className="size-3.5" />
                  Move marks
                </DrawnToggle>
                {moving
                  ? 'Drag a mark on the photo, or use the arrow keys.'
                  : 'Leave a point out of the solve to use it as a check.'}
              </div>
            )}
            <PointPairsTable
              rows={rows}
              worst={match?.worstId ?? null}
              onSwitch={(id, on) => edit(withPairOn(points, id, on))}
              onRemove={(id) => edit(withoutPair(points, id))}
            />
          </>
        )}
        {match && pose ? (
          <div className="space-y-1 text-xs tabular-nums">
            <p className="text-sm font-medium">
              Estimated camera (C) · {pose.lat.toFixed(6)}, {pose.lng.toFixed(6)} · {pose.altitudeMeters.toFixed(1)} m
              elevation
            </p>
            <p>
              Heading {((Math.round(pose.bearing * 10) / 10) % 360).toFixed(1)}° · Pitch {pose.pitch.toFixed(1)}° · Roll{' '}
              {pose.roll.toFixed(1)}° · Horizontal view {pose.hfov.toFixed(1)}°
            </p>
            <p>
              RMS error {match.rmsPx.toFixed(1)} px ·{' '}
              {match.heldOutMetresMax === null
                ? 'Unstable fit when point ' + worst + ' was left out. Check this point or add more landmarks.'
                : 'Largest miss was ' + match.heldOutMetresMax.toFixed(2) + ' m when point ' + worst + ' was left out.'}
            </p>
            <p className="text-muted-foreground">
              Check the outlines against the photo. Landmark errors measure how well the view aligns. Camera position
              can be less accurate.
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Drag to pan, right-drag to rotate and scroll to zoom. C marks the starting camera.{' '}
            {!holds.lens
              ? 'The lens will be estimated.'
              : photo.exif.fov && (!lens || Math.abs(lens.hfov - photo.exif.fov.horizontal) < 0.05)
                ? 'Using the recorded lens.'
                : 'Keeping the lens.'}
          </p>
        )}
      </div>
    </DialogShell>
  )
}
