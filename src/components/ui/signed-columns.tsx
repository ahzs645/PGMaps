import { cn } from '@/lib/utils'

export interface SignedColumn {
  /** Its place on the axis, such as a year. */
  id: number
  /** `null` draws nothing: not known, which is never zero. */
  value: number | null
  /** Drawn paler: a value to read with care. The caller says why. */
  faint?: boolean
  /** A level to compare with, drawn as a line across the column where it differs from the value. */
  reference?: number | null
}

/**
 * Columns either side of a zero line, for how far over or under a target something is. Charts that share a
 * `limit` share a scale. The value of the marked column is written beside the chart by whoever uses it.
 * Pressing a column picks it, for the pointer only: give the keyboard the same choice elsewhere, such as
 * the slider that plays the years.
 */
export function SignedColumns({
  columns,
  limit,
  color,
  marked,
  onPick,
  label,
  axis = false,
  oneSided = false,
  className,
}: {
  columns: readonly SignedColumn[]
  /** The scale runs from minus this to plus this. A column past it stops at the edge with its value written on it. */
  limit: number
  color: string
  marked: number
  onPick: (id: number) => void
  /** What the chart shows, for people who cannot see it. */
  label: string
  /** Writes the column ids along the bottom. */
  axis?: boolean
  /** For amounts, which are never below zero: the zero line is the bottom edge. */
  oneSided?: boolean
  className?: string
}) {
  // Every column is named only where there is room for it.
  const step = Math.ceil(columns.length / 6)
  const span = oneSided ? 100 : 50
  const share = (value: number) => (Math.min(Math.abs(value), limit) / limit) * span
  return (
    <div role="img" aria-label={label} className={cn('grid grid-cols-[2rem_minmax(0,1fr)] gap-x-1.5', className)}>
      <div aria-hidden className="relative text-right text-2xs tabular-nums text-muted-foreground">
        <span className="absolute right-0 top-0 -translate-y-1/2">
          {oneSided ? '' : '+'}
          {limit.toLocaleString()}
        </span>
        {!oneSided && <span className="absolute right-0 top-1/2 -translate-y-1/2">0</span>}
        <span className="absolute bottom-0 right-0 translate-y-1/2">{oneSided ? 0 : `−${limit}`}</span>
      </div>
      <div className="relative flex min-h-16 border-y border-border/60">
        {columns.map(({ id, value, faint, reference }) => (
          <span
            key={id}
            className={cn('relative flex-1 cursor-pointer', id === marked ? 'bg-muted' : 'hover:bg-muted/50')}
            onClick={() => onPick(id)}
          >
            {value !== null && (
              <span
                className={cn(
                  'absolute inset-x-[18%]',
                  oneSided ? 'bottom-0 rounded-t-sm' : value < 0 ? 'top-1/2 rounded-b-sm' : 'bottom-1/2 rounded-t-sm',
                )}
                style={{
                  height: `${share(value)}%`,
                  minHeight: oneSided && !value ? 0 : 2,
                  backgroundColor: color,
                  opacity: faint ? 0.4 : 1,
                }}
              />
            )}
            {value !== null && Math.abs(value) > limit && (
              <span
                aria-hidden
                className={cn(
                  'absolute inset-x-0 text-center text-2xs tabular-nums text-foreground',
                  value < 0 ? 'bottom-0' : 'top-0',
                )}
              >
                {value < 0 ? '−' : oneSided ? '' : '+'}
                {Math.round(Math.abs(value)).toLocaleString()}
              </span>
            )}
            {reference != null && Math.abs(reference - (value ?? 0)) >= limit / 200 && (
              <span
                className="absolute inset-x-[8%] h-0.5 translate-y-1/2 bg-foreground"
                style={{ bottom: `${(oneSided ? 0 : 50) + Math.sign(reference) * share(reference)}%` }}
              />
            )}
          </span>
        ))}
        <span
          aria-hidden
          className={cn(
            'pointer-events-none absolute inset-x-0 h-px bg-foreground/60',
            oneSided ? 'bottom-0' : 'top-1/2 -translate-y-1/2',
          )}
        />
      </div>
      {axis && (
        <div aria-hidden className="col-start-2 flex pt-1.5 text-2xs tabular-nums text-muted-foreground">
          {columns.map(({ id }, i) => (
            <span
              key={id}
              className={cn(
                'flex w-0 flex-1 cursor-pointer justify-center',
                id === marked && 'font-semibold text-foreground',
              )}
              onClick={() => onPick(id)}
            >
              {(i % step === 0 || id === marked) &&
              (step === 1 || (columns[i + 1]?.id !== marked && columns[i - 1]?.id !== marked))
                ? id
                : ''}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
