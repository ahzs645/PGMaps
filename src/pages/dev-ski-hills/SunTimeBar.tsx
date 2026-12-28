import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { clockTime, SUN_FROM, SUN_TO } from './sunHours'

/**
 * The hour the map's sun and shade is drawn for, on the map while it is on. The Layers panel holds the same choice for
 * the whole day; this has the hours the lifts run.
 */
export function SunTimeBar({
  minutes,
  onChange,
  onClose,
}: {
  /** Null follows the present. */
  minutes: number | null
  onChange: (minutes: number | null) => void
  onClose: () => void
}) {
  // Where the slider stands while the shade follows the present.
  const [now] = useState(() => new Date().getHours() * 60 + new Date().getMinutes())
  const shown = minutes ?? now
  return (
    <div
      role="group"
      aria-label="Sun and shade"
      data-testid="ski-sun-time"
      className="absolute left-3 top-[calc(var(--map-mobile-toolbar-height,0px)_+_3.75rem)] z-10 flex w-80 max-w-[calc(100%-5rem)] md:left-1/2 md:top-2 md:max-w-[calc(100%-16rem)] md:-translate-x-1/2 items-center gap-2 rounded-md border border-border bg-background py-1 pl-3 pr-1 text-sm shadow-sm"
    >
      <span className="w-10 shrink-0 tabular-nums">{clockTime(shown)}</span>
      <input
        type="range"
        className="min-w-0 flex-1 accent-primary"
        aria-label="Time of day"
        aria-valuetext={clockTime(shown)}
        min={SUN_FROM}
        max={SUN_TO}
        step={15}
        value={Math.min(SUN_TO, Math.max(SUN_FROM, shown))}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <Button size="sm" variant="ghost" aria-pressed={minutes === null} onClick={() => onChange(null)}>
        Now
      </Button>
      <Button size="icon" variant="ghost" aria-label="Hide sun and shade" onClick={onClose}>
        <X className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}
