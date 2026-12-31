/** Pictures of an option, from the package or the web: a strip on a card, one picture, or one large with the rest below. */
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { TripPhoto } from '@/lib/tripOptions/model'
import { cn } from '@/lib/utils'
import { ExternalLinks } from './shared'

export interface Photos {
  load: (paths: string[]) => void
  urlOf: (src: string) => string | undefined
}

function useReady({ load, urlOf }: Photos, list: TripPhoto[] | undefined, most: number) {
  const wanted = useMemo(() => (list ?? []).slice(0, most), [list, most])
  useEffect(() => {
    if (wanted.length) load(wanted.map(({ src }) => src))
  }, [wanted, load])
  return wanted.flatMap((photo) => {
    const url = urlOf(photo.src)
    return url ? [{ ...photo, url }] : []
  })
}

const image = { loading: 'lazy', referrerPolicy: 'no-referrer' } as const

export function PhotoStrip({ photos, list }: { photos: Photos; list?: TripPhoto[] }) {
  const ready = useReady(photos, list, 8)
  if (!ready.length) return null
  return (
    <div className="flex snap-x gap-0.5 overflow-x-auto" tabIndex={0} role="group" aria-label="Photos">
      {ready.map(({ src, title, credit, url }) => (
        <img
          key={src}
          src={url}
          alt={title}
          title={[title, credit].filter(Boolean).join(' · ')}
          {...image}
          className={cn('h-32 shrink-0 snap-start object-cover', ready.length > 1 ? 'w-44' : 'w-full')}
        />
      ))}
    </div>
  )
}

/** One picture beside words that already name the place. Whoever lists several of these loads them together. */
export function Thumb({ photos, photo, className }: { photos: Photos; photo?: TripPhoto; className?: string }) {
  const url = photo && photos.urlOf(photo.src)
  return url ? (
    <img src={url} alt="" {...image} className={cn('size-20 shrink-0 rounded-md object-cover', className)} />
  ) : (
    <span
      className={cn(
        'flex size-20 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground',
        className,
      )}
    >
      <ImageOff className="size-4" aria-hidden />
    </span>
  )
}

/** `className` sets the height of the large picture where it shares the window with more than words. */
export function PhotoStage({ photos, list, className }: { photos: Photos; list?: TripPhoto[]; className?: string }) {
  const ready = useReady(photos, list, 30)
  const [at, setAt] = useState(0)
  const shown = ready[Math.min(at, ready.length - 1)]
  if (!shown) return null
  const index = ready.indexOf(shown)
  const step = (by: number) => setAt((index + by + ready.length) % ready.length)
  return (
    <div className="space-y-2" role="group" aria-label="Photos">
      <div className="relative">
        <img
          src={shown.url}
          alt={shown.title}
          referrerPolicy="no-referrer"
          className={cn('w-full rounded-lg bg-muted object-cover', className ?? 'h-56 sm:h-80')}
        />
        {ready.length > 1 && (
          <>
            <Button
              size="icon-sm"
              variant="secondary"
              className="absolute top-1/2 left-2 -translate-y-1/2"
              aria-label="Photo before"
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              size="icon-sm"
              variant="secondary"
              className="absolute top-1/2 right-2 -translate-y-1/2"
              aria-label="Next photo"
              onClick={() => step(1)}
            >
              <ChevronRight />
            </Button>
          </>
        )}
      </div>
      <p className="flex flex-wrap justify-between gap-x-3 text-xs" aria-live="polite">
        <span>
          {shown.title}
          {ready.length > 1 && (
            <span className="text-muted-foreground">
              {' '}
              · {index + 1} of {ready.length}
            </span>
          )}
        </span>
        {shown.source ? (
          <ExternalLinks links={[{ title: shown.credit ?? 'Source', url: shown.source }]} />
        ) : (
          <span className="text-muted-foreground">{shown.credit}</span>
        )}
      </p>
      {ready.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto p-0.5">
          {ready.map(({ src, title, url }, i) => (
            <button
              key={src}
              type="button"
              aria-label={title}
              aria-current={i === index}
              className={cn(
                'shrink-0 rounded-sm',
                i === index ? 'ring-2 ring-primary' : 'opacity-70 hover:opacity-100',
              )}
              onClick={() => setAt(i)}
            >
              <img src={url} alt="" {...image} className="h-12 w-16 rounded-sm object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
