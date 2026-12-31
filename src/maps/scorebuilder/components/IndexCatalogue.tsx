import { Check } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { FilterChipGroup, SearchInput } from '@/components/ui/map-panels'
import { EmptyHint } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import {
  INDEX_BASES,
  INDEX_THEMES,
  groupIndexEntries,
  type IndexBasis,
  type IndexCoverage,
  type IndexEntry,
  type IndexThemeId,
  type IndexVariant,
} from '../lib/indexCatalogue'

const BASIS_TONES: Record<IndexBasis, BadgeTone> = {
  published: 'success',
  derived: 'info',
  rebuilt: 'info',
  adapted: 'warning',
  local: 'neutral',
}

const COVERAGE_LABELS: Record<IndexCoverage, string> = { pg: 'Prince George', bc: 'B.C.' }
const COVERAGE_OPTIONS = [
  { value: 'all', label: 'All areas' },
  { value: 'pg', label: 'Prince George' },
  { value: 'bc', label: 'B.C.' },
] as const

export interface IndexFilterState {
  query: string
  theme: IndexThemeId | null
  coverage: IndexCoverage | null
}

export const EMPTY_INDEX_FILTER: IndexFilterState = { query: '', theme: null, coverage: null }

/** Search, topic and coverage, for the Labs page and the Index Lab's Recipes alike. */
export function IndexCatalogueFilters({
  value,
  onChange,
  count,
  themes = INDEX_THEMES,
  className,
}: {
  value: IndexFilterState
  onChange: (next: IndexFilterState) => void
  count: number
  themes?: ReadonlyArray<(typeof INDEX_THEMES)[number]>
  className?: string
}) {
  return (
    <div className={cn('space-y-3', className)} data-index-filters="true">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[14rem] flex-1">
          <SearchInput
            icon
            value={value.query}
            onChange={(event) => onChange({ ...value, query: event.target.value })}
            onClear={() => onChange({ ...value, query: '' })}
            placeholder="Search indices"
            aria-label="Search indices"
          />
        </div>
        <SegmentedControl
          label="Coverage"
          size="sm"
          fullWidth={false}
          value={value.coverage ?? 'all'}
          onChange={(next) => onChange({ ...value, coverage: next === 'all' ? null : next })}
          options={COVERAGE_OPTIONS}
        />
        <span role="status" className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {count} {count === 1 ? 'index' : 'indices'}
        </span>
      </div>
      <FilterChipGroup
        variant="filled"
        items={themes.map((theme) => ({ value: theme.id, label: theme.label }))}
        selectedValues={value.theme ? [value.theme] : []}
        onToggle={(theme) => onChange({ ...value, theme: value.theme === theme ? null : theme })}
        selectedClassName="border-primary bg-primary/10"
      />
    </div>
  )
}

interface IndexCatalogueProps {
  entries: readonly IndexEntry[]
  /** Given: a choice is handed back here. Left out: every choice is a link. */
  onChoose?: (variant: IndexVariant) => void
  /** Keys of the preset and example on the map, to mark the entry they belong to. */
  activeKeys?: readonly string[]
  /** What to say about a study area in place of its name. */
  areaNote?: (variant: IndexVariant) => string | null
  empty?: ReactNode
}

/** The indices as cards under their topics. */
export function IndexCatalogue({ entries, onChoose, activeKeys = [], areaNote, empty }: IndexCatalogueProps) {
  const groups = groupIndexEntries(entries)
  if (groups.length === 0)
    return <EmptyHint>{empty ?? 'No indices match. Try a topic like heat, or an area like tract.'}</EmptyHint>
  return (
    <div className="space-y-6" data-index-catalogue="true">
      {groups.map(({ theme, entries: themed }) => (
        <section key={theme.id} aria-labelledby={`index-theme-${theme.id}`}>
          <h3 id={`index-theme-${theme.id}`} className="mb-2 text-sm font-semibold text-foreground">
            {theme.label} <span className="font-normal tabular-nums text-muted-foreground">{themed.length}</span>
          </h3>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[repeat(auto-fill,minmax(20rem,1fr))]">
            {themed.map((entry) => (
              <IndexCard
                key={entry.id}
                entry={entry}
                active={entry.recipeKeys.some((key) => activeKeys.includes(key))}
                onChoose={onChoose}
                areaNote={areaNote}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

const STRETCHED = 'after:absolute after:inset-0 after:rounded-lg after:content-[""] focus-visible:outline-none'

function IndexCard({
  entry,
  active,
  onChoose,
  areaNote,
}: {
  entry: IndexEntry
  active: boolean
  onChoose?: (variant: IndexVariant) => void
  areaNote?: (variant: IndexVariant) => string | null
}) {
  const [primary, ...others] = entry.variants
  const basis = INDEX_BASES[entry.basis]
  const choice = (variant: IndexVariant, className: string, children: ReactNode) =>
    onChoose ? (
      <button type="button" onClick={() => onChoose(variant)} className={className}>
        {children}
      </button>
    ) : (
      <Link to={variant.href} className={className}>
        {children}
      </Link>
    )
  const area = areaNote?.(primary) ?? `${COVERAGE_LABELS[primary.coverage]} · ${primary.area}`

  return (
    <li
      data-index-entry={entry.id}
      data-active={active || undefined}
      className={cn(
        'relative flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3 transition-colors focus-within:ring-2 focus-within:ring-ring',
        active ? 'border-primary bg-accent' : 'border-border hover:border-primary/50 hover:bg-accent/50',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <h4 className="min-w-0 text-sm font-semibold text-foreground">
          {choice(primary, cn('text-left', STRETCHED), entry.label)}
        </h4>
        {active ? (
          <Badge tone="cyan">
            <Check aria-hidden className="h-3 w-3" />
            On the map
          </Badge>
        ) : (
          <Badge tone={BASIS_TONES[entry.basis]} title={basis.description}>
            {basis.label}
          </Badge>
        )}
      </div>
      <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">{entry.summary}</p>
      {entry.high && (
        <p className="text-xs leading-relaxed text-foreground">
          <span className="font-medium">High score:</span> {entry.high}
        </p>
      )}
      <p className="mt-auto pt-1 text-xs text-muted-foreground">
        {area} · {entry.sources.join(', ')}
      </p>
      {(others.length > 0 || entry.about) && (
        <div className="relative z-10 flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {others.map((variant) => (
            <span key={variant.href}>
              {choice(
                variant,
                'rounded font-medium text-link hover:text-link-hover touch:inline-flex touch:min-h-9 touch:items-center',
                variant.name ?? variant.area,
              )}
            </span>
          ))}
          {entry.about && !onChoose && (
            <Link
              to={entry.about.href}
              className="rounded font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline touch:inline-flex touch:min-h-9 touch:items-center"
            >
              {entry.about.label}
            </Link>
          )}
        </div>
      )}
    </li>
  )
}
