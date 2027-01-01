import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Boxes, CalendarDays, ChartNoAxesCombined, Grid2X2, Layers3, Scan, Trees } from 'lucide-react'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { SearchInput } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/form-field'
import { ResultRow } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import type { Cloud } from './cloud'
import { SELECT } from './DisplayControls'
import { searchViews, viewChoices, viewGroups, type ViewChoice, type ViewGroup } from './viewChoices'

const icons = {
  Explore: Scan,
  'Compare dates': CalendarDays,
  'Point attributes': ChartNoAxesCombined,
  'Prediction layers': Trees,
  'Grids and surfaces': Layers3,
  'Structural metrics': Grid2X2,
  'Local products and examples': Boxes,
}

interface Props {
  initial?: string
  cloud: Cloud
  plots: readonly string[]
  choose: (entry: ViewChoice) => void
  onClose: () => void
}

export function ViewFinder({ initial = '', cloud, plots, choose, onClose }: Props) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!window.matchMedia?.('(pointer: fine)').matches) return
    // Let the shared dialog record its trigger before moving keyboard focus.
    const frame = requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [])
  const [search, setSearch] = useState(initial)
  const [group, setGroup] = useState<ViewGroup | ''>('')
  const options = useMemo(() => viewChoices(cloud, plots), [cloud, plots])
  const results = searchViews(group ? options.filter((v) => v.group === group) : options, search)
  return (
    <PanelDialog
      title="Find a visualization"
      size="lg"
      subtitle={cloud.label + (cloud.detailTile ? ' · Tile ' + cloud.detailTile : '')}
      onClose={onClose}
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-[2_1_205px]">
            <SearchInput
              ref={input}
              icon
              aria-label="Search views and measurements"
              placeholder="Search visualizations"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onClear={() => setSearch('')}
              className="h-9"
            />
          </div>
          <StyledSelect
            aria-label="Visualization group"
            className={SELECT + ' h-9 flex-[1_1_150px]'}
            value={group}
            onChange={(e) => setGroup(e.target.value as ViewGroup | '')}
          >
            <option value="">All groups</option>
            {viewGroups
              .filter((g) => options.some((v) => v.group === g))
              .map((g) => (
                <option key={g}>{g}</option>
              ))}
          </StyledSelect>
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span role="status">
            {results.length} of {options.length} choices
          </span>
          {(search || group) && (
            <TextButton
              onClick={() => {
                setSearch('')
                setGroup('')
              }}
            >
              Clear filters
            </TextButton>
          )}
        </div>
      }
      bodyClassName="min-h-0 space-y-4"
    >
      <div key={group + '-' + search} className="space-y-5">
        {!results.length && (
          <p className="py-6 text-sm text-muted-foreground">
            No matching views for this plot. Try a different search or switch plots.
          </p>
        )}
        {viewGroups.map((g) => {
          const matches = results.filter((entry) => entry.group === g)
          const Icon = icons[g]
          if (!matches.length) return null
          return (
            <section key={g} aria-label={g}>
              <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Icon className="size-4 text-teal-700 dark:text-teal-300" aria-hidden />
                {g}
              </h3>
              <div className="grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
                {matches.map((entry) => (
                  <ResultRow
                    key={entry.label + '-' + (entry.model ?? '')}
                    accent="teal"
                    aria-pressed={undefined}
                    aria-label={entry.label + ' · ' + entry.description}
                    title={entry.label}
                    subtitle={entry.description}
                    trailing={<ArrowUpRight aria-hidden className="size-4 text-muted-foreground" />}
                    className="min-w-0 items-center rounded-md border px-3 py-2.5 [&_.truncate]:whitespace-normal [&_.truncate]:break-words"
                    onClick={() => choose(entry)}
                  />
                ))}
              </div>
            </section>
          )
        })}
      </div>
    </PanelDialog>
  )
}
