/** One pin of the trip options map, the same on the map and in its legend. */
import { Eye } from 'lucide-react'
import type { ReactNode } from 'react'
import { dayColour } from '@/lib/trips/model'
import { cn } from '@/lib/utils'
import { NEARBY_COLOUR, type MarkKind } from './mapLegend'

const LOOKS: Record<Exclude<MarkKind, 'visit'>, string> = {
  station: 'size-2.5 rounded-xs border-2 border-foreground bg-background',
  place: 'size-3.5 rounded-full border-2 border-background bg-muted-foreground',
  wanted: 'size-3.5 rounded-full border-2 border-background bg-warning',
  end: 'size-4 rounded-full border-2 border-foreground bg-background',
  picked: 'size-4 rounded-full border-2 border-background bg-primary',
  stop: 'flex size-5 items-center justify-center rounded-sm border border-foreground bg-background text-2xs font-semibold text-foreground',
  sight:
    'flex size-6 items-center justify-center rounded-full border-2 border-background bg-foreground text-background',
  chosen: 'rounded-full border border-primary bg-primary px-2 py-0.5 text-2xs font-semibold text-primary-foreground',
  price: 'rounded-full border border-border bg-background px-2 py-0.5 text-2xs font-semibold text-foreground',
}

export function MapPin({
  kind,
  day = 0,
  colour,
  className,
  children,
}: {
  kind: MarkKind
  day?: number
  colour?: string
  className?: string
  children?: ReactNode
}) {
  if (kind === 'visit')
    return (
      <span
        className={cn(
          'flex items-center justify-center rounded-full border-2 border-white text-2xs font-semibold text-white shadow-md',
          children ? 'size-6' : 'size-3.5',
          className,
        )}
        style={{ backgroundColor: dayColour(day) }}
      >
        {children}
      </span>
    )
  return (
    <span
      className={cn('block whitespace-nowrap shadow-md', LOOKS[kind], className)}
      style={colour ? { backgroundColor: colour } : undefined}
    >
      {kind === 'sight' ? <Eye className="size-3.5" aria-hidden /> : children}
    </span>
  )
}

/** A place near by that is not in the trip. The map draws these as a layer: there can be a thousand. */
export const NearbyDot = () => (
  <span
    className="inline-block size-2.5 rounded-full border border-background shadow-sm"
    style={{ backgroundColor: NEARBY_COLOUR }}
    aria-hidden
  />
)
