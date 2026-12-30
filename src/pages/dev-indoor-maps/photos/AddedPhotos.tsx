/** What becomes of the photos that were just added: how far their reading is, and how many found a place. */
import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import type { AlikeSearch } from './useAlikeSearch'
import type { Adding } from './useAdding'
import type { PhotoLibrary } from './usePhotoLibrary'

function Line({ share, children, onStop }: { share?: number; children: ReactNode; onStop?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0 flex-1 space-y-1">
        <p role="status" className="text-xs">
          {children}
        </p>
        {share !== undefined && (
          <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, share * 100)}%` }} />
          </div>
        )}
      </div>
      {onStop && (
        <Button size="xs" variant="outline" onClick={onStop}>
          Stop
        </Button>
      )}
    </div>
  )
}

export function AddedPhotos({
  library,
  adding,
  search,
  className,
  onLookOver,
}: {
  library: PhotoLibrary
  adding: Adding
  search: AlikeSearch
  className?: string
  /** Goes to those that were placed by themselves. */
  onLookOver: () => void
}) {
  const { reading, stop } = library
  const { arrived, lookingUp } = adding
  if (!reading && !lookingUp && !arrived) return null
  return (
    <div className={cn('space-y-2', className)}>
      {reading && (
        <Line
          share={reading.of ? reading.done / reading.of : undefined}
          onStop={reading.doing === 'Saving' ? undefined : stop}
        >
          {reading.of
            ? `${reading.doing} ${reading.done.toLocaleString()} of ${reading.of.toLocaleString()}…`
            : `${reading.doing} files…`}
        </Line>
      )}
      {lookingUp && (
        <Line share={search.looking} onStop={search.stop}>
          Looking for where the new photos were taken… {Math.round((search.looking ?? 0) * 100)}%
        </Line>
      )}
      {arrived && (
        <div className="flex items-center gap-2 text-xs">
          <p role="status">
            {arrived.placed} placed by themselves, {arrived.left} still to place.{' '}
            <TextButton onClick={onLookOver}>Look them over</TextButton>
          </p>
          {!lookingUp && (
            <Button size="icon-xs" variant="ghost" aria-label="Close this line" onClick={adding.forgetArrived}>
              <X />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
