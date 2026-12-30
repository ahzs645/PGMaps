/** Looks for the place of the open photo in this browser, by comparing it with those that have one, and shows what was found. */
import type { ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { cn } from '@/lib/utils'
import type { Alike } from './alike'
import { levelName } from './library'

export function FindAlike({
  alike,
  looking,
  doing = 'Comparing…',
  placed,
  trying,
  busy,
  onLook,
  onStop,
  onUse,
  onCompare,
  urls,
  children,
}: {
  /** Photos found that show the same things. None before it was looked for. */
  alike?: readonly Alike[]
  /** How far the search has come, from 0 to 1. */
  looking?: number
  doing?: string
  /** How many photos it can be compared with. */
  placed: number
  /** The photo alike whose camera is being worked out. */
  trying?: string
  busy: boolean
  onLook: () => void
  onStop: () => void
  onUse: (alike: Alike) => void
  /** Shows the points that the open photo and one of these share. */
  onCompare?: (id: string) => void
  /** Each photo's small picture. */
  urls: ReadonlyMap<string, string>
  /** What else there is to say or do. */
  children?: ReactNode
}) {
  return (
    <SidebarSection title="Find it by photos alike" icon={Sparkles} className="space-y-2">
      {looking !== undefined ? (
        <div className="flex items-center justify-between gap-2">
          <p role="status" className="text-xs">
            {doing} {Math.round(looking * 100)}%
          </p>
          <Button size="xs" variant="outline" onClick={onStop}>
            Stop
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" disabled={busy || !placed} onClick={onLook}>
          Compare with {placed} placed {placed === 1 ? 'photo' : 'photos'}
        </Button>
      )}
      {alike && !alike.length && <p className="text-xs">No photo here shows the same things.</p>}
      {children}
      {!!alike?.length && (
        <ul className="space-y-2">
          {alike.map((one, i) => (
            <AlikeRow
              key={one.photo.id}
              alike={one}
              rank={i + 1}
              best={alike[0].strength}
              url={urls.get(one.photo.id)}
              trying={trying}
              busy={busy}
              onUse={() => onUse(one)}
              onCompare={onCompare && (() => onCompare(one.photo.id))}
            />
          ))}
        </ul>
      )}
    </SidebarSection>
  )
}

/** One of those found, the likeliest first: its picture, and how much the two share beside the best of them. */
function AlikeRow({
  alike: { photo, shared, strength },
  rank,
  best,
  url,
  trying,
  busy,
  onUse,
  onCompare,
}: {
  alike: Alike
  rank: number
  best: number
  url?: string
  trying?: string
  busy: boolean
  onUse: () => void
  onCompare?: () => void
}) {
  const name = photo.title ?? photo.name
  const picture = (
    <>
      {url && <img src={url} alt="" loading="lazy" className="size-full object-cover" />}
      <span className="absolute left-0 top-0 rounded-br bg-background/85 px-1 text-2xs tabular-nums text-foreground">
        {rank}
      </span>
    </>
  )
  const frame = 'relative h-16 w-20 shrink-0 overflow-hidden rounded bg-muted'
  return (
    <li className="flex gap-2 text-xs">
      {onCompare ? (
        <button
          type="button"
          aria-label={`See the points in both, with ${name}`}
          className={cn(
            frame,
            'hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
          onClick={onCompare}
        >
          {picture}
        </button>
      ) : (
        <span className={frame}>{picture}</span>
      )}
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block truncate">{name}</span>
        <span className="block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${Math.max(4, (strength / best) * 100)}%` }}
          />
        </span>
        <span className="flex flex-wrap items-center justify-between gap-1">
          <span className="text-muted-foreground">
            {shared} points{photo.level && ' · ' + levelName(photo.level)}
          </span>
          <span className="flex gap-1">
            {onCompare && (
              <Button size="xs" variant="ghost" onClick={onCompare}>
                See points
              </Button>
            )}
            <Button size="xs" variant="outline" disabled={busy || !!trying} onClick={onUse}>
              {trying === photo.id ? 'Working…' : 'Use its place'}
            </Button>
          </span>
        </span>
      </span>
    </li>
  )
}
