import type { ReactNode } from 'react'

/** Give titles their own rows so long field names wrap outside the tick labels. */
export function ChartAxisTitles({
  y,
  right,
  x,
  children,
}: {
  y?: string
  right?: string
  x?: string
  children: ReactNode
}) {
  return (
    <div className="min-w-0">
      {(y || right) && (
        <div className="mb-1 flex justify-between gap-3 text-xs font-medium text-muted-foreground [overflow-wrap:anywhere]">
          <span>{y}</span>
          {right && <span className="text-right">{right}</span>}
        </div>
      )}
      {children}
      {x && <div className="mt-1 text-center text-xs text-muted-foreground [overflow-wrap:anywhere]">{x}</div>}
    </div>
  )
}
