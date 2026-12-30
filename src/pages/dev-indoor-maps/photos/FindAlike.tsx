/** Looks for the place of the open photo in this browser, by comparing it with those that have one, and shows what was found. */
import type { ReactNode } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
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
          {alike.map((one) => (
            <AlikeRow key={one.photo.id} alike={one} trying={trying} busy={busy} onUse={() => onUse(one)} />
          ))}
        </ul>
      )}
    </SidebarSection>
  )
}

function AlikeRow({
  alike: { photo, shared },
  trying,
  busy,
  onUse,
}: {
  alike: Alike
  trying?: string
  busy: boolean
  onUse: () => void
}) {
  return (
    <li className="flex items-center justify-between gap-2 text-xs">
      <span className="min-w-0">
        <span className="line-clamp-2">{photo.title ?? photo.name}</span>
        <span className="text-muted-foreground">
          {shared} points in both{photo.level && ' · ' + levelName(photo.level)}
        </span>
      </span>
      <Button size="xs" variant="outline" disabled={busy || !!trying} onClick={onUse}>
        {trying === photo.id ? 'Working…' : 'Use its place'}
      </Button>
    </li>
  )
}
