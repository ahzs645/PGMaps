import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useHorizontalWheel } from '@/components/ui/horizontal-scroll'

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
  const [left, showLeft] = useState(false)
  const [right, showRight] = useState(false)
  useEffect(() => {
    const el = strip.current
    if (!el) return
    const measure = () => {
      showLeft(el.scrollLeft > 2)
      showRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    if (el.firstElementChild) observer.observe(el.firstElementChild)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      el.removeEventListener('scroll', measure)
      observer.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!hidden)
      strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [selected, hidden])
  return (
    <nav className="ws-rail" aria-label={label} hidden={hidden} data-expanded={expanded}>
      <div ref={strip} className="ws-toolstrip">
        {children}
      </div>
      {left && (
        <span className="ws-rail-edge ws-rail-left" aria-hidden="true">
          <ChevronLeft size={16} />
        </span>
      )}
      {right && (
        <span className="ws-rail-edge ws-rail-right" aria-hidden="true">
          <ChevronRight size={16} />
        </span>
      )}
    </nav>
  )
}
