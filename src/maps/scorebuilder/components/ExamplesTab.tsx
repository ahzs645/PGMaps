import { Check } from 'lucide-react'
import { useState } from 'react'
import { SearchInput } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { cn } from '@/lib/utils'
import { exampleGroups } from '../lib/recipeCatalogue'

interface ExamplesTabProps {
  activeExampleKey: string | null
  onApplyExample: (key: string) => void
}

export function ExamplesTab({ activeExampleKey, onApplyExample }: ExamplesTabProps) {
  const [query, setQuery] = useState('')
  const groups = exampleGroups(query)
  const count = groups.reduce((total, group) => total + group.items.length, 0)
  return (
    <div className="px-4 pb-4 sm:px-6" data-score-builder-section="examples">
      <div className="sticky top-0 z-10 flex items-center gap-3 bg-background py-3">
        <div className="min-w-0 flex-1">
          <SearchInput
            icon
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
            placeholder="Search examples"
            aria-label="Search examples"
            className="min-w-0"
          />
        </div>
        <span role="status" className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {count}
          <span className="sr-only"> examples</span>
        </span>
      </div>
      {!groups.length && <EmptyHint>No examples found. Try a topic like parks or a boundary like CT.</EmptyHint>}
      {groups.map(({ boundary, items }) => (
        <section key={boundary} className="mb-4 last:mb-0">
          <h3 className="mb-2 text-xs font-semibold text-muted-foreground">{boundary}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {items.map(({ example, sources }) => {
              const active = activeExampleKey === example.key
              return (
                <button
                  type="button"
                  key={example.key}
                  data-example-key={example.key}
                  aria-current={active || undefined}
                  onClick={() => onApplyExample(example.key)}
                  className={cn(
                    'flex min-w-0 flex-col gap-1 rounded-lg border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                    active ? 'border-primary bg-accent' : 'border-border hover:bg-accent',
                  )}
                >
                  <span className="flex w-full items-start justify-between gap-2 text-sm font-semibold text-foreground">
                    {example.label}
                    {active && <Check aria-hidden className="h-4 w-4 shrink-0 text-primary" />}
                  </span>
                  <span className="text-xs leading-relaxed text-foreground">{example.question}</span>
                  <span className="mt-auto pt-1 text-xs text-muted-foreground">{sources.join(' · ')}</span>
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
