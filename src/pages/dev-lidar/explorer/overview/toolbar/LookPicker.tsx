import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { keepLook, LOOKS, lookOf, type Look } from '../../looks'
import type { SceneController } from '../../useScene'

const COLOURS = ['#3b528b', '#21918c', '#35a77c', '#5ec962', '#9bd93c', '#fde725']
/** A small crown: the same places in every picture, drawn as the look draws them. */
const PLACES = [7, 6, 5, 4, 2, 1].flatMap((wide, row) =>
  Array.from({ length: wide }, (_, i) => ({
    x: 24 + (i - (wide - 1) / 2) * 5.4 + ((row * 7 + i * 5) % 3) - 1,
    y: 27 - row * 4.2 + ((row * 3 + i * 7) % 3) - 1,
    fill: COLOURS[row],
  })),
)

function Picture({ look }: { look: Look }) {
  const { light, fill, shape, size, outline, edl } = look.state
  const wide = fill ? 7 : size === 1 ? 1.1 : 2.6
  const edge = outline ? '#000' : edl ? '#0008' : undefined
  return (
    <svg viewBox="0 0 48 32" aria-hidden className="!h-auto !w-full rounded-sm">
      <rect width="48" height="32" fill={light ? '#edf2f5' : '#0b1821'} />
      {PLACES.map(({ x, y, fill: colour }, i) => (
        <rect
          key={i}
          x={x - wide / 2}
          y={y - wide / 2}
          width={wide}
          height={wide}
          rx={shape === 'circle' ? wide / 2 : 0}
          fill={colour}
          stroke={edge}
          strokeWidth={edge && (outline ? 0.9 : 0.5)}
        />
      ))}
    </svg>
  )
}

/** Ready-made ways to draw the points. The settings below them change one part at a time. */
export function LookPicker({ c }: { c: SceneController }) {
  const now = lookOf(c.s)
  return (
    <div role="group" aria-label="Style" className="space-y-1.5">
      <div className="grid grid-cols-3 gap-1.5">
        {LOOKS.map((look) => (
          <Button
            key={look.id}
            variant="outline"
            aria-pressed={look === now}
            title={look.about}
            onClick={() => {
              keepLook(look.id)
              c.patch(look.state)
            }}
            className={cn(
              'h-auto flex-col gap-1 p-1 text-[11px]',
              look === now && 'border-teal-600 ring-1 ring-teal-600',
            )}
          >
            <Picture look={look} />
            {look.label}
          </Button>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">{now ? now.about : 'Your own mix of the settings below.'}</p>
    </div>
  )
}
