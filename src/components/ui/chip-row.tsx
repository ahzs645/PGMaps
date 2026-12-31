import { ChevronDown, ChevronUp } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { useScrollEdges } from '@/hooks/useScrollEdges'
import { cn } from '@/lib/utils'
import { Button } from './button'
import { useHorizontalWheel } from './horizontal-scroll'

const FADE = '1.5rem'

/**
 * Chips on one row that scrolls sideways, fading where there is more, with a button that opens them out over as many
 * rows as they take. The button is there only when they do not fit.
 */
export function ChipRow({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  const strip = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const { previous, next } = useScrollEdges(strip)
  useHorizontalWheel(strip)
  const fade =
    previous || next
      ? `linear-gradient(to right, transparent, #000 ${previous ? FADE : '0px'}, #000 calc(100% - ${next ? FADE : '0px'}), transparent)`
      : undefined
  return (
    <div className={cn('flex min-w-0 items-start gap-1', className)}>
      <div
        ref={strip}
        role="group"
        aria-label={label}
        // Room for the focus ring, which the scroller would cut off.
        className={cn('-m-1 flex min-w-0 flex-1 gap-1.5 p-1', open ? 'flex-wrap' : 'overflow-x-auto [&>*]:shrink-0')}
        style={{ maskImage: fade, WebkitMaskImage: fade }}
      >
        {children}
      </div>
      {(open || previous || next) && (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-expanded={open}
          aria-label={open ? `${label}: show on one row` : `${label}: show all`}
          title={open ? 'Show on one row' : 'Show all'}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
        </Button>
      )}
    </div>
  )
}
