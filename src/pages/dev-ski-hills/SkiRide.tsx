import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { SlidersHorizontal, Volume2, VolumeX, Wind } from 'lucide-react'
import { rideAlongRoute } from '@hart-ski-hill'
import { RideView } from '@hart-ski-hill/ride'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import '@hart-ski-hill/ride.css'
import { AnchoredPopover } from '@/components/ui/anchored-popover'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { EnginePlan } from '@/lib/engines/chooseEngine'
import { useNow } from '@/components/ui/light-conditions'
import type { Conditions } from '@/lib/engines/conditions'
import { engineRideRenderer, rideConditions, type EngineRideStatus } from './engineRide'
import { inertProps } from '@/lib/inertProps'
import { RideLoading } from './RideLoading'
import { rideDress, type DressChoice, type NightSkiing } from './rideDress'
import { RIDE_OWN_PICTURE } from './rideEngines'
import type { RoutePlan } from './routePlan'
import { rideStart, type WinterHill } from './joinWinterHill'

/** The ride's buttons and panels in the interface's own colours, corners and font (`--ride-*` in its `ride.css`). */
const INTERFACE = {
  '--ride-surface': 'hsl(var(--background) / 0.94)',
  '--ride-text': 'hsl(var(--foreground))',
  '--ride-soft': 'hsl(var(--muted-foreground))',
  '--ride-edge': 'hsl(var(--border))',
  '--ride-well': 'hsl(var(--muted))',
  '--ride-accent': 'hsl(var(--primary))',
  '--ride-accent-soft': 'hsl(var(--accent))',
  '--ride-accent-text': 'hsl(var(--accent-foreground))',
  '--ride-shadow': '0 1px 2px 0 rgb(0 0 0 / 0.1)',
  '--ride-round': 'calc(var(--radius) - 2px)',
  '--ride-corner': 'var(--radius)',
  '--ride-font': 'inherit',
  '--ride-panel': 'hsl(var(--card))',
  '--ride-panel-solid': 'hsl(var(--primary-foreground))',
  '--ride-panel-text': 'hsl(var(--card-foreground))',
  '--ride-panel-main': 'hsl(var(--primary))',
  '--ride-panel-soft': 'hsl(var(--muted-foreground))',
  '--ride-panel-edge': 'hsl(var(--border))',
  '--ride-panel-well': 'hsl(var(--muted))',
  '--ride-panel-hover': 'hsl(var(--accent))',
} as CSSProperties

/** How long a note of why the ride draws itself stays over it. */
const NOTE_MS = 12_000
const MUTE_KEY = 'pgmaps-ski-ride-muted'

function rideMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

/** One line on what draws the ride: the engine starting or drawing, or why the ride's own picture does. */
function statusLine(status: EngineRideStatus | { phase: 'own' } | null, ownReason: string | null): string | null {
  if (!status) return null
  if (status.phase === 'own') return ownReason ? `Drawn by ${RIDE_OWN_PICTURE}: ${ownReason}` : null
  if (status.phase === 'starting') return null
  if (status.phase === 'fallback') return `Drawn by ${RIDE_OWN_PICTURE}: ${status.reason}`
  const ms = status.frameMs === null ? '' : ` · ${Math.round(status.frameMs)} ms a frame`
  return `Drawn by ${status.label}${ms}`
}

const FADE_MS = 700

/** The map's last view over the ride's first, gone after `FADE_MS` whether or not the browser drew the fade. */
function FadingPicture({ picture }: { picture: string }) {
  const reducedMotion = useReducedMotion()
  const [stage, setStage] = useState<'shown' | 'fading' | 'gone'>('shown')
  useEffect(() => {
    const start = window.setTimeout(() => setStage('fading'), 30)
    const end = window.setTimeout(() => setStage('gone'), 30 + FADE_MS)
    return () => {
      window.clearTimeout(start)
      window.clearTimeout(end)
    }
  }, [])
  if (stage === 'gone' || reducedMotion) return null
  return (
    <img
      src={picture}
      alt=""
      data-testid="ski-ride-from-map"
      className="pointer-events-none absolute inset-0 z-10 size-full object-cover transition-opacity ease-out"
      style={{ transitionDuration: `${FADE_MS}ms`, opacity: stage === 'shown' ? 1 : 0 }}
    />
  )
}

/**
 * Riding the hill: from the chosen run, along the planned route, or from where the ride starts by itself. Drawn by
 * the engine `engines` chose (`engineRide.ts`), else by the ride's own picture, with a note of why.
 */
export function SkiRide({
  name,
  winter,
  itemId,
  from = null,
  picture = null,
  plan,
  watch = false,
  engines,
  conditions,
  dress: dressChoice,
  nightSkiing,
  settings,
  onRenderer,
  onClose,
}: {
  name: string
  winter: WinterHill
  itemId: string | null
  /** A place picked on the map to start from, and the map's last view of it, which stays until the ride can be seen. */
  from?: readonly [number, number] | null
  picture?: string | null
  /** Given when the ride is along its route. */
  plan: RoutePlan | null
  /** The rider goes down by themselves until the person steers. */
  watch?: boolean
  /** Which engine to ask (`chooseEngine`), or why the ride draws itself. A new plan starts the ride again. */
  engines: EnginePlan
  /** The light and weather, applied to whichever picture draws, without starting the ride again. */
  conditions: Conditions
  /** The cabins and the lit runs, changed as the ride goes on; `nightSkiing` is what is known of the hill's own. */
  dress: DressChoice
  nightSkiing: NightSkiing | null
  /** The page's own ride settings (what draws it, the light and weather), offered over the ride in a popover. */
  settings: ReactNode
  /** What drew the ride, for the page's own control: why it fell back to its own picture, or null. */
  onRenderer: (fallbackReason: string | null) => void
  onClose: () => void
}) {
  const mount = useRef<HTMLDivElement>(null)
  const ride = useRef<RideView | null>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [muted, setMuted] = useState(rideMuted)
  const [wind, setWind] = useState(true)
  const startMuted = useRef(muted)
  // The ride's own layer: on a phone it is fixed over the page, so the settings popover goes inside it, not under it.
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  // Where the hill is, for its clock and sun.
  const [place] = useState(() => {
    const { terrain, projection } = winter.hill
    const { lon, lat } = projection.toLngLat(terrain.localWidth / 2, terrain.localHeight / 2)
    return { lng: lon, lat }
  })
  // The conditions a ride starts under: the latest, without starting it again when they change.
  const startConditions = useRef(conditions)
  const dress = useMemo(() => rideDress(dressChoice, nightSkiing, winter.hill), [dressChoice, nightSkiing, winter.hill])
  const startDress = useRef(dress)
  useEffect(() => {
    startConditions.current = conditions
    startDress.current = dress
  })
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<EngineRideStatus | { phase: 'own' } | null>(null)
  const [noteShown, setNoteShown] = useState(true)
  const close = useRef(onClose)
  const told = useRef(onRenderer)
  useEffect(() => {
    close.current = onClose
    told.current = onRenderer
  })
  // Where the ride starts is settled when it opens.
  const [options] = useState(() => {
    const start = plan?.route
      ? rideAlongRoute(plan.route, `${plan.start?.label} to ${plan.finish?.label}`)
      : rideStart(winter, itemId, from)
    return { ...start, watch }
  })

  useEffect(() => {
    if (!mount.current) return
    const host = mount.current
    let view: RideView | undefined
    // Let the loader paint and skip a mount abandoned before the next frame.
    const frame = requestAnimationFrame(() => {
      const renderer = engineRideRenderer(engines, {
        today: new Date(),
        onStatus: (next) => {
          setStatus(next)
          if (next.phase === 'fallback') {
            setNoteShown(true)
            told.current(next.reason)
          } else if (next.phase === 'drawing') told.current(null)
        },
      })
      try {
        view = new RideView(
          host,
          winter.hill,
          {
            onOpenMap: () => close.current(),
            // The button, U and the pause menu all change the same setting in the game.
            onControls: ({ sound, wind }) => {
              setWind(wind)
              const nextMuted = !sound
              if (nextMuted === startMuted.current) return
              startMuted.current = nextMuted
              setMuted(nextMuted)
              try {
                localStorage.setItem(MUTE_KEY, nextMuted ? '1' : '0')
              } catch {
                // The choice still holds for this ride.
              }
            },
          },
          {
            renderer,
            conditions: rideConditions(startConditions.current, place, new Date()),
            dress: startDress.current,
          },
        )
        // Restore mute before start can play sound. Activating draws synchronously on resize.
        if (startMuted.current) view.command('sound')
        view.start(options)
        view.setActive(true)
        ride.current = view
        if (!renderer) setStatus({ phase: 'own' })
      } catch (reason) {
        view?.destroy()
        view = undefined
        host.replaceChildren()
        const message = reason instanceof Error ? reason.message : String(reason)
        setError(message)
        return
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      ride.current = null
      view?.destroy()
      setStatus(null)
      setNoteShown(true)
    }
  }, [winter, options, engines, place])

  // A change of light and weather reaches the ride as it runs: it carries on where it is. Under "now" the sun moves too.
  const now = useNow(conditions.sun.kind === 'now')
  useEffect(() => {
    ride.current?.setConditions(rideConditions(conditions, place, now))
  }, [conditions, place, now])

  useEffect(() => {
    ride.current?.setDress(dress)
  }, [dress])

  const starting = status?.phase === 'starting' ? status : null
  const loading = !error && (!status || !!starting)
  const line = statusLine(status, engines.reason)
  const isNote = status?.phase === 'fallback' || (status?.phase === 'own' && engines.reason !== null)
  useEffect(() => {
    if (!isNote) return
    const timer = window.setTimeout(() => setNoteShown(false), NOTE_MS)
    return () => window.clearTimeout(timer)
  }, [isNote, line])

  return (
    <div ref={setLayer} className="absolute inset-0" style={INTERFACE}>
      <div ref={mount} className="absolute inset-0" {...inertProps(loading)} />
      {loading && (
        <div className="absolute inset-0 z-10" data-testid="ski-ride-renderer" data-phase="starting">
          <RideLoading
            hill={name}
            message={starting?.message ?? 'Preparing the slopes…'}
            files={starting?.files}
            picture={picture}
            onClose={onClose}
          />
        </div>
      )}
      {/* The map's view gives way to the ride's, rather than being cut to it. */}
      {picture && !loading && !error && <FadingPicture picture={picture} />}
      {/* Follow the minimap's three sizes and keep clear of the touch and keyboard tips. */}
      <div className="absolute right-3.5 top-36 z-[5] flex gap-2 min-[641px]:top-[11rem] [@media(pointer:coarse)_and_(max-width:460px)]:top-28 [@media(max-height:500px)_and_(min-width:501px)]:right-[11rem] [@media(max-height:500px)_and_(min-width:501px)]:top-3.5">
        <Button
          disabled={loading || !!error}
          size="icon"
          variant="outline"
          aria-label={muted ? 'Unmute ride' : 'Mute ride'}
          aria-keyshortcuts="U"
          title={muted ? 'Unmute ride (U)' : 'Mute ride (U)'}
          className="bg-background/90 shadow-sm"
          onClick={() => ride.current?.command('sound')}
        >
          {muted ? (
            <VolumeX className="size-4" aria-hidden="true" />
          ) : (
            <Volume2 className="size-4" aria-hidden="true" />
          )}
        </Button>
        <Button
          ref={settingsButton}
          disabled={loading || !!error}
          size="icon"
          variant="outline"
          aria-label="Ride settings"
          aria-expanded={settingsOpen}
          title="Ride settings"
          className="bg-background/90 shadow-sm"
          onClick={() => setSettingsOpen((open) => !open)}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <AnchoredPopover
        anchorRef={settingsButton}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        role="dialog"
        ariaLabel="Ride settings"
        width={340}
        align="end"
        container={layer}
        className="max-w-[calc(100vw-2rem)] rounded-lg p-3"
      >
        <div className="space-y-3">
          <ToggleRow
            label="Wind sound"
            aria-label="Wind sound"
            icon={Wind}
            active={wind}
            trailing={wind ? 'Dynamic' : 'Off'}
            onClick={() => ride.current?.command('wind')}
          />
          {settings}
        </div>
      </AnchoredPopover>
      {/* Clear of the ride's own buttons: above the credit on the right, or under the timer (and the lift button) by touch. */}
      {line && (!isNote || noteShown) && (
        <p
          role="status"
          data-testid="ski-ride-renderer"
          data-phase={status?.phase ?? 'own'}
          className="pointer-events-none absolute bottom-16 right-3.5 z-[5] max-w-[22rem] [@media(pointer:coarse)]:bottom-auto [@media(pointer:coarse)]:left-1/2 [@media(pointer:coarse)]:right-auto [@media(pointer:coarse)]:top-16 [@media(pointer:coarse)]:w-max [@media(pointer:coarse)]:max-w-[min(20rem,calc(100%-2rem))] [@media(pointer:coarse)]:-translate-x-1/2 [@media(pointer:coarse)_and_(orientation:portrait)]:top-[16.5rem] rounded-md bg-background/90 px-3 py-1.5 text-center text-xs text-muted-foreground shadow-sm"
        >
          {line}
        </p>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <InlineAlert tone="error" title="The ride cannot start here">
            <p className="mb-2">{error}</p>
            <Button size="sm" variant="outline" onClick={onClose}>
              Back to the map
            </Button>
          </InlineAlert>
        </div>
      )}
    </div>
  )
}
