import { ArrowLeft, LoaderCircle, MountainSnow } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { RideProgress } from './rideEngines'

/** Stays usable from a direct link, before the game's map button exists. */
export function RideLoading({
  hill,
  message,
  files,
  picture = null,
  onClose,
}: {
  hill: string
  message: string
  files?: RideProgress
  /** The map's last view, behind the message, when the ride was opened from a place on it. */
  picture?: string | null
  onClose: () => void
}) {
  return (
    <div
      className="absolute inset-0 z-10 grid place-items-center overflow-hidden bg-background text-foreground"
      data-testid="ski-ride-loading"
    >
      {picture && <img src={picture} alt="" className="absolute inset-0 size-full object-cover" />}
      <svg
        className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 w-full text-primary"
        viewBox="0 0 1000 220"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          fill="currentColor"
          opacity=".045"
          d="M0 12 60 58 91 49 156 99 227 75 311 137 365 116 486 171 635 87 663 96 765 31 818 70 876 44 907 52 1000 0V220H0Z"
        />
        <path
          fill="currentColor"
          opacity=".06"
          d="M0 104 71 69 184 142 243 132 341 150 492 202 672 141 710 149 827 101 877 112 956 67 1000 87V220H0Z"
        />
      </svg>
      <Button className="absolute left-3 top-3" size="sm" variant="outline" onClick={onClose}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to map
      </Button>
      <div
        className={cn(
          'relative flex max-w-full flex-col items-center gap-3 px-5 text-center',
          picture && 'rounded-lg border border-border bg-background/90 py-4 shadow-sm',
        )}
      >
        <MountainSnow className="size-10 text-primary" strokeWidth={1.5} aria-hidden="true" />
        <h2 className="text-xl font-semibold tracking-tight">{hill}</h2>
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          {message}
        </div>
        <div className="flex h-4 w-56 items-center gap-3">
          {files && (
            <>
              <progress
                className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full accent-primary"
                aria-label="Forest models loaded"
                max={files.total}
                value={files.done}
              />
              <span className="text-xs tabular-nums text-muted-foreground">
                {files.done} / {files.total}
              </span>
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Tap <strong className="[@media(pointer:coarse)]:hidden">Space</strong>
          <strong className="hidden [@media(pointer:coarse)]:inline">Jump</strong> to hop. Hold and release for more
          height.
        </p>
      </div>
    </div>
  )
}
