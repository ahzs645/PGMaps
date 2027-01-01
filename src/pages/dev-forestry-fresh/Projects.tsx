import { useId, useState } from 'react'
import { toCsv } from '@pgmaps/geo-toolkit/export'
import { Download } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { FormField, SelectField } from '@/components/ui/form-field'
import { SearchInput } from '@/components/ui/map-panels'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { ListHeader, ListState } from '@/components/ui/result-list'
import { SaveAsButton } from '@/components/ui/save-as-button'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { downloadText } from '@/lib/download'
import { sections, type Panel, type Site } from './navigation'
import notices from './NOTICE.txt?raw'

export type Project = {
  name: string
  url: string
  group: string
  priority: 'Pilot' | 'Adapt' | 'Reference' | 'Skip'
  note: string
  license: string
  fork: boolean
}

const examples: Partial<Record<string, Panel[]>> = {
  fhops: ['trees', 'terrain', 'crews'],
  'fresh-woodlots': ['trees'],
  'fresh-tsa-portal': ['crews', 'mills'],
  'fresh-hectaresbc': ['history'],
  'fresh-hectaresbc-data': ['history'],
}

const perPage = 10

export default function Projects({ data, onOpen }: { data: Project[]; onOpen: (panel: Panel, area?: Site) => void }) {
  const input = useId()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const [priority, setPriority] = useState('all')
  const [page, setPage] = useState(0)
  const groups = [...new Set(data.map((r) => r.group))].sort()
  const priorities = [...new Set(data.map((r) => r.priority))]
  const words = query.toLowerCase().trim().split(/\s+/)
  const matches = data.filter((p) => {
    const body = [p.name, p.note, p.group, p.license, p.fork ? 'fork' : ''].join(' ').toLowerCase()
    return (
      (group === 'all' || group === p.group) &&
      (priority === 'all' || p.priority === priority) &&
      words.every((w) => body.includes(w))
    )
  })
  const reset = () => {
    setGroup('all')
    setPriority('all')
    setQuery('')
    setPage(0)
  }
  const exportCsv = () => toCsv(['name', 'url', 'group', 'priority', 'note', 'license', 'fork'], matches, { bom: true })
  const filename = 'ubc-fresh-repositories.csv'
  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-lg border bg-card">
        <div className="space-y-3 p-4">
          <h2 className="font-semibold">UBC FRESH repositories</h2>
          <p className="text-sm text-muted-foreground">
            The December 2026 review includes {data.length} repositories, including six forks. Pilot projects have
            examples worth testing now. Adapt projects need more work or local data. Reference and Skip reflect their
            relevance to PGMaps. Code licences and dataset permissions can differ.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
            <FormField label="Search projects" htmlFor={input} className="sm:col-span-2 lg:col-span-1">
              <SearchInput
                id={input}
                value={query}
                placeholder="LiDAR, carbon or roads"
                onChange={(e) => {
                  setQuery(e.target.value)
                  setPage(0)
                }}
                onClear={() => {
                  setQuery('')
                  setPage(0)
                }}
              />
            </FormField>
            <SelectField
              label="Topic"
              value={group}
              onValueChange={(value) => {
                setGroup(value)
                setPage(0)
              }}
            >
              <option value="all">All topics</option>
              {groups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </SelectField>
            <SelectField
              label="Recommendation"
              value={priority}
              onValueChange={(value) => {
                setPriority(value)
                setPage(0)
              }}
            >
              <option value="all">All recommendations</option>
              {priorities.map((p) => (
                <option key={p} value={p}>
                  {p} ({data.filter((item) => item.priority === p).length})
                </option>
              ))}
            </SelectField>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={!matches.length}
              onClick={() => downloadText(exportCsv(), filename, 'text/csv')}
            >
              <Download />
              Download CSV
            </Button>
            <SaveAsButton
              size="xs"
              variant="outline"
              disabled={!matches.length}
              suggestedName={filename}
              fileType={{ mime: 'text/csv', extension: 'csv', description: 'Repository review' }}
              content={exportCsv}
            />
          </div>
        </div>
        <ListHeader
          count={matches.length}
          noun={['project', 'projects']}
          sticky={false}
          aside={matches.length !== data.length && <TextButton onClick={reset}>Reset filters</TextButton>}
        />
        <ListState empty={!matches.length} emptyLabel="No repositories match these filters." onReset={reset}>
          <ul className="divide-y">
            {matches.slice(page * perPage, (page + 1) * perPage).map((p) => (
              <li key={p.name} className="grid gap-2 p-4 sm:grid-cols-[minmax(12rem,1fr)_2fr]">
                <div className="space-y-1 [overflow-wrap:anywhere]">
                  <ExternalLink href={p.url} className="text-sm">
                    {p.name}
                  </ExternalLink>
                  <p className="text-xs text-muted-foreground">
                    {p.group} · {p.license}
                    {p.fork ? ' · fork' : ''}
                  </p>
                </div>
                <div className="space-y-1.5 text-sm">
                  <Badge tone={p.priority === 'Pilot' ? 'success' : 'neutral'}>{p.priority}</Badge>
                  <p>{p.note}</p>
                  {examples[p.name] && (
                    <div className="flex flex-wrap gap-3">
                      {examples[p.name]?.map((panel) => (
                        <TextButton
                          key={panel}
                          onClick={() => onOpen(panel, p.name === 'fresh-woodlots' ? 'pg' : undefined)}
                        >
                          Open {sections[panel].toLowerCase()}
                        </TextButton>
                      ))}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {matches.length > perPage && (
            <PaginationControls
              label="Repository pages"
              page={page}
              pageCount={Math.ceil(matches.length / perPage)}
              onPageChange={setPage}
            />
          )}
        </ListState>
      </section>
      <DisclosureCard title="Sources and permissions" defaultOpen={false}>
        <p className="whitespace-pre-line break-words text-xs text-muted-foreground">{notices}</p>
      </DisclosureCard>
    </div>
  )
}
