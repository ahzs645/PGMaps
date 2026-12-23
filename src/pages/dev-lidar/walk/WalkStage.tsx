/**
 * A walk through one LiDAR hectare (`docs/lidar-walk.md`): an engine's picture of its modelled trees and ground, with
 * the survey's own returns laid over the part left of the wipe. Both are drawn from the same camera each frame. Without
 * an engine the returns fill the picture, and the page is told why.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { conditionsEnvironment, lightColours, resolveLight, type Conditions } from '@/lib/engines/conditions'
import { chooseEngine, type LiveEngineId } from '@/lib/engines/chooseEngine'
import { LIVE_FRAMES, startEngineSession, type EngineSession } from '@/lib/engines/engineSession'
import { createReturnsView, RETURNS_BACKDROP } from './returnsView'
import { WALK_SECONDS, walkCamera, wipeAt, type Walk } from './walkPath'
import { walkScene, type WalkInput } from './walkScene'

const ENGINES: readonly LiveEngineId[] = ['smartimposter']
/** A long look at the model before the walk starts again, seconds. */
const HOLD = 1.5
/** While nothing moves the picture is asked for again this often, milliseconds, for what the engine has loaded since. */
const STILL_MS = 500

export type WalkClock = {
  /** The walk plays; otherwise it stands at `seconds`. */
  playing: boolean
  seconds: number
  /** Share of the width showing returns, 0 to 1; null follows the walk's own wipe. */
  wipe: number | null
}

export type WalkStageProps = {
  walk: Walk
  scene: Omit<WalkInput, 'camera'>
  /** The light of the drawing; the returns have none. */
  conditions: Conditions
  clock: WalkClock
  onSeconds: (seconds: number) => void
  onWipe: (wipe: number) => void
  title: string
  detail: string
}

export function WalkStage({ walk, scene, conditions, clock, onSeconds, onWipe, title, detail }: WalkStageProps) {
  const stage = useRef<HTMLDivElement>(null)
  const engineBox = useRef<HTMLDivElement>(null)
  const returnsBox = useRef<HTMLDivElement>(null)
  const divider = useRef<HTMLDivElement>(null)
  const latest = useRef({ clock, onSeconds })
  useEffect(() => {
    latest.current = { clock, onSeconds }
  })
  const plan = useMemo(
    () =>
      chooseEngine({
        engines: ENGINES,
        preference: 'auto',
        device: {
          webGpu: 'gpu' in navigator,
          coarsePointer: window.matchMedia('(pointer: coarse)').matches,
          secureContext: window.isSecureContext,
        },
        env: import.meta.env,
      }),
    [],
  )
  const [failure, setFailure] = useState<string | null>(null)
  const [drawn, setDrawn] = useState(false)
  const reason = failure ?? plan.reason

  useEffect(() => {
    // A canvas of its own for each run: a view gives its WebGL context back when it goes, and a canvas has only one.
    const canvas = document.createElement('canvas')
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
    returnsBox.current!.append(canvas)
    const box = engineBox.current!
    const cameraAt = (seconds: number) => walkCamera(walk, scene.ground, scene.zero, seconds)
    let points: ReturnType<typeof createReturnsView> | null = null
    let session: EngineSession | null = null
    let ready = false
    let trouble: string | null = null
    try {
      points = createReturnsView(canvas, scene.hectare, scene.zero)
    } catch (error) {
      trouble = error instanceof Error ? error.message : String(error)
    }
    if (plan.engine && !trouble) {
      session = startEngineSession(plan.url, box, {
        label: plan.label,
        needs: [LIVE_FRAMES],
        drawWaitMs: 180_000,
      })
      session.hello.catch(() => {})
      session.onFailure((why) => {
        ready = false
        setDrawn(false)
        setFailure(why)
      })
      session.onReady(() => {
        ready = true
        setDrawn(true)
      })
      const noon = { azimuthDegrees: 200, elevationDegrees: 30 }
      const light = resolveLight(conditions, {
        place: scene.origin,
        today: new Date(),
        page: { ...noon, ...lightColours(noon.elevationDegrees, 0) },
      })
      session.setEnvironment(conditionsEnvironment(light, { place: scene.origin, renderer: plan.engine }))
      session.setScene(walkScene({ ...scene, camera: cameraAt(0) }))
    }
    let frame = 0
    let last = performance.now()
    let seconds = latest.current.clock.seconds
    let told = seconds
    let shown = ''
    let shownAt = 0
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick)
      const { clock, onSeconds } = latest.current
      const step = Math.min(0.1, (now - last) / 1000)
      last = now
      if (!clock.playing) seconds = told = clock.seconds
      else {
        // The walk waits for the engine's first picture, so that its opening is not lost.
        if (ready || !session || session.failed) seconds = (seconds + step) % (WALK_SECONDS + HOLD)
        if (Math.abs(seconds - told) > 0.1) onSeconds((told = seconds))
      }
      const camera = cameraAt(seconds)
      const share = ready ? (clock.wipe ?? wipeAt(seconds)) : 1
      const picture = `${seconds} ${share} ${canvas.clientWidth} ${canvas.clientHeight}`
      if (picture === shown && now - shownAt < STILL_MS) return
      shown = picture
      shownAt = now
      if (share > 0) points?.draw(camera, Math.min(2, window.devicePixelRatio))
      canvas.style.clipPath = `inset(0 ${((1 - share) * 100).toFixed(3)}% 0 0)`
      const line = divider.current!
      line.style.left = `${share * 100}%`
      line.style.visibility = ready && share > 0.002 && share < 0.998 ? 'visible' : 'hidden'
      stage.current!.style.setProperty('--returns', String(share))
      if (ready && share < 1) session?.frame({ camera, near: 0.15 })
    }
    frame = requestAnimationFrame(tick)
    if (trouble) queueMicrotask(() => setFailure(trouble))
    return () => {
      cancelAnimationFrame(frame)
      session?.dispose()
      points?.dispose()
      canvas.remove()
      setDrawn(false)
      setFailure(null)
    }
  }, [walk, scene, conditions, plan])

  const drag = (event: React.PointerEvent) => {
    if (!drawn || !(event.buttons & 1)) return
    const { left, width } = stage.current!.getBoundingClientRect()
    onWipe(Math.max(0, Math.min(1, (event.clientX - left) / width)))
  }
  const pill = 'pointer-events-none absolute top-4 rounded-full bg-black/60 px-3 py-1 text-sm font-medium text-white'
  return (
    <div
      ref={stage}
      role="img"
      aria-label={`${title}: LiDAR returns beside the modelled ground and trees`}
      data-walk-state={reason ? 'returns' : drawn ? 'both' : 'loading'}
      onPointerDown={drag}
      onPointerMove={drag}
      className="relative size-full touch-none overflow-hidden select-none"
      style={{ background: RETURNS_BACKDROP }}
    >
      <div ref={engineBox} className="absolute inset-0" />
      <div ref={returnsBox} className="absolute inset-0" />
      <div ref={divider} className="pointer-events-none absolute inset-y-0 -ml-px w-0.5 bg-amber-300" />
      <span className={`${pill} left-4`} style={{ opacity: 'calc(var(--returns, 1) * 6)' }}>
        Lidar
      </span>
      {drawn && (
        <span className={`${pill} right-4`} style={{ opacity: 'calc((1 - var(--returns, 1)) * 6)' }}>
          3D model
        </span>
      )}
      <div className="pointer-events-none absolute bottom-4 left-4 text-white [text-shadow:0_1px_4px_rgb(0_0_0/0.8)]">
        <p className="text-xl font-semibold">{title}</p>
        <p className="text-sm tabular-nums">{detail}</p>
      </div>
      {!drawn && !reason && (
        <p className="absolute inset-x-0 top-4 text-center text-sm text-white">Building the 3D model…</p>
      )}
      {reason && (
        <p className="absolute inset-x-4 top-14 rounded-lg bg-black/70 p-3 text-sm text-white" role="status">
          Showing the lidar alone. {reason}
        </p>
      )}
    </div>
  )
}
