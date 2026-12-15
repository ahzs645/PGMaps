import { useState } from 'react'
import { Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { MapChoice } from '@/pages/mini-apps/library'

export function DefaultMapButton({
  choice,
  title,
  selected,
  compact = false,
}: {
  choice: MapChoice
  title: string
  selected: boolean
  compact?: boolean
}) {
  const [error, setError] = useState(false)
  const label = selected ? 'Clear default' : 'Make default'
  return (
    <div className="relative">
      <Button
        variant="ghost"
        size={compact ? 'icon' : 'sm'}
        aria-pressed={selected}
        aria-label={label + ' — ' + title}
        title={label + ' — ' + title}
        className={cn('text-muted-foreground', selected && 'text-primary')}
        onClick={async () => {
          setError(false)
          try {
            const { chooseDefault } = await import('@/pages/mini-apps/library')
            await chooseDefault(selected ? undefined : choice)
          } catch {
            setError(true)
          }
        }}
      >
        <Star aria-hidden className={selected ? 'fill-current' : undefined} />
        {!compact && <span className="hidden sm:inline">{label}</span>}
      </Button>
      {error && (
        <span
          role="alert"
          className="absolute right-0 top-full z-10 w-40 rounded-md bg-background p-2 text-xs text-danger shadow"
        >
          Could not save this preference.
        </span>
      )}
    </div>
  )
}
