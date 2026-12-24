import { useState } from 'react'
import { Loader2, SlidersHorizontal, SquareStack } from 'lucide-react'
import { StyledSelect } from '@/components/ui/form-field'
import { SearchInput } from '@/components/ui/map-panels'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { formatNumber } from '@/lib/format'
import type { BoundarySearchMatchMode, BoundarySearchRecord, BoundarySource, RegionLevel } from '@/lib/studyArea'
import { cn } from '@/lib/utils'
import type { BoundarySearch } from './useBoundarySearch'

const selectClass = 'h-11 min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground md:h-8'

/** One box for both questions: where is a boundary, and which of the ones on the map do I want to see. */
export function BoundarySearchBox({
  search,
  hasLayers,
  mapFilter,
  onMapFilterChange,
  openingId,
  onOpen,
  onSelectAll,
  sourceColor,
}: {
  search: BoundarySearch
  /** With nothing on the map there is nothing to filter, so the box only finds. */
  hasLayers: boolean
  mapFilter: string
  onMapFilterChange: (query: string) => void
  /** The result being opened on the map. */
  openingId: string | null
  onOpen: (record: BoundarySearchRecord) => void
  onSelectAll: () => void
  sourceColor: (source: BoundarySource) => string
}) {
  const [scope, setScope] = useState<'all' | 'map' | null>(null)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const { options, setOption, result, state } = search
  // A shared link can bring a filter with it, so an untouched box opens on what is already narrowing the map.
  const onMap = hasLayers && (scope ?? (mapFilter ? 'map' : 'all')) === 'map'
  const text = search.query.trim()
  return (
    <div className="space-y-2">
      {hasLayers && (
        <SegmentedControl
          label="Where to search"
          size="sm"
          value={onMap ? 'map' : 'all'}
          options={[
            { value: 'all', label: 'All boundaries' },
            { value: 'map', label: 'On the map' },
          ]}
          onChange={setScope}
        />
      )}
      {onMap ? (
        <SearchInput
          icon
          value={mapFilter}
          onChange={(event) => onMapFilterChange(event.target.value)}
          onClear={() => onMapFilterChange('')}
          placeholder="Show only names or codes with…"
          aria-label="Filter boundaries on the map"
        />
      ) : (
        <>
          {hasLayers && mapFilter.trim() && (
            <p className="text-xs text-muted-foreground">
              The map shows only “{mapFilter.trim()}”.{' '}
              <button
                type="button"
                onClick={() => onMapFilterChange('')}
                className="font-medium text-foreground underline"
              >
                Show all
              </button>
            </p>
          )}
          <div className="flex items-center gap-1.5">
            <SearchInput
              icon
              type="search"
              wrapperClassName="min-w-0 flex-1"
              value={search.query}
              onFocus={search.request}
              onChange={(event) => search.setQuery(event.target.value)}
              placeholder="Find a name, code or property"
              aria-label="Search all boundaries"
            />
            <button
              type="button"
              aria-expanded={filtersOpen}
              onClick={() => {
                search.request()
                setFiltersOpen((open) => !open)
              }}
              className={cn(
                'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-md border bg-background px-2 text-xs font-medium transition-colors md:h-9',
                filtersOpen || search.filterCount > 0
                  ? 'border-primary text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <SlidersHorizontal className="size-3.5" />
              Filters{search.filterCount > 0 && ` (${search.filterCount})`}
            </button>
          </div>
          {filtersOpen && (
            <div className="grid grid-cols-2 gap-1.5">
              <StyledSelect
                aria-label="Choose boundary search match mode"
                value={options.match}
                onChange={(event) => setOption({ match: event.target.value as BoundarySearchMatchMode })}
                className={selectClass}
              >
                <option value="contains">Anywhere in text</option>
                <option value="startsWith">Starts with</option>
                <option value="exact">Exactly</option>
              </StyledSelect>
              <StyledSelect
                aria-label="Filter boundary search by category"
                value={options.group}
                onChange={(event) => setOption({ group: event.target.value })}
                className={selectClass}
              >
                <option value="">All categories</option>
                {search.groups.map((group) => (
                  <option key={group.value} value={group.value}>
                    {group.label}
                  </option>
                ))}
              </StyledSelect>
              <StyledSelect
                aria-label="Filter boundary search by source"
                value={options.source}
                onChange={(event) => setOption({ source: event.target.value as BoundarySource | '' })}
                className={selectClass}
              >
                <option value="">All sources</option>
                {search.sources.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </StyledSelect>
              <StyledSelect
                aria-label="Filter boundary search by level"
                value={options.level}
                onChange={(event) => setOption({ level: event.target.value as RegionLevel | '' })}
                className={selectClass}
              >
                <option value="">All levels</option>
                {search.levels.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </StyledSelect>
              {search.filterCount > 0 && (
                <button
                  type="button"
                  onClick={search.clearOptions}
                  className="col-span-2 min-h-11 text-left text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline md:min-h-6"
                >
                  Clear filters
                </button>
              )}
            </div>
          )}
          {state === 'loading' && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              Loading the boundary catalog
            </div>
          )}
          {state === 'error' && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">
              <div>{search.error}</div>
              <button type="button" onClick={search.retry} className="mt-1 min-h-11 font-medium underline md:min-h-6">
                Try again
              </button>
            </div>
          )}
          {text.length === 1 && <div className="text-xs text-muted-foreground">Enter at least two characters.</div>}
          {state === 'ready' && !search.searching && result?.total === 0 && (
            <div className="rounded-md border border-dashed bg-muted/20 p-3 text-center text-xs text-muted-foreground">
              No boundaries match{search.filterCount > 0 ? ' with these filters' : ''}.
            </div>
          )}
          {result && result.total > 0 && (
            <>
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>
                  <span className="font-semibold text-foreground">{formatNumber(result.total)} matches</span> across{' '}
                  {formatNumber(result.layers.length)} layers
                </span>
                <button
                  type="button"
                  onClick={onSelectAll}
                  title={`Select all ${formatNumber(result.total)} matching boundaries on the map`}
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-md border bg-background px-2 font-medium text-foreground transition-colors hover:bg-accent md:h-7"
                >
                  <SquareStack className="size-3.5" />
                  Select all
                </button>
              </div>
              <div
                key={result.page}
                data-boundary-search-results
                className="max-h-72 divide-y overflow-y-auto rounded-md border bg-background"
              >
                {result.items.map(({ record, matchedField }) => (
                  <button
                    key={record.id}
                    type="button"
                    onClick={() => onOpen(record)}
                    className="flex w-full items-start gap-2 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-accent"
                  >
                    <span
                      className="mt-1 size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: sourceColor(record.source) }}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-foreground">{record.name}</span>
                        <span className="shrink-0">{record.code}</span>
                      </span>
                      <span className="mt-0.5 block">
                        {record.sourceLabel} · {record.levelLabel}
                      </span>
                      {matchedField && !['boundaryName', 'name', 'boundaryCode', 'code'].includes(matchedField[0]) && (
                        <span className="mt-0.5 block">
                          Matched {matchedField[0]}: {matchedField[1]}
                        </span>
                      )}
                      {openingId === record.id && (
                        <span className="mt-1 flex items-center gap-1 font-medium text-primary">
                          <Loader2 className="size-3 animate-spin" />
                          Opening on map
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
              {result.pageCount > 1 && (
                <PaginationControls
                  page={search.page}
                  pageCount={result.pageCount}
                  onPageChange={search.setPage}
                  label="Boundary search pages"
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
