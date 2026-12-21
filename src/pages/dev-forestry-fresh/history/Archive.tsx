import { useId, useMemo, useState } from 'react'

import { DisclosureRow } from '@/components/ui/disclosure'
import { FormField, SelectField } from '@/components/ui/form-field'
import { SearchInput } from '@/components/ui/map-panels'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { ListHeader, ListState } from '@/components/ui/result-list'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { archiveUrl, matchEntries, type ArchiveEntry, type Sample } from './historyData'

const PAGE_SIZE = 8

export function Archive({
  entries,
  samples,
  onPreview,
}: {
  entries: ArchiveEntry[]
  samples: Map<string, Sample>
  onPreview: (sample: Sample) => void
}) {
  const searchId = useId()
  const [search, setSearch] = useState('')
  const [theme, setTheme] = useState('')
  const [page, setPage] = useState(0)
  const themes = useMemo(() => [...new Set(entries.map((row) => row.theme))].sort(), [entries])
  const matches = useMemo(() => matchEntries(entries, search, theme), [entries, search, theme])
  const pageCount = Math.ceil(matches.length / PAGE_SIZE)
  function changeSearch(next: string) {
    setSearch(next)
    setPage(0)
  }
  function clear() {
    setTheme('')
    changeSearch('')
  }

  return (
    <section className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">HectaresBC archive</h2>
          <ExternalLink href="https://github.com/UBC-FRESH/fresh-hectaresbc-data">UBC FRESH source</ExternalLink>
        </div>
        <p className="text-sm text-muted-foreground">
          Search 418 data layers and 1,765 virtual layers. ZIP links open the original files on Arbutus. Check each
          layer’s source terms before reuse.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Find a layer" htmlFor={searchId}>
            <SearchInput
              id={searchId}
              value={search}
              onChange={(event) => changeSearch(event.target.value)}
              onClear={() => changeSearch('')}
              placeholder="Caribou, pine beetle or a file name"
            />
          </FormField>
          <SelectField
            label="Theme"
            value={theme || 'all'}
            onChange={(event) => {
              setTheme(event.target.value === 'all' ? '' : event.target.value)
              setPage(0)
            }}
          >
            <option value="all">All themes</option>
            {themes.map((label) => (
              <option key={label} value={label}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
      <ListHeader
        count={matches.length}
        noun={['layer', 'layers']}
        sticky={false}
        aside={matches.length > 0 && (theme || search) && <TextButton onClick={clear}>Reset filters</TextButton>}
      />
      <ListState empty={!matches.length} emptyLabel="No layers match these filters." onReset={clear}>
        <ul className="divide-y">
          {matches.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => (
            <li key={row.id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-sm font-medium">{row.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {row.theme} · {row.path}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-center gap-1 sm:flex-row sm:gap-3">
                  {samples.has(row.id) && (
                    <TextButton
                      aria-label={'Preview ' + row.title}
                      onClick={() => {
                        const sample = samples.get(row.id)
                        if (sample) onPreview(sample)
                      }}
                    >
                      Preview
                    </TextButton>
                  )}
                  <ExternalLink
                    href={archiveUrl(row)}
                    variant="button"
                    aria-label={'Open original ZIP for ' + row.title}
                  >
                    ZIP
                  </ExternalLink>
                </div>
              </div>
              {row.note && (
                <DisclosureRow title="Review source terms" defaultOpen={false}>
                  <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{row.note}</p>
                </DisclosureRow>
              )}
            </li>
          ))}
        </ul>
        {pageCount > 1 && (
          <PaginationControls label="Archive pages" page={page} pageCount={pageCount} onPageChange={setPage} />
        )}
      </ListState>
    </section>
  )
}
