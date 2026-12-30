/**
 * The photos taken around the one that is matched, as a strip: how far off each is and which way it looks beside it. A
 * press opens one, and its point of view can be taken for the photo that is open.
 */
import { useRef } from 'react'
import { ArrowUp, Crosshair, ScanEye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useHorizontalWheel } from '@/components/ui/horizontal-scroll'
import { cn } from '@/lib/utils'
import { turnWords, type Around } from './around'
import { stateColours } from './colourings'
import { stateOf, states } from './library'

const metresText = (metres: number) =>
  metres < 0.5 ? 'here' : `${metres < 10 ? metres.toFixed(1) : Math.round(metres)} m`

export function PhotosAround({
  around,
  urls,
  marked,
  className,
  onOpen,
  onStand,
  onHint,
}: {
  around: readonly Around[]
  urls: ReadonlyMap<string, string>
  /** Those that are open already, where more than one can be. */
  marked?: readonly string[]
  className?: string
  onOpen: (id: string) => void
  /** Puts the open photo where one of these stands, looking the same way. Absent where it is not to be moved. */
  onStand?: (one: Around) => void
  /** The one under the pointer, to show where it is. */
  onHint?: (id?: string) => void
}) {
  const strip = useRef<HTMLUListElement>(null)
  useHorizontalWheel(strip)
  return (
    <ul
      ref={strip}
      aria-label="Photos taken around this one"
      className={cn('flex shrink-0 gap-2 overflow-x-auto py-0.5', className)}
      onPointerLeave={() => onHint?.()}
    >
      {around.map((one) => {
        const { photo, metres, turn, matched } = one
        const url = urls.get(photo.id)
        const name = photo.title ?? photo.name
        const about = [
          metresText(metres),
          photo.pano ? 'all round' : turnWords(turn),
          states[stateOf(photo)],
          marked?.includes(photo.id) && 'open',
        ]
          .filter(Boolean)
          .join(', ')
        return (
          <li key={photo.id} className="w-20 shrink-0" onPointerEnter={() => onHint?.(photo.id)}>
            <button
              type="button"
              aria-label={`Open ${name}, ${about}`}
              title={`${name} · ${about}`}
              className={cn(
                'relative block h-14 w-full overflow-hidden rounded-sm border bg-muted hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                marked?.includes(photo.id) && 'border-primary ring-1 ring-primary',
              )}
              onFocus={() => onHint?.(photo.id)}
              onClick={() => onOpen(photo.id)}
            >
              {url && <img src={url} alt="" loading="lazy" draggable={false} className="size-full object-cover" />}
              <span
                aria-hidden
                className="absolute bottom-0.5 right-0.5 size-2.5 rounded-full ring-1 ring-white"
                style={{ backgroundColor: stateColours[stateOf(photo)] }}
              />
            </button>
            <div className="flex min-h-6 items-center justify-between gap-1 text-2xs tabular-nums text-muted-foreground">
              <span className="flex min-w-0 items-center gap-0.5">
                {turn !== undefined ? (
                  <ArrowUp aria-hidden className="size-3 shrink-0" style={{ rotate: `${Math.round(turn)}deg` }} />
                ) : (
                  photo.pano && <ScanEye aria-hidden className="size-3 shrink-0" />
                )}
                <span className="truncate">{metresText(metres)}</span>
              </span>
              {onStand && matched && !photo.pano && (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`Use the point of view of ${name}`}
                  title="Use its point of view for the open photo"
                  onClick={() => onStand(one)}
                >
                  <Crosshair />
                </Button>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
