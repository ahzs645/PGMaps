'use dom'

import { useEffect, useRef, type Ref } from 'react'
import { useDOMImperativeHandle, type DOMProps } from 'expo/dom'
import type { EdgeInsets } from 'react-native-safe-area-context'
import { RideView } from '@hart-ski-hill/ride'
import { engineRideRenderer, rideConditions } from '@/pages/dev-ski-hills/engineRide'
import { NOW_STEP_MS, type Conditions } from '@/lib/engines/conditions'
import { warmEngineWorker } from '@/lib/engines/engineChannel'
import { DEFAULT_DRESS, rideDress } from '@/pages/dev-ski-hills/rideDress'
import { skiDestinations } from '@/pages/dev-ski-hills/skiDestinations'
import { rideWarmScene } from '@/pages/dev-ski-hills/rideForest'
import css from '../../../../vendor/hart-ski-hill/src/ride.css?raw'
import { loadRide, type PlannedRide } from './loadRide'
import type { SkiId } from './catalogue'
import { dispatchControl, type RideControlState, type RideHandle, type RidePause } from './rideControls'
import { fieldRidePlan, localWorkerEntry, planWithAdapter, type RideDisplay } from './rideEngine'

type Props = {
  ref?: Ref<RideHandle>
  id: SkiId
  run: string | null
  plan?: PlannedRide
  /** The simulator's files for this hill. */
  names: string[]
  nativeThumbs: boolean
  preferEngine: boolean
  conditions: Conditions
  place: { lng: number; lat: number }
  insets: EdgeInsets
  controls(state: RideControlState): Promise<void>
  pause(snapshot: RidePause | null): Promise<void>
  display(next: RideDisplay): Promise<void>
  /** The photo mode's picture, as a data URL: a web view cannot save a file. */
  picture(url: string, name: string): Promise<void>
  read(name: string): Promise<string>
  report(status: 'ready' | 'close' | 'failed' | 'loading', message?: string): Promise<void>
  active: boolean
  dom?: DOMProps
}

/** The game and Three.js ship with Field. The optional renderer runs in a separate worker. */
export default function SkiRide({ ref, ...props }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const rider = useRef<RideView | null>(null)
  const latest = useRef(props)
  useDOMImperativeHandle<RideHandle>(
    ref ?? null,
    () => ({
      command(action, phase) {
        dispatchControl((name, press) => rider.current?.command(name, press), action, phase)
      },
      startRun(runId) {
        if (typeof runId === 'string' && runId) rider.current?.start({ runId })
      },
    }),
    [],
  )
  useEffect(() => {
    latest.current = props
  })
  useEffect(() => {
    rider.current?.setActive(props.active)
  }, [props.active])
  const { id, run, conditions, place } = props
  // Shared light model for both renderers. Changing the weather never restarts the run.
  useEffect(() => {
    const refresh = () => {
      rider.current?.setConditions(rideConditions(conditions, place, new Date()))
    }
    refresh()
    if (conditions.sun.kind !== 'now' || !props.active) return
    const timer = setInterval(refresh, NOW_STEP_MS)
    return () => clearInterval(timer)
  }, [conditions, place, props.active])
  useEffect(() => {
    const target = host.current!
    const stop = new AbortController()
    const send = (status: Parameters<Props['report']>[0], message?: string) => {
      if (!stop.signal.aborted) void latest.current.report(status, message)
    }
    let shown = ''
    let progress = ''
    const present = (next: RideDisplay) => {
      if (stop.signal.aborted || next.label === shown) return
      void latest.current.display(next)
      // Wait for the first picture, including an in-place switch to Three.js.
      if (!shown) requestAnimationFrame(() => requestAnimationFrame(() => send('ready')))
      shown = next.label
    }
    // The engine comes over the network and compiles its shaders: both go on while the hill's files are read.
    let release: (() => void) | undefined
    const choosing = planWithAdapter(
      fieldRidePlan(latest.current.preferEngine, 'gpu' in navigator, navigator.onLine !== false, isSecureContext),
      (navigator as { gpu?: Parameters<typeof planWithAdapter>[1] }).gpu,
    ).then((chosen) => {
      if (stop.signal.aborted) return chosen
      const plan = localWorkerEntry(chosen, stop.signal)
      if (plan.engine) release = warmEngineWorker(plan.url, plan.label, rideWarmScene(skiDestinations[id].ride.forest))
      return plan
    })
    const loading = loadRide(
      id,
      run,
      latest.current.names,
      (name) => latest.current.read(name),
      stop.signal,
      latest.current.plan,
    )
    void Promise.all([loading, choosing])
      .then(([{ hill, start }, plan]) => {
        if (stop.signal.aborted) return
        const today = new Date()
        const conditions = rideConditions(latest.current.conditions, latest.current.place, today)
        const renderer = engineRideRenderer(plan, {
          today,
          onStatus(next) {
            if (next.phase === 'starting') {
              if (progress !== next.message) send('loading', next.message)
              progress = next.message
            } else if (next.phase === 'drawing') present({ label: next.label })
            else present({ label: 'Three.js', reason: next.reason })
          },
        })
        const view = new RideView(
          target,
          hill,
          {
            onOpenMap: () => send('close'),
            onPause(snapshot) {
              target.classList.toggle('field-paused', !!snapshot)
              if (!stop.signal.aborted) void latest.current.pause(snapshot)
            },
            onPicture(blob, name) {
              const reader = new FileReader()
              reader.onload = () => {
                if (!stop.signal.aborted) void latest.current.picture(String(reader.result), name)
              }
              reader.readAsDataURL(blob)
            },
            onControls(state) {
              if (stop.signal.aborted) return
              target.classList.toggle('field-toolbar', state.visible)
              void latest.current.controls(state)
            },
          },
          {
            renderer,
            conditions,
            dress: rideDress(DEFAULT_DRESS, skiDestinations[id].nightSkiing, hill),
            mobile: true,
          },
        )
        rider.current = view
        view.start(start)
        view.setActive(latest.current.active)
        if (!renderer) present({ label: 'Three.js', reason: plan.reason ?? undefined })
      })
      .catch((error: unknown) =>
        send('failed', error instanceof Error ? error.message : 'Could not start the simulator.'),
      )
    return () => {
      stop.abort()
      release?.()
      rider.current?.destroy()
      rider.current = null
      target.replaceChildren()
    }
  }, [id, run])
  // Change the HUD frame without remounting the ride or changing the camera aspect ratio.
  const { top, right, bottom, left } = props.insets
  const frame = {
    position: 'fixed',
    inset: 0,
    '--ride-safe-area': `${top}px ${right}px ${bottom}px ${left}px`,
  } as const
  return (
    <>
      <style>
        {css}
        {fieldStyle}
      </style>
      <div style={frame} data-thumbs={props.nativeThumbs ? 'native' : 'game'} ref={host} />
    </>
  )
}

// The native toolbar occupies the first 56 points. Keep the live readouts in the renderer
// so the timer, speed and joystick never need a round trip through React Native.
const fieldStyle = `
html, body { margin:0; overflow:hidden; touch-action:none }
.ride-root, .ride-root * { box-sizing:border-box }
/* Position the readouts and touch zones inside the same bounds as the native buttons.
   The renderer measures the full host, so its canvas must fill that viewport too. */
.ride-root { position:absolute; inset:var(--ride-safe-area); width:auto; height:auto; overflow:visible; background:transparent }
.ride-root .ride-canvas { position:fixed; inset:0 }
.ride-root > [data-engine] { position:fixed !important }
.field-paused .ride-root > :not(.ride-canvas, [data-engine]) { visibility:hidden }
.ride-root.is-touch { --inset-x:14px; --inset-bottom:14px }
.ride-root .ride-hud-attribution,
.field-toolbar .hud-boost-ring,
.field-toolbar .ride-hud-run button,
.field-toolbar[data-thumbs="native"] :is(.touch-buttons, .hud-lift-btn, .ability-btn-wing) { display:none }
.field-toolbar .ride-root .ride-minimap-card { width:var(--mini); height:var(--mini) }
.field-toolbar .ride-root .ride-hud-minimap { top:8px; right:8px }
/* The speed column spans both rows. The name and clock share its surface, and a
   timed run can grow the second row without pushing the tip over the controls. */
.field-toolbar .ride-root {
  --stats-left:10px; --stats-top:64px; --stats-width:204px; --mini:clamp(82px,24vw,112px);
  display:grid;
  grid-template-columns:var(--stats-left) 64px calc(var(--stats-width) - 64px) 1fr;
  grid-template-rows:var(--stats-top) 29px minmax(27px, max-content) max-content 1fr;
}
.field-toolbar .ride-root:has(.hud-score-card:not([hidden])) {
  --stats-width:min(232px, 100% - var(--stats-left) - var(--mini) - 16px);
}
.field-toolbar .ride-root .ride-hud-bottom-left {
  grid-area:2 / 2 / 4 / 4; position:relative; inset:auto; z-index:2; --card:48px;
  background:var(--hud-surface); border-radius:var(--hud-corner);
  box-shadow:var(--hud-shadow); backdrop-filter:blur(10px);
}
.field-toolbar .ride-root :is(.ride-hud-run, .ride-hud-timer, .hud-speed-card, .hud-score-card) {
  position:relative; inset:auto; max-width:none; height:auto; padding:0; transform:none;
  border:0; background:none; box-shadow:none; backdrop-filter:none; pointer-events:none;
}
.field-toolbar .ride-root .hud-speed-card {
  width:64px; flex-direction:column; justify-content:center; gap:1px;
  margin:8px 0; border-radius:0; border-right:1px solid color-mix(in srgb, var(--hud-text) 16%, transparent);
}
.field-toolbar .ride-root .hud-speed-value { text-align:center; font-size:26px }
.field-toolbar .ride-root .hud-unit { align-self:center; margin:0; line-height:1 }
.field-toolbar .ride-root .ride-hud-run {
  grid-area:2 / 3; min-width:0; padding:7px 10px 0; gap:6px;
}
.field-toolbar .ride-root .hud-run-value { font-size:13px }
.field-toolbar .ride-root .ride-hud-timer {
  grid-area:3 / 3; justify-self:start; flex-direction:column; align-items:start; gap:3px;
  padding:1px 0 8px 10px; font-size:12px; line-height:17px; color:var(--hud-soft);
}
.field-toolbar .ride-root .hud-run-time {
  margin:0; padding:0; border:0; font-size:11px; white-space:normal;
}
.field-toolbar .ride-root .hud-score-card {
  position:absolute; right:8px; top:30px; gap:3px; height:17px;
}
.field-toolbar .ride-root .hud-score-value { font-size:11px }
.field-toolbar .ride-root .hud-score-card .hud-unit { font-size:10px }
@media (max-width:350px), (orientation:landscape) and (max-width:580px) {
  .field-toolbar .ride-root:has(.hud-score-card:not([hidden])) .hud-timer-value { font-size:11px }
}
.field-toolbar .ride-root :is(.ride-school, .ride-toast) {
  grid-area:4 / 1 / 5 / -1; position:static; transform:none; place-self:start;
  margin:8px 10px 0; white-space:normal;
}
.field-toolbar .ride-root .ride-school {
  height:auto; min-height:34px; padding-block:4px; gap:7px;
  background:rgba(26,20,45,.76); color:var(--hud-panel-soft); --hud-text:var(--hud-panel-main);
  --hud-soft:var(--hud-panel-main); --hud-well:var(--hud-panel-edge); font-size:12px;
}
.field-toolbar .ride-root .school-close { font-size:15px; flex:none }
.field-toolbar .ride-root:has(.ride-toast.is-visible) .ride-school { visibility:hidden }
.field-toolbar[data-thumbs="game"] .ride-root .ability-btn-wing {
  position:absolute; top:calc(100% + 8px); left:calc(10px - var(--stats-left));
}
.field-toolbar[data-thumbs="game"] .ride-root :is(.ride-school, .ride-toast) { margin-left:66px }
.field-toolbar .ride-root .hud-lift-btn { top:224px; bottom:auto }
@media (orientation:landscape) and (min-width:560px) {
  .field-toolbar .ride-root { --stats-left:226px; --stats-top:8px }
  .field-toolbar .ride-root :is(.ride-school, .ride-toast) { max-width:60% }
  .field-toolbar .ride-root .hud-lift-btn { top:auto; bottom:16px }
}
`
