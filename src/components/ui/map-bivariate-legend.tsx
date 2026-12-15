import { cn } from '@/lib/utils'

/**
 * The key of a two-variable (bivariate) map: a square grid of the layer's own palette,
 * the second variable rising upwards and the first to the right. `palette[y][x]` is the
 * colour for the y-th class of the second variable and the x-th of the first, lowest
 * first, as `getBivariateColor` (`src/maps/scorebuilder/lib/correlationColors.ts`) reads it.
 */
export function MapBivariateLegend({
  palette,
  xLabel,
  yLabel,
  className,
}: {
  palette: readonly (readonly string[])[]
  /** The first variable, which rises to the right. */
  xLabel: string
  /** The second variable, which rises upwards. */
  yLabel: string
  className?: string
}) {
  const size = palette.length
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div
        role="img"
        aria-label={`Two-variable key: ${yLabel} rises upwards, ${xLabel} to the right`}
        className="grid h-12 w-12 shrink-0 overflow-hidden rounded border border-border"
        style={{ gridTemplateColumns: `repeat(${size}, 1fr)`, gridTemplateRows: `repeat(${size}, 1fr)` }}
      >
        {palette
          .slice()
          .reverse()
          .flatMap((row, rowIdx) =>
            row.map((color, colIdx) => <div key={`${rowIdx}-${colIdx}`} style={{ backgroundColor: color }} />),
          )}
      </div>
      <div className="text-xs leading-tight text-muted-foreground">
        <div>Up = higher {yLabel}</div>
        <div className="mt-1">Right = higher {xLabel}</div>
      </div>
    </div>
  )
}
