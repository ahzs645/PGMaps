import { useEffect, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type RecordEntry = {
  id: string
  title: ReactNode
  value?: ReactNode
  meta: ReactNode
  detail?: ReactNode
  icon: ReactNode
  status?: 'warning' | 'pending'
}

/** A linked list of events. Selecting an event exposes its detail and updates the host's selection. */
export function RecordTimeline({
  entries,
  selected,
  onSelect,
  label,
}: {
  entries: RecordEntry[]
  selected: string
  onSelect: (id: string) => void
  label: string
}) {
  const list = useRef<HTMLOListElement>(null)
  const previous = useRef(selected)
  useEffect(() => {
    if (previous.current !== selected) {
      previous.current = selected
      list.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' })
    }
  }, [selected])
  return (
    <ol ref={list} aria-label={label} className="space-y-1">
      {entries.map((entry, i) => {
        const active = selected === entry.id
        return (
          <li key={entry.id} className="relative">
            {i < entries.length - 1 && (
              <span
                aria-hidden
                className="pointer-events-none absolute bottom-[-1rem] left-6 top-6 border-l-2 border-border"
              />
            )}
            <button
              type="button"
              className={cn(
                'relative flex w-full gap-3 rounded-lg border border-transparent px-2 py-1 text-left transition-colors hover:bg-muted/70',
                active && 'border-border bg-muted/60',
              )}
              onClick={() => onSelect(entry.id)}
              aria-expanded={entry.detail ? active : undefined}
              aria-current={active ? 'step' : undefined}
            >
              <span
                className={cn(
                  'flex size-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-white ring-4 ring-card [&_svg]:size-4',
                  entry.status === 'warning' && 'bg-amber-700',
                  entry.status === 'pending' && 'bg-blue-600',
                )}
              >
                {entry.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-semibold">
                  <span>{entry.title}</span>
                  <span className="tabular-nums">{entry.value}</span>
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{entry.meta}</span>
                {active && entry.detail && <span className="mt-1.5 block text-xs leading-5">{entry.detail}</span>}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
