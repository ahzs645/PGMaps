import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Camera, Focus, Undo2 } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { InlineAlert } from '@/components/ui/map-panels'
import { Slider } from '@/components/ui/slider'
import { ZoomPan } from '@/components/ui/zoom-pan'
import { cameraCase } from '@/lib/photoMatching/matchedCamera'
import type { ControlPair } from '@/lib/photoMatching/controlPose'
import { matchPhoto, MIN_PAIRS, photoCamera, type Picture, type Spot } from './campusPhoto'
import { campusPicker, type Model, renderPerspective } from './campusPhotoScene'
import type { GroundHeight } from './campusGround'

type Photo = Picture & { blob: Blob }
type Pair = ControlPair
type Fit = NonNullable<ReturnType<typeof matchPhoto>>

export default function CampusPhotoDialog({
  name,
  photo,
  model,
  ground,
  initial,
  onApply,
  onClose,
}: {
  name: string
  photo: Photo
  model: Model
  ground?: GroundHeight
  initial?: Spot
  onApply: (fit: Fit) => void
  onClose: () => void
}) {
  const [eye, setEye] = useState<Spot | undefined>(() => {
    if (initial) return initial
    const gps = photo.exif.position
    if (!gps || !ground) return
    const h = ground([gps.lng, gps.lat])
    if (h == null) return
    const spot = { ...gps, elevation: h + 1.6 }
    const [x, , z] = model.point(spot)
    return Math.hypot(x, z) < 260 ? spot : undefined
  })
  const [pairs, setPairs] = useState<Pair[]>([])
  const [pending, setPending] = useState<Pair['pixel']>()
  const [problem, setProblem] = useState('')
  const [match, setMatch] = useState<Fit>()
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
  const pick = useEffectEvent((spot: Spot, onBuilding: boolean) => {
    if (match) return
    setProblem('')
    if (!eye) {
      const h = onBuilding ? spot.elevation : (ground?.([spot.lng, spot.lat]) ?? spot.elevation)
      setEye({ ...spot, elevation: h + 1.6 })
    } else if (!pending) setProblem('Choose the point in the photo first.')
    else if (!onBuilding) setProblem('Pick a visible surface on the building, stairs or railing.')
    else {
      setPairs([...pairs, { ...spot, id: String(pairs.length + 1), pixel: pending }])
      setPending(undefined)
    }
  })
  useEffect(() => {
    if (!host.current) return
    const map = campusPicker(host.current, model, (spot, hit) => pick(spot, hit))
    picker.current = map
    return () => {
      map.dispose()
      picker.current = undefined
    }
  }, [model])
  const pose = match?.pose
  const view = useMemo(() => pose && photoCamera(model, pose), [model, pose])
  useEffect(() => {
    const location = pose ? { ...pose, elevation: pose.altitudeMeters } : eye
    picker.current?.mark(location ? [location, ...pairs] : [], pose?.bearing)
  }, [eye, pairs, pose])
  useEffect(() => {
    if (preview.current && view) return renderPerspective(preview.current, model, view.camera, setEngine).dispose
  }, [model, view])
  function solve() {
    if (!eye) return
    const result = matchPhoto(photo, eye, pairs)
    if (!result)
      return setProblem(
        'The camera could not be located. Spread points across the picture at different heights and distances.',
      )
    setProblem('')
    setMatch(result)
  }
  const markers = pending ? [...pairs.map((p) => p.pixel), pending] : pairs.map((p) => p.pixel)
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
                {pairs.length < MIN_PAIRS
                  ? pairs.length + ' of ' + MIN_PAIRS + ' pairs needed'
                  : pairs.length + ' pairs'}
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
                disabled={!pending && !pairs.length}
                onClick={() => {
                  setProblem('')
                  if (pending) setPending(undefined)
                  else setPairs(pairs.slice(0, -1))
                }}
              >
                <Undo2 /> Undo
              </Button>
              <Button size="sm" variant="outline" onClick={() => picker.current?.reset()}>
                <Focus /> Fit model
              </Button>
              <Button size="sm" disabled={!eye || !!pending || pairs.length < MIN_PAIRS} onClick={solve}>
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
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setPairs(pairs.filter((p) => p.id !== match.worstId).map((p, i) => ({ ...p, id: String(i + 1) })))
                  setMatch(undefined)
                  setEngine('')
                }}
              >
                Remove point {match.worstId}
              </Button>
              <span className="text-xs">Photo</span>
              <Slider
                aria-label="Model opacity"
                className="min-w-24 flex-1"
                value={[mix]}
                onValueChange={(v) => setMix(v[0])}
              />
              <span className="text-xs">Model</span>
              <Button size="sm" disabled={match.heldOutMetresMax === null} onClick={() => onApply(match)}>
                Use camera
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
                    if (match || !eye) return
                    const r = e.currentTarget.getBoundingClientRect()
                    setProblem('')
                    setPending([((e.clientX - r.left) * width) / r.width, ((e.clientY - r.top) * height) / r.height])
                  }}
                />
                {!match &&
                  markers.map(([x, y], i) => (
                    <span
                      key={i}
                      className="pointer-events-none absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-background bg-primary text-xs font-semibold text-primary-foreground"
                      style={{
                        left: (100 * x) / width + '%',
                        top: (100 * y) / height + '%',
                        scale: 'calc(1 / var(--zoom-pan-scale, 1))',
                      }}
                    >
                      {i + 1}
                    </span>
                  ))}
                {view && pose && (
                  <div
                    className="pointer-events-none absolute left-1/2 top-1/2"
                    ref={preview}
                    style={{
                      width: view.scale * 100 + '%',
                      height: view.scale * 100 + '%',
                      transform: 'translate(-50%, -50%) rotate(' + pose.roll + 'deg)',
                      opacity: mix / 100,
                    }}
                  />
                )}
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
                ? 'Unstable fit when point ' + match.worstId + ' was left out. Check this point or add more landmarks.'
                : 'Largest miss was ' +
                  match.heldOutMetresMax.toFixed(2) +
                  ' m when point ' +
                  match.worstId +
                  ' was left out.'}
            </p>
            <p className="text-muted-foreground">
              Check the outlines against the photo. Landmark errors measure how well the view aligns. Camera position
              can be less accurate.
            </p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Drag to pan, right-drag to rotate and scroll to zoom. C marks the starting camera.{' '}
            {photo.exif.fov ? 'Using the recorded lens.' : 'The lens will be estimated.'}
          </p>
        )}
      </div>
    </DialogShell>
  )
}
