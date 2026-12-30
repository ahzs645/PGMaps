import { useEffect, useRef, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useHorizontalWheel } from '@/components/ui/horizontal-scroll'
import { useScrollEdges } from '@/hooks/useScrollEdges'

type Props = {
  label: string
  hidden: boolean
  expanded: boolean
  selected: string
  children: ReactNode
}

/** Mirror the PGMaps navbar's edge hints. The strip can grow or shrink by
 * one tab as radar is added or removed, even when the viewport stays still. */
export function ToolRail({ label, hidden, expanded, selected, children }: Props) {
  const strip = useRef<HTMLDivElement>(null)
  useHorizontalWheel(strip)
  const { previous, next } = useScrollEdges(strip)
  useEffect(() => {
    if (!hidden)
      strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [selected, hidden])
  return (
    <nav className="ws-rail" aria-label={label} hidden={hidden} data-expanded={expanded}>
      <div ref={strip} className="ws-toolstrip">
        {children}
      </div>
      {previous && (
        <span className="ws-rail-edge ws-rail-left" aria-hidden="true">
          <ChevronLeft size={16} />
        </span>
      )}
      {next && (
        <span className="ws-rail-edge ws-rail-right" aria-hidden="true">
          <ChevronRight size={16} />
        </span>
      )}
    </nav>
  )
}
