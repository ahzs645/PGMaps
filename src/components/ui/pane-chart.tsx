import { useRef, useState, type ReactNode } from 'react'
import { useElementSize } from '@/hooks/useElementSize'
import { usePaneResizing } from './pane-resize'

/**
 * Keep a width-sensitive chart mounted at its original width while a pane grip moves.
 * Only the preview scales during the drag. Releasing the grip lets the chart measure
 * its final width once, without losing its brush or rebuilding every bar on every move.
 */
export function PaneChart({ children }: { children: ReactNode }) {
  const container = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(container)
  const resizing = usePaneResizing()
  const [dragWidth, setDragWidth] = useState(0)
  if (resizing && !dragWidth && width > 0) setDragWidth(width)
  if (!resizing && dragWidth) setDragWidth(0)

  return (
    <div ref={container} className="min-w-0 overflow-clip">
      <div
        className="origin-left"
        style={dragWidth ? { width: dragWidth, transform: `scaleX(${width / dragWidth})` } : undefined}
      >
        {children}
      </div>
    </div>
  )
}
