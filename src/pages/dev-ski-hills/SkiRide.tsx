import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { rideAlongRoute, rideFromRun } from '@hart-ski-hill'
import { RideView } from '@hart-ski-hill/ride'
import '@hart-ski-hill/ride.css'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import type { RoutePlan } from './routePlan'
import type { WinterHill } from './winterHill'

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

/** Riding the hill: from the chosen run, along the planned route, or from where the ride starts by itself. */
export function SkiRide({
  winter,
  itemId,
  plan,
  onClose,
}: {
  winter: WinterHill
  itemId: string | null
  /** Given when the ride is along its route. */
  plan: RoutePlan | null
  onClose: () => void
}) {
  const mount = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  // Where the ride starts is settled when it opens.
  const [options] = useState(() => {
    if (plan?.route) return rideAlongRoute(plan.route, `${plan.start?.label} to ${plan.finish?.label}`)
    const drawn = itemId ? winter.drawn(itemId) : []
    const run = winter.hill.runs.find((r) => drawn.includes(r.id))
    return run ? rideFromRun(run) : {}
  })

  useEffect(() => {
    if (!mount.current) return
    let ride: RideView
    try {
      ride = new RideView(mount.current, winter.hill, { onOpenMap: () => close.current() })
    } catch (reason) {
      mount.current.replaceChildren()
      const message = reason instanceof Error ? reason.message : String(reason)
      queueMicrotask(() => setError(message))
      return
    }
    ride.setActive(true)
    ride.start(options)
    return () => ride.destroy()
  }, [winter, options])

  return (
    <div className="absolute inset-0" style={INTERFACE}>
      <div ref={mount} className="absolute inset-0" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <InlineAlert tone="error" title="The ride cannot start here">
            <p className="mb-2">{error}</p>
            <Button size="sm" variant="outline" onClick={onClose}>
              Back to the trail map
            </Button>
          </InlineAlert>
        </div>
      )}
    </div>
  )
}
