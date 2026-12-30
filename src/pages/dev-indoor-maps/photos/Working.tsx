/** Lies over a picture while something is worked out for it: what, how far it is, and the way to stop it. */
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function Working({
  title,
  detail,
  share,
  picture,
  onStop,
}: {
  title: string
  /** One line on what it does now. */
  detail?: string
  /** From 0 to 1. Left out where nobody can tell. */
  share?: number
  /** The photo it is at. */
  picture?: string
  onStop?: () => void
}) {
  const percent = share === undefined ? undefined : Math.round(share * 100)
  return (
    <div
      data-testid="working"
      className="absolute inset-0 z-20 flex cursor-progress items-center justify-center rounded-md bg-background/60 p-3 backdrop-blur-[2px]"
    >
      <div className="flex w-full max-w-sm cursor-default items-center gap-3 rounded-lg border bg-background p-3 text-foreground shadow-lg">
        {picture ? (
          <img src={picture} alt="" className="h-16 w-20 shrink-0 rounded bg-muted object-cover" />
        ) : (
          <LoaderCircle aria-hidden className="size-6 shrink-0 text-primary motion-safe:animate-spin" />
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p role="status" className="min-w-0 truncate text-sm font-medium">
              {title}
            </p>
            {percent !== undefined && <span className="shrink-0 text-sm tabular-nums">{percent}%</span>}
          </div>
          {percent !== undefined && (
            <div
              role="progressbar"
              aria-label={title}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${Math.max(2, percent)}%` }}
              />
            </div>
          )}
          <div className="flex items-end justify-between gap-2">
            <p className="min-w-0 text-xs text-muted-foreground">{detail}</p>
            {onStop && (
              <Button size="xs" variant="outline" className="shrink-0" onClick={onStop}>
                Stop
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
