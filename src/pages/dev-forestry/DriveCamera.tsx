import { useElementSize } from '@/hooks/useElementSize'
import { useSizeFold, type FoldThresholds } from '@/hooks/useSizeFold'
import { StyledSelect } from '@/components/ui/form-field'
import type { MutableRefObject, ReactNode } from 'react'
import type { ElevationSource } from '@/lib/forestry/terrain/terrain'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  PanelBottomClose,
  PanelBottomOpen,
  RotateCcw,
  TriangleAlert,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { useMap } from '@/components/ui/map'
import { MapOverlay } from '@/components/ui/map-panels'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { cn } from '@/lib/utils'
import { DriveController, type DriveMap, type DriveOptions, type DrivePose, type DriveStatus } from './driveController'
import { offsetFrom, verticalFovFromHorizontal } from './exifPose'
import { PreviewFrameBudget } from './previewState'
import {
  DRIVE_SPEEDS_KMH,
  NO_WALK,
  WALK_SPEEDS,
  roadPath,
  roadPlacement,
  walkStep,
  type DriveLookAt,
  type DriveStation,
  type FixedLook,
  type WalkOffset,
} from './driveMath'
export type { DriveLookAt, DriveStation } from './driveMath'
type Props = {
  /** Terrain-only route exploration, before a cutblock assessment. */
  preliminary?: boolean
  restoredLook?: { yaw: number; tilt: number }
  onLookChange?: (look: { yaw: number; tilt: number }) => void
  onStatusChange?: (status: DriveStatus) => void
  onSlowFrames?: () => void
  forestReady?: boolean
  routeLengthMeters?: number
  onSeek?: (distance: number) => void
  speedKmh?: number
  onSpeedChange?: (speed: number) => void
  /**
   * The page's own buttons for the second row: the harvest phase, saving a
   * view, demo shortcuts. Everything else about the view lives in the sidebar.
   */
  actions?: ReactNode
  /** One status line under the controls (loading, saved, data issues); nothing when idle. */
  status?: ReactNode
  /** The roadside demo's cue and shortcuts, kept together with Show controls when collapsed. */
  guidance?: ReactNode
  /** Standing at one spot (a viewpoint's pullout): no playback, scrubber or speed, only looking and walking. */
  spot?: boolean
  elevation: ElevationSource | null
  active: boolean
  playing: boolean
  stations: DriveStation[]
  roadCoordinates?: Array<[number, number]>
  seekMeters: number
  seekVersion: number
  speedMetersPerSecond: number
  eyeHeightMeters: number
  /** A stood-at viewpoint's surveyed eye elevation; see `DriveOptions.surveyedEye`. */
  surveyedEye?: import('./types').SurveyedEye | null
  lookAt: DriveLookAt | null
  spotBearing: number
  onPosition: (position: DrivePose) => void
  /**
   * Written every frame with where the camera stands, exactly (`onPosition` reports a few times a second and the
   * page rounds what it keeps). The drawn stand reads it for its viewing gap (`ForestOverlay`'s `liveEye`).
   */
  liveEye?: MutableRefObject<{ lng: number; lat: number } | null>
  onReachEnd?: () => void
  onPause?: () => void
  onExit?: () => void
  /** Starts playback from the map, where the sidebar's own control is behind the phone sheet. */
  onPlay?: () => void
  /** Hold the view on a field photo's bearing, pitch and roll; see `DriveOptions.fixedLook`. */
  fixedLook?: FixedLook | null
  /** Match a photo's lens while comparing against it; MapLibre's own default otherwise. */
  verticalFovDegrees?: number | null
  /**
   * A lens's horizontal field (View options → *Lens*, or a planned view being captured), held across the canvas's
   * width: the vertical field follows the canvas's shape. `verticalFovDegrees` wins while both are given.
   */
  horizontalFovDegrees?: number | null
  /**
   * Stand the eye here while paused, off the road if need be: where the
   * reviewer's own field photo was taken. It holds the walker there, so walking
   * and Reset do not move it; playback ignores it, as it does a walk.
   */
  standAt?: { lng: number; lat: number } | null
}
/**
 * Below 640 px of map width the controls open folded to the player row, as on a phone; they unfold
 * from 656 px, so a pane dragged across the line does not flicker between the two.
 */
const NARROW_VIEW: FoldThresholds = { foldBelow: 640, unfoldFrom: 656 }
/** Look-around owns pointer gestures only while driving; the ordinary map is fully restored on exit. */
/** How long the camera's frame loop keeps running after its last change, ms, before it sleeps. */
const DRIVE_AWAKE_MS = 1000
/**
 * The bar's bottom edge: as `MapOverlay`'s own clearing (the phone's sheet and safe area, a timeline), and above the
 * taller of the map's two bottom corners, so it never lies over the attribution or a corner control.
 */
const BAR_BOTTOM =
  'bottom-[calc(var(--map-mobile-sheet-visible-height,0px)_+_var(--map-safe-bottom-offset,0px)_+_var(--map-timeline-height,0px)_+_max(0.75rem,var(--map-bottom-left-controls-height,0px)_+_0.375rem,var(--map-bottom-right-controls-height,0px)_+_0.375rem))] workspace-desktop:bottom-[calc(var(--map-timeline-height,0px)_+_max(0.75rem,var(--map-bottom-left-controls-height,0px)_+_0.375rem,var(--map-bottom-right-controls-height,0px)_+_0.375rem))]'

export function DriveCamera(props: Props) {
  const { map, isLoaded } = useMap()
  const controllerRef = useRef<DriveController | null>(null)
  const [status, setStatus] = useState<DriveStatus>('waiting-for-terrain')
  const [view, setView] = useState(() => props.restoredLook ?? { yaw: 0, tilt: 0 })
  // Walking off the road: an offset the render loop moves while keys are held.
  const walkRef = useRef<WalkOffset>(NO_WALK)
  const heldRef = useRef(new Set<string>())
  const [offRoadMeters, setOffRoadMeters] = useState(0)
  const [walkHeld, setWalkHeld] = useState(false)
  const [lookReset, setLookReset] = useState({
    lookAt: props.lookAt,
    seekVersion: props.seekVersion,
    active: props.active,
  })
  if (
    lookReset.lookAt !== props.lookAt ||
    lookReset.seekVersion !== props.seekVersion ||
    lookReset.active !== props.active
  ) {
    setLookReset({ lookAt: props.lookAt, seekVersion: props.seekVersion, active: props.active })
    setView(props.restoredLook ?? { yaw: 0, tilt: 0 })
    setOffRoadMeters(0)
  }
  // A seek, a new block to face or a fresh drive puts the walker back on the road.
  useEffect(() => {
    walkRef.current = NO_WALK
  }, [props.seekVersion, props.lookAt, props.active])
  // Folded to one bar on a phone, where the panel, caption and sheet together
  // otherwise cover most of the road view it is there to show.
  // A road view in a narrow pane beside the plan folds the same way: it is judged by its own map's
  // width, so a pane dragged narrow folds too. Show or Hide options then holds until the view closes.
  // Before the map is measured, a phone starts folded.
  const [phone] = useState(() => typeof window !== 'undefined' && !window.matchMedia('(min-width: 768px)').matches)
  const narrowView = useSizeFold(useElementSize(map?.getContainer()).width, NARROW_VIEW, phone)
  const [optionsChoice, setOptionsChoice] = useState<boolean | null>(null)
  const optionsExpanded = optionsChoice ?? !narrowView
  const [controlsHidden, setControlsHidden] = useState(false)
  const controlsId = useId()
  const moveToggleFocus = useRef(false)
  const controlsToggleRef = useCallback((button: HTMLButtonElement | null) => {
    if (button && moveToggleFocus.current) {
      moveToggleFocus.current = false
      button.focus({ preventScroll: true })
    }
  }, [])
  const toggleControls = () => {
    moveToggleFocus.current = true
    if (!controlsHidden) heldRef.current.clear()
    setControlsHidden(!controlsHidden)
  }
  // The animation frame reads the latest look and props without the effect
  // below being torn down and rebuilt, which would restart playback per render.
  const viewRef = useRef(view)
  const propsRef = useRef(props)
  // Wakes the camera's frame loop, which sleeps while nothing moves (`DRIVE_AWAKE_MS`).
  const wakeRef = useRef<() => void>(() => {})
  useEffect(() => {
    viewRef.current = view
    propsRef.current = props
    wakeRef.current()
  })
  const coordinates = useMemo(
    () => props.roadCoordinates ?? props.stations.map((p): [number, number] => [p.lng, p.lat]),
    [props.roadCoordinates, props.stations],
  )
  const path = useMemo(() => roadPath(coordinates), [coordinates])
  useEffect(() => {
    propsRef.current.onLookChange?.(view)
  }, [view])
  useEffect(() => {
    propsRef.current.onStatusChange?.(status)
  }, [status])
  useEffect(() => {
    controllerRef.current?.seek(propsRef.current.seekMeters)
  }, [props.seekVersion]) // reports do not trigger seeks
  useEffect(() => {
    if (!map || !isLoaded || !props.active || !props.verticalFovDegrees) return
    const previous = map.getVerticalFieldOfView()
    map.setVerticalFieldOfView(props.verticalFovDegrees)
    map.triggerRepaint()
    return () => {
      map.setVerticalFieldOfView(previous)
      map.triggerRepaint()
    }
  }, [map, isLoaded, props.active, props.verticalFovDegrees])
  const lensHfov = props.verticalFovDegrees ? null : (props.horizontalFovDegrees ?? null)
  useEffect(() => {
    if (!map || !isLoaded || !props.active || !lensHfov) return
    const previous = map.getVerticalFieldOfView()
    // The controller places the camera again on the new field (`driveController.ts` keys the pose on it).
    const apply = () => {
      const canvas = map.getCanvas()
      if (!canvas.clientWidth || !canvas.clientHeight) return
      const vertical = verticalFovFromHorizontal(lensHfov, canvas.clientWidth, canvas.clientHeight)
      if (Math.abs(vertical - map.getVerticalFieldOfView()) < 1e-3) return
      map.setVerticalFieldOfView(vertical)
      map.triggerRepaint()
    }
    apply()
    map.on('resize', apply)
    return () => {
      map.off('resize', apply)
      map.setVerticalFieldOfView(previous)
      map.triggerRepaint()
    }
  }, [map, isLoaded, props.active, lensHfov])
  useEffect(() => {
    if (!props.active || !map || !isLoaded || !path.length) return
    const controller = new DriveController(map as unknown as DriveMap, path, props.stations, props.elevation)
    controllerRef.current = controller
    controller.start(propsRef.current.seekMeters)
    let frame = 0,
      disposed = false
    const budget = new PreviewFrameBudget()
    // The road view may be in another window (*Open panel in a separate window or tab*): its frames and whether it is
    // hidden are that window's, never the page's, or a road view in a tab stopped with the page behind it.
    const view = map.getContainer().ownerDocument.defaultView ?? window
    const started = performance.now()
    let previousFrame = 0,
      downgraded = false
    // The loop runs every frame only while something can move the camera: playing, a walk key held, the camera not
    // yet placed (terrain loading), or within `DRIVE_AWAKE_MS` of a change (a look, a prop, a resize, map data). A
    // still road view then asks the page for no frames: it drew about 120 a second while an export waited on it.
    let awakeUntil = performance.now() + DRIVE_AWAKE_MS
    const wake = () => {
      awakeUntil = performance.now() + DRIVE_AWAKE_MS
      if (frame || disposed) return
      // A sleep is not a slow frame, and a walker does not leap the time it slept.
      previousFrame = 0
      frame = view.requestAnimationFrame(render)
    }
    wakeRef.current = wake
    const render = (time: number) => {
      frame = 0
      if (disposed) return
      const current = propsRef.current
      if (
        !downgraded &&
        current.onSlowFrames &&
        current.playing &&
        current.forestReady &&
        !view.document.hidden &&
        time - started > 5000 &&
        previousFrame &&
        budget.push(time - previousFrame)
      ) {
        downgraded = true
        current.onSlowFrames?.()
      }
      // Up to the controller's own stall limit, so a slow frame rate does not slow the walker down.
      const dt = previousFrame ? Math.min(0.5, (time - previousFrame) / 1000) : 0
      previousFrame = time
      const held = heldRef.current
      if (current.playing && (walkRef.current.east || walkRef.current.north)) {
        walkRef.current = NO_WALK
        setOffRoadMeters(0)
      } else if (!current.playing && dt > 0 && held.size) {
        const forward = (held.has('w') ? 1 : 0) - (held.has('s') ? 1 : 0)
        const right = (held.has('d') ? 1 : 0) - (held.has('a') ? 1 : 0)
        const bearing = controller.viewBearing()
        if ((forward || right) && bearing !== null) {
          const speed = (held.has('shift') ? WALK_SPEEDS.fast : WALK_SPEEDS.normal) * dt
          const next = walkStep(walkRef.current, bearing, forward * speed, right * speed)
          if (controller.canStand(next)) {
            walkRef.current = next
            const metres = Math.round(Math.hypot(next.east, next.north))
            setOffRoadMeters((previous) => (previous === metres ? previous : metres))
            setWalkHeld(false)
          } else setWalkHeld(true)
        }
      }
      const standRoad = current.standAt && !current.playing ? roadPlacement(path, current.seekMeters) : null
      const walk = standRoad && current.standAt ? offsetFrom(standRoad, current.standAt) : walkRef.current
      const options: DriveOptions = { ...current, ...viewRef.current, walk, onStatus: setStatus }
      controller.tick(time, options)
      if (current.liveEye) current.liveEye.current = controller.placed
      if (current.playing || held.size > 0 || controller.currentStatus !== 'ready' || time < awakeUntil)
        frame = view.requestAnimationFrame(render)
    }
    const canvas = map.getCanvas()
    const oldTouchAction = canvas.style.touchAction
    canvas.style.touchAction = 'none'
    let dragging: { id: number; x: number; y: number } | null = null
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      dragging = { id: event.pointerId, x: event.clientX, y: event.clientY }
      canvas.setPointerCapture(event.pointerId)
      canvas.focus()
    }
    const move = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== dragging.id) return
      const dx = event.clientX - dragging.x,
        dy = event.clientY - dragging.y
      dragging.x = event.clientX
      dragging.y = event.clientY
      setView((v) => ({ yaw: v.yaw - dx * 0.15, tilt: Math.max(-45, Math.min(20, v.tilt + dy * 0.12)) }))
    }
    const up = (event: PointerEvent) => {
      if (dragging?.id === event.pointerId) {
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
        dragging = null
      }
    }
    const walkKey = (event: KeyboardEvent) => event.key.length === 1 && 'wasd'.includes(event.key.toLowerCase())
    const release = (event: KeyboardEvent) => {
      if (walkKey(event)) heldRef.current.delete(event.key.toLowerCase())
      if (event.key === 'Shift') heldRef.current.delete('shift')
    }
    const clearHeld = () => heldRef.current.clear()
    const key = (event: KeyboardEvent) => {
      wake()
      if (event.key === 'Shift') heldRef.current.add('shift')
      if (walkKey(event)) {
        event.preventDefault()
        if (!propsRef.current.playing) heldRef.current.add(event.key.toLowerCase())
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        propsRef.current.onExit?.()
      } else if (event.key === ' ') {
        event.preventDefault()
        if (propsRef.current.playing) propsRef.current.onPause?.()
        else if (propsRef.current.forestReady) propsRef.current.onPlay?.()
      } else if (event.key.toLowerCase() === 'r') {
        // As the button: off the road, R walks back too.
        walkRef.current = NO_WALK
        setOffRoadMeters(0)
        setWalkHeld(false)
        setView({ yaw: 0, tilt: 0 })
      } else if (event.key.startsWith('Arrow')) {
        event.preventDefault()
        setView((v) => ({
          yaw: v.yaw + (event.key === 'ArrowRight' ? 3 : event.key === 'ArrowLeft' ? -3 : 0),
          tilt: Math.max(
            -45,
            Math.min(20, v.tilt + (event.key === 'ArrowUp' ? 2 : event.key === 'ArrowDown' ? -2 : 0)),
          ),
        }))
      }
    }
    const hidden = () => {
      if (view.document.hidden) propsRef.current.onPause?.()
    }
    map.on('data', wake)
    map.on('resize', wake)
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerup', up)
    canvas.addEventListener('pointercancel', up)
    canvas.addEventListener('keydown', key)
    canvas.addEventListener('keyup', release)
    canvas.addEventListener('blur', clearHeld)
    view.document.addEventListener('visibilitychange', hidden)
    frame = view.requestAnimationFrame(render)
    return () => {
      disposed = true
      view.cancelAnimationFrame(frame)
      wakeRef.current = () => {}
      map.off('data', wake)
      map.off('resize', wake)
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('pointercancel', up)
      canvas.removeEventListener('keydown', key)
      canvas.removeEventListener('keyup', release)
      canvas.removeEventListener('blur', clearHeld)
      clearHeld()
      view.document.removeEventListener('visibilitychange', hidden)
      canvas.style.touchAction = oldTouchAction
      controller.stop()
      controllerRef.current = null
    }
  }, [props.active, map, isLoaded, path, props.stations, props.elevation])
  if (!props.active) return null
  const km = (metres: number) => (metres / 1000).toFixed(2)
  // Where the eye walks back to: the road, or the spot a viewpoint stands it on.
  const home = props.spot ? 'viewpoint' : 'road'
  const offRoad =
    offRoadMeters > 0
      ? `${offRoadMeters} m off the ${home}${walkHeld ? ' · the loaded ground ends here' : ''}. Red ground is still the ${props.spot ? 'viewpoint' : 'nearest road station'}'s view, not this spot's.`
      : null
  const resetLook = () => {
    walkRef.current = NO_WALK
    setOffRoadMeters(0)
    setWalkHeld(false)
    setView({ yaw: 0, tilt: 0 })
  }
  const statusText =
    status === 'waiting-for-terrain'
      ? 'Waiting for terrain at the camera. Playback is held.'
      : status === 'invalid-camera'
        ? 'This camera pose is invalid. Reset the look or return to the map.'
        : null
  const notices = (statusText || props.status) && (
    // Status and progress, each a small note of its own above the bar, so a long message never makes the bar tall.
    // `empty:hidden`: the page's status can be a fragment of conditions that all render nothing.
    <div
      className="pointer-events-none flex flex-col items-center gap-1 text-2xs leading-4 empty:hidden [&>*]:pointer-events-auto [&>*]:max-w-full [&>*]:rounded-md [&>*]:border [&>*]:border-border [&>*]:bg-background/95 [&>*]:px-2 [&>*]:py-1 [&>*]:text-center [&>*]:shadow-sm"
      role="status"
      data-testid="road-view-notices"
    >
      {statusText ? <p>{statusText}</p> : null}
      {props.status}
    </div>
  )
  const showControls = controlsHidden && (
    <Button
      ref={controlsToggleRef}
      variant="outline"
      size="xs"
      className="pointer-events-auto shrink-0 self-end touch:h-10"
      aria-label="Show road view controls"
      aria-controls={controlsId}
      aria-expanded={false}
      onClick={toggleControls}
    >
      <PanelBottomOpen aria-hidden="true" />
      Show controls
    </Button>
  )
  return (
    <MapOverlay
      position="bottom-center"
      clearChrome
      // Full width on a phone; a centred bar on wider screens. It stands above the map's corner controls on both
      // sides (the attribution, `--map-bottom-*-controls-height`), which a full-width bar would otherwise cover.
      className={cn(
        'left-3 right-3 flex translate-x-0 flex-col gap-1.5 border-0 bg-transparent text-xs shadow-none backdrop-blur-none md:left-1/2 md:right-auto md:w-[min(46rem,calc(100%-6rem))] md:-translate-x-1/2',
        BAR_BOTTOM,
        controlsHidden && 'pointer-events-none',
      )}
      role="region"
      aria-label="Road view controls"
    >
      {notices}
      {props.guidance ? (
        <div
          className="pointer-events-auto flex max-w-full flex-wrap items-end justify-end gap-1.5 self-center rounded-md border border-border bg-background/95 px-2 py-1 text-2xs leading-4 shadow-sm"
          data-testid="road-view-guidance"
        >
          {props.guidance}
          {showControls}
        </div>
      ) : (
        showControls
      )}
      <div
        id={controlsId}
        hidden={controlsHidden}
        className="rounded-lg border border-border bg-background/95 px-2.5 py-2 shadow-lg"
        data-testid="road-view-bar"
      >
        {/* Row 1: the player. Nothing to drive at a single spot. */}
        {!props.spot && (
          <PlaybackControls
            mode="continuous"
            label="Playback"
            value={props.seekMeters}
            max={props.routeLengthMeters ?? 0}
            step={5}
            onValueChange={(metres) => props.onSeek?.(metres)}
            disabled={!props.onSeek && props.stations.length < 2}
            playing={props.playing}
            onPlayingChange={(play) => (play ? props.onPlay?.() : props.onPause?.())}
            canPlay={props.stations.length >= 2 && status === 'ready' && props.forestReady !== false}
            skip={props.onSeek ? 10 : undefined}
            skipLabel="10 m"
            seekLabel="Route position"
            pauseOnScrub={false}
            playButton="labelled"
            formatValue={km}
            valueText={`${km(props.seekMeters)} of ${km(props.routeLengthMeters ?? 0)} km`}
            valueLabel={
              <>
                {km(props.seekMeters)}
                <span className="max-sm:hidden"> / {km(props.routeLengthMeters ?? 0)}</span> km
              </>
            }
          />
        )}

        {/* Row 2: the page's actions, then the look reset, the keys and the way out. */}
        <div className={`${props.spot ? '' : 'mt-1.5 '}flex flex-wrap items-center gap-1.5`}>
          {/* Not the `hidden` attribute: the flex class would override it. */}
          {optionsExpanded && (
            // A narrow view keeps the actions on a row of their own, as a phone does, whatever the window's width: shared
            // with the speed and the buttons beside it in a pane beside the plan, they were squeezed under the speed.
            <div
              className={cn(
                'order-2 flex w-full flex-wrap items-center gap-1.5',
                !narrowView && 'sm:order-1 sm:w-auto sm:min-w-0 sm:flex-1',
              )}
            >
              {props.actions}
            </div>
          )}
          <div className={cn('order-1 ml-auto flex items-center gap-1', !narrowView && 'sm:order-2')}>
            {props.onSpeedChange && !props.spot && (
              <StyledSelect
                aria-label="Driving speed"
                title="Preview speed; posted limits are not loaded"
                className="h-7 shrink-0 rounded-md border bg-background px-1 touch:h-10"
                value={props.speedKmh}
                onChange={(e) => props.onSpeedChange?.(Number(e.target.value))}
              >
                {DRIVE_SPEEDS_KMH.map((speed) => (
                  <option key={speed} value={speed}>
                    {speed} km/h
                  </option>
                ))}
              </StyledSelect>
            )}

            <Button
              variant="outline"
              size="xs"
              // Wherever the view is narrow, a phone or a pane beside the plan, not only below `md`; and wherever the
              // options are hidden: a choice made in a narrow pane holds through Fullscreen or a pane dragged wide, and
              // a wide view without this button left Save, Image, View options and Drawn timber out of reach.
              className={narrowView || !optionsExpanded ? 'touch:h-10' : 'md:hidden touch:h-10'}
              aria-expanded={optionsExpanded}
              onClick={() => setOptionsChoice(!optionsExpanded)}
            >
              {optionsExpanded ? 'Hide options' : 'Show options'}
            </Button>
            <Button
              ref={controlsHidden ? undefined : controlsToggleRef}
              variant="ghost"
              size="icon-xs"
              aria-label="Hide road view controls"
              aria-controls={controlsId}
              aria-expanded={true}
              title="Hide road view controls"
              className="touch:h-10 touch:w-10"
              onClick={toggleControls}
            >
              <PanelBottomClose aria-hidden="true" />
            </Button>
            {/* Off the road, the reset also walks back, and turns amber to say the
            red ground is still the nearest station's view rather than this spot's. */}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={offRoad ? `Back to the ${home} and reset the look. ${offRoad}` : 'Reset look'}
              title={offRoad ? `${offRoad}\nClick (or R) to go back to the ${home}.` : 'Reset look (R)'}
              data-off-road={offRoadMeters > 0 ? offRoadMeters : undefined}
              className={cn(
                'relative touch:h-10 touch:w-10',
                offRoadMeters > 0 &&
                  'bg-warning-surface text-warning-foreground hover:bg-warning/15 hover:text-warning-foreground',
              )}
              onClick={resetLook}
            >
              {offRoadMeters > 0 ? <TriangleAlert className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
            </Button>
            <InfoTip label="Keys and gestures">
              Drag to look around. Arrow keys turn and tilt; R resets the look; Space plays or pauses; Escape returns to
              the map. While paused, hold W A S D to walk off the road along where you look (Shift to hurry); the eye
              stays on the same ground model, and stops where the loaded ground ends.
            </InfoTip>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Return to map"
              title="Return to map (Esc)"
              className="touch:h-10 touch:w-10"
              onClick={props.onExit}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Walking on a phone: the keyboard's job, as held buttons. */}
        {!props.playing && !props.preliminary && (
          <div className="mt-1.5 hidden touch:flex items-center gap-1" role="group" aria-label="Walk off the road">
            {(
              [
                ['a', 'Step left', <ArrowLeft key="a" className="h-4 w-4" />],
                ['w', 'Walk forward', <ArrowUp key="w" className="h-4 w-4" />],
                ['s', 'Walk back', <ArrowDown key="s" className="h-4 w-4" />],
                ['d', 'Step right', <ArrowRight key="d" className="h-4 w-4" />],
              ] as const
            ).map(([keyName, label, icon]) => (
              <Button
                key={keyName}
                variant="outline"
                size="sm"
                aria-label={label}
                className="h-10 w-10 p-0"
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId)
                  heldRef.current.add(keyName)
                }}
                onPointerUp={() => heldRef.current.delete(keyName)}
                onPointerCancel={() => heldRef.current.delete(keyName)}
                onLostPointerCapture={() => heldRef.current.delete(keyName)}
              >
                {icon}
              </Button>
            ))}
            <span className="ml-1 text-2xs text-muted-foreground">Walk</span>
          </div>
        )}
      </div>
    </MapOverlay>
  )
}
