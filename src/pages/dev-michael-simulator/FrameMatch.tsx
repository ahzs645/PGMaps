/**
 * Compare a moment with the same terrain used by the route. Camera estimates
 * live with this tab. The linked player, game and route anchors stay untouched.
 */
import { useEffect, useMemo, useState } from 'react'
import { useAtom, useAtomValue } from '@effect/atom-react'
import { AsyncResult, Atom } from 'effect/reactivity'
import { Camera, ChevronLeft, ChevronRight, ScanLine, SkipBack, SkipForward, Clapperboard, MapPin } from 'lucide-react'
import { AcceptedCamera } from '@/components/photo-matching/AcceptedCamera'
import { PointPairsTable } from '@/components/photo-matching/PointPairs'
import { PHOTO_WINDOW_CLASS } from '@/components/photo-matching/PhotoLayers'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DialogShell } from '@/components/ui/dialog-shell'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { CheckboxField } from '@/components/ui/form-field'
import { failureText, lastRead, settledSuccess } from '@/lib/state/results'
import { useOwnedRun } from '@/lib/state/web/hooks'
import type { DrylandBank } from '@/lib/trees/dryland'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { pairsInSolve, NO_PAIRS, withPairOn, withPixel, type PointPairs } from '@/lib/photoMatching/pointPairs'
import { resizedCamera } from '@/lib/photoMatching/surfaceProjection'
import { haversineKm } from '@/lib/geo'
import { cn } from '@/lib/utils'
import { clockText, replayAt } from './core/route'
import { references } from './core/observations'
import { FILM_DURATION } from './core/trip'
import type { Elevations } from './state/trip'
import { comparisonRuns, keptCamerasAtom, videoFrameAtom } from './state/frames'
import { personalAtom } from './state/atlas'
import { linksAt } from './matching/links'
import { FrameView } from './matching/FrameView'
import { SimulatorView } from './matching/SimulatorView'
import { AdjustCamera } from './matching/AdjustCamera'
import { resolutionAt } from './matching/terrainElevation'
import { CameraLibrary } from './matching/CameraLibrary'
import { FrameClock } from './matching/FrameClock'
import { Estimate } from './matching/Estimate'
import { ComparisonSheet } from './matching/ComparisonSheet'
import { landmarkMarks } from './matching/landmarks'
import {
  SAMPLE_SECONDS,
  exactTime,
  eyeHeight,
  frameTime,
  matchedTimes,
  sameCamera,
  stopTimes,
  actualHFov,
  trailCamera,
  type FrameCamera,
} from './matching/camera'
import './matching/frames.css'

type Props = {
  video: Pick<HTMLVideoElement, 'src' | 'videoWidth' | 'videoHeight'>
  grid: Elevations
  plants: DrylandBank | null
  time: number
  feature?: string
  mediaScale?: number
  isSampled?: boolean
  sampleTimes?: readonly number[]
  estimates?: readonly FrameCamera[]
  pairs?: (time: number) => PointPairs
  onPairs?: (time: number, points: PointPairs) => void
  onFrames?: (time: number) => void
  onClose: () => void
  onSeek: (time: number) => void
}

export default function FrameMatch({
  video,
  grid,
  plants,
  time: opening,
  feature,
  mediaScale = 1,
  isSampled = false,
  sampleTimes,
  estimates,
  pairs,
  onPairs,
  onFrames,
  onClose,
  onSeek,
}: Props) {
  const src = video.src
  const size = { width: video.videoWidth || 1280, height: video.videoHeight || 720 }
  const [all, keep] = useAtom(keptCamerasAtom)
  const kept = all.filter((item) => item.src === src).sort((a, b) => a.time - b.time)
  const available = useMemo(() => (isSampled ? matchedTimes(sampleTimes) : undefined), [isSampled, sampleTimes])
  const start = (t: number, imported?: FrameCamera) => {
    const time = frameTime(t, isSampled, available)
    const saved = imported?.time === time ? imported : kept.find((item) => item.time === time)
    return {
      time,
      pose: saved ? resizedCamera(saved.pose, size) : trailCamera(time, grid, size),
      leg: replayAt(time).index,
    }
  }
  const [active, show] = useState(() => start(opening))
  const { time, pose, leg } = active
  const loc = replayAt(time)
  const shots = references.filter((ref) => ref.time === time)
  const links = useAtomValue(personalAtom)
  const own = linksAt(links, time)
  const shot =
    own.find((mark) => mark.id === feature) ?? shots.find((mark) => mark.key === feature) ?? shots[0] ?? own[0]
  // Mirror the Frame map's numbering, including its built-in and area pins.
  // Keep those pins out of the point pairs that can affect a camera fit.
  const points = {
    ...(pairs?.(time) ?? NO_PAIRS),
    mapNumbers: new Map(own.map((link, i) => [link.id, shots.length + i + 1])),
  }
  const enabled = pairsInSolve(points).length
  const [refine, setRefine] = useState(false)
  const [matching, setMatching] = useState<'skyline' | 'points'>('skyline')
  const needsSecond = enabled === 1 && !!(pose.k1 || pose.k2)
  const estimate = estimates?.find((item) => item.time === time)
  const trial = estimate && resizedCamera(estimate.pose, size)
  const current = kept.find((item) => item.time === time)
  const identical = current && sameCamera(current.pose, pose)
  const { before, after } = stopTimes(time, isSampled, available)
  const first = frameTime(0, isSampled, available)
  const last = frameTime(FILM_DURATION, isSampled, available)
  const i = available?.indexOf(time) ?? 0
  const shownTime = isSampled && Number.isInteger(time) ? clockText(time) : exactTime(time)
  const deltaKm = haversineKm(pose.lat, pose.lng, loc.lat, loc.lng)
  const aboveGround = eyeHeight(pose, grid) > 0
  const step = isSampled ? SAMPLE_SECONDS : 1
  const unit = step === 1 ? 'second' : 'seconds'
  const { viewAtom, searchAtom, channelAtom } = useMemo(() => comparisonRuns(grid), [grid])
  // Reading the connection here keeps it alive through long searches.
  const channel = useAtomValue(channelAtom)
  const [frame, read] = useOwnedRun(videoFrameAtom)
  const [view, draw] = useOwnedRun(viewAtom)
  const [search, find] = useOwnedRun(searchAtom)
  const request = useMemo(
    () => ({ src, time: available ? time : isSampled ? time + 0.1 : time * mediaScale, width: 1280 }),
    [src, available, isSampled, time, mediaScale],
  )
  useEffect(() => read(request), [read, request])
  useEffect(() => draw({ kind: 'view', pose }), [draw, pose])
  const captured = settledSuccess(frame)
  const pixels = captured?.request === request ? captured.pixels : null
  const readError = failureText(frame, 'Could not open this frame.')
  const model = lastRead(view)
  const result = settledSuccess(search)
  const applied = result?.kind === 'landmarks' && result.fit.ok && sameCamera(result.fit.pose, pose) ? result.fit : null
  const marks = landmarkMarks(pose, points, applied?.solve)
  const searching = AsyncResult.isWaiting(search)
  const searchError = failureText(search, 'Could not match this frame.')
  const ready = pixels && model.data && sameCamera(model.data.pose, pose) && !model.loading && !model.error
  const cancel = () => {
    find(Atom.Reset)
    if (searching) channel.connection.stop()
  }
  const update = (next: PhotoPose, index = leg) => {
    const tryingFit = result?.kind === 'landmarks' && result.fit.ok && sameCamera(next, result.fit.pose)
    if (
      !tryingFit &&
      (searching ||
        next.lng !== pose.lng ||
        next.lat !== pose.lat ||
        next.altitudeMeters !== pose.altitudeMeters ||
        next.focalPx !== pose.focalPx ||
        next.k1 !== pose.k1 ||
        next.k2 !== pose.k2 ||
        next.shiftX !== pose.shiftX ||
        next.shiftY !== pose.shiftY ||
        (result?.kind === 'landmarks' && result.fit.ok && result.fit.mode === 'point' && next.roll !== pose.roll))
    )
      cancel()
    show({ time, pose: next, leg: index })
  }
  const go = (t: number, imported?: FrameCamera) => {
    cancel()
    setRefine(false)
    show(start(t, imported))
  }
  const save = () =>
    keep((items) => [...items.filter((item) => item.src !== src || item.time !== time), { src, time, pose }])
  const changePairs = (next: PointPairs) => {
    if (matching === 'points') cancel()
    onPairs?.(time, next)
  }

  return (
    <DialogShell
      title="Match a frame"
      className={cn(PHOTO_WINDOW_CLASS, 'ms-frames ms-menu')}
      onClose={onClose}
      expandable
      theme="dark"
      bodyClassName="ms-frames-body"
    >
      <div className="ms-match">
        <section className="ms-picture" aria-label="Compare the film to terrain">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <strong className="text-sm">{shot?.title ?? (loc.moving ? 'Next stop · ' : '') + loc.stop.name}</strong>
            <span className="text-muted-foreground">
              {available
                ? 'Matched stills · ' + (i + 1) + ' of ' + available.length
                : isSampled
                  ? 'Sampled frames · every 6s'
                  : 'Linked video'}
            </span>
          </div>
          <div className="ms-frame-time">
            <Button
              variant="outline"
              size="icon-sm"
              disabled={time <= first}
              aria-label="Previous stop"
              title="Previous stop"
              onClick={() => go(before)}
            >
              <SkipBack />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={time <= first}
              aria-label={available ? 'Previous still' : 'Back ' + step + ' ' + unit}
              title={available ? 'Previous still' : 'Back ' + step + ' s'}
              onClick={() => go(available?.[i - 1] ?? time - step)}
            >
              <ChevronLeft />
            </Button>
            <NumericRangeField
              label="Film time"
              className="min-w-0 flex-1"
              value={available ? i : time}
              min={0}
              max={available ? available.length - 1 : last}
              display={
                <FrameClock
                  key={time}
                  shown={shownTime}
                  go={(t) => {
                    if (frameTime(t, isSampled, available) !== time) go(t)
                  }}
                />
              }
              aria-valuetext={shownTime}
              disabled={first === last}
              step={available ? 1 : isSampled ? SAMPLE_SECONDS : 0.05}
              onChange={(t) => go(available?.[t] ?? t)}
            />
            <Button
              variant="outline"
              size="icon-sm"
              disabled={time >= last}
              aria-label={available ? 'Next still' : 'Forward ' + step + ' ' + unit}
              title={available ? 'Next still' : 'Forward ' + step + ' s'}
              onClick={() => go(available?.[i + 1] ?? time + step)}
            >
              <ChevronRight />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              disabled={time >= last}
              aria-label="Next stop"
              title="Next stop"
              onClick={() => go(after)}
            >
              <SkipForward />
            </Button>
          </div>
          <FrameView
            pixels={pixels}
            pose={pose}
            turn={(angles) => update({ ...pose, ...angles })}
            view={model.data}
            marks={marks}
            line={result?.kind === 'search' && result.line.length ? result.line : undefined}
            movePoint={onPairs ? (id, pixel) => changePairs(withPixel(points, id, pixel)) : undefined}
            updating={model.loading}
            simulator={aboveGround && <SimulatorView {...{ time, pose, grid, plants }} />}
            error={readError || model.error}
          />
          {readError && (
            <Button variant="outline" size="sm" onClick={() => read(request)}>
              Retry frame
            </Button>
          )}
        </section>
        <section className="ms-adjust space-y-3 text-xs" aria-label="Match the camera">
          <p className="text-muted-foreground">
            {shot && <strong>Route estimate · {loc.stop.name}. </strong>}
            {deltaKm > 0.001
              ? 'Camera moved ' +
                (deltaKm < 1 ? Math.round(deltaKm * 1000) + ' m' : deltaKm.toFixed(1) + ' km') +
                ' from the route estimate.'
              : loc.moving
                ? 'This position is interpolated along the route.'
                : loc.stop.evidence === 'Place'
                  ? 'The stop is mapped. The filming position is an estimate.'
                  : loc.stop.evidence === 'Area'
                    ? 'Only the general area is known.'
                    : 'The stop is inferred from the trip.'}{' '}
            USGS terrain close to the camera uses {resolutionAt(pose.lng, pose.lat, grid.fine)} cells. Distant ranges
            may be coarser.
          </p>
          {trial && (
            <div className="space-y-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={sameCamera(trial, pose)}
                onClick={() => update(trial, loc.index)}
              >
                <Camera />
                {sameCamera(trial, pose) ? 'Trying estimated camera' : 'Try estimated camera'}
              </Button>
              <p className="text-muted-foreground">
                From the stills file · {Math.round(trial.bearing)}° heading · {Math.round(actualHFov(trial))}° across.
                Compare the ridge before keeping this estimate. The film has no camera coordinates.
              </p>
            </div>
          )}
          {!!(pose.k1 || pose.k2) && (
            <p>
              Wide-angle lens correction active · {actualHFov(pose).toFixed(1)}° across. The lens slider shows the
              nominal angle.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={(!ready || !aboveGround) && !searching}
              onClick={() => {
                if (searching) cancel()
                else if (pixels) {
                  setMatching('skyline')
                  find({ kind: 'search', pose, pixels })
                }
              }}
            >
              <ScanLine />
              {searching ? 'Cancel search' : 'Search all headings'}
            </Button>
            <Button size="sm" disabled={!ready || !!identical || !aboveGround} onClick={save}>
              <Camera />
              {current ? 'Update camera' : 'Keep camera'}
            </Button>
          </div>
          {(onFrames || points.pairs.length > 0) && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {onFrames && (
                  <Button size="sm" variant="outline" onClick={() => onFrames(time)}>
                    <MapPin />
                    {points.pairs.length ? 'Edit pairs' : 'Pair on map'}
                  </Button>
                )}
                {enabled > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={searching || !ready || !aboveGround || needsSecond}
                    onClick={() => {
                      setMatching('points')
                      find({ kind: 'landmarks', pose, points, refine })
                    }}
                  >
                    Fit {enabled} {enabled === 1 ? 'point' : 'points'}
                  </Button>
                )}
              </div>
              {enabled >= 3 && (
                <CheckboxField
                  label="Refine camera position"
                  checked={refine}
                  description="Allow small horizontal shifts around this spot. Height and lens stay fixed."
                  onCheckedChange={(v) => {
                    setRefine(v)
                    if (matching === 'points') cancel()
                  }}
                />
              )}
              {!!points.pairs.length && (
                <p className="text-muted-foreground">
                  Numbers mark your picks. Lines lead to where this camera puts the map pins.
                  {enabled === 0
                    ? ' All pairs are check points.'
                    : needsSecond
                      ? ' Add another independent point for a wide-angle lens, or reset to the route camera.'
                      : enabled === 1
                        ? ' One point holds roll and lens fixed.'
                        : ''}
                </p>
              )}
              {!!marks.length && onPairs && (
                <>
                  <PointPairsTable rows={marks} onSwitch={(id, on) => changePairs(withPairOn(points, id, on))} />
                  <p className="text-muted-foreground">
                    Drag a number or use its arrow keys. Untick a point to reserve it for checking. Errors follow the
                    current camera.
                  </p>
                </>
              )}
            </div>
          )}
          {searching && (
            <p role="status">
              {matching === 'points' ? 'Checking landmark pairs…' : 'Comparing the skyline in every direction…'}
            </p>
          )}
          {searchError && (
            <p role="alert" className="text-danger">
              {searchError}
            </p>
          )}
          {result && <Estimate result={result} pose={pose} edit={update} />}
          {current && (
            <AcceptedCamera
              state={identical ? 'accepted' : 'lapsed'}
              title={identical ? 'Camera estimate kept in this tab' : 'Camera changed since it was kept'}
              onRestore={() => go(time)}
            >
              <ConfirmRemoveButton
                label="Remove camera"
                question="Remove the estimate for this frame?"
                onConfirm={() => keep((items) => items.filter((item) => item !== current))}
              >
                Remove estimate
              </ConfirmRemoveButton>
            </AcceptedCamera>
          )}
          {!aboveGround && (
            <p role="alert" className="text-warning">
              Raise the eye above ground under Move camera.
            </p>
          )}
          <AdjustCamera
            {...{ pose, leg, grid }}
            edit={update}
            reset={() => update(trailCamera(time, grid, size), loc.index)}
          />
          {ready && model.data && (
            <ComparisonSheet
              active={active}
              resolution={resolutionAt(pose.lng, pose.lat, grid.fine)}
              points={points}
              rows={marks}
              result={result}
              pixels={pixels}
              model={model.data.model}
            />
          )}
          <CameraLibrary kept={kept} current={active} go={go} sampled={isSampled} available={available} />
        </section>
      </div>
      <div className="ms-frame-exit">
        <span className="text-xs text-muted-foreground">Camera edits leave the route and saved trip unchanged.</span>
        <Button size="sm" variant="outline" onClick={() => onSeek(time)}>
          <Clapperboard />
          Show in replay
        </Button>
      </div>
    </DialogShell>
  )
}
