import { useState } from 'react'
import { ArrowUpRight, Download, FileArchive, FileSpreadsheet, FileText } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/map-panels'
import { ListHeader, ListState } from '@/components/ui/result-list'
import { StyledSelect } from '@/components/ui/styled-select'
import { ExternalLink } from '@/components/ui/text-button'
import { useAsset, planUrl } from './data'
import catalogue from './data/references.json.gz?url'
import guide from './reports/Stream-screening-guide.pdf?url'
import fieldLog from './reports/Stream-field-log.csv?url&no-inline'
import seamResults from '../../../scripts/watershed-atlas/stream-check/seams.csv?url&no-inline'
import overlapReport from './reports/Stream-overlap.pdf?url'
import planReport from './reports/DK045-riparian.pdf?url'
import passageReport from './reports/Watershed-screening.pdf?url'
import grahamReport from './reports/graham-road-review.pdf?url'
import atlasReport from './reports/watershed-review.pdf?url'
import fieldData from './reports/Stream-evidence.zip?url'

const references = [
  ['Forsite · DK045', 'Page 2 · class and width table', planUrl + '#page=2'],
  [
    'Chartwell · HM50',
    'Page 7 · community watershed',
    'https://www.sccf.ca/_files/ugd/5b0e15_ae828ec0be914c07a44d6c7ad9af2a33.pdf#page=7',
  ],
  [
    'Chartwell · AN03',
    'Page 45 · S5, S6 and NCD',
    'https://www.sccf.ca/_files/ugd/5b0e15_5fe47cb134de471c8575977fd301d12f.pdf?index=true#page=45',
  ],
  [
    'Huu-ay-aht',
    'Page 36 · class transfer and verification',
    'https://huuayaht.org/wp-content/uploads/2020/11/Watershed-Renewal-Floodplains_2019.pdf#page=36',
  ],
]

export function Catalogue() {
  const { data, error } = useAsset<string[][]>(catalogue)
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [limit, setLimit] = useState(20)
  const query = search.trim().toLowerCase()
  const rows = data?.filter((row) => (!type || row[1] === type) && row.join(' ').toLowerCase().includes(query)) ?? []
  function filter(text: string, kind: string) {
    setSearch(text)
    setType(kind)
    setLimit(20)
  }
  return (
    <>
      <section aria-labelledby="index-title" className="min-w-0 rounded-lg border bg-card">
        <div className="space-y-3 p-4">
          <div>
            <h2 id="index-title" className="text-base font-semibold">
              Map reference index
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Search 1,240 entries across 15 map types. Each entry links to its source. Processing methods apply to the
              whole report.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,auto)] sm:items-center">
            <SearchInput
              aria-label="Search references"
              icon
              type="search"
              placeholder="Consultant, place or method"
              value={search}
              onChange={(e) => filter(e.target.value, type)}
              onClear={() => filter('', type)}
            />
            <StyledSelect aria-label="Map type" value={type} onChange={(e) => filter(search, e.target.value)}>
              <option value="">All map types</option>
              {[...new Set(data?.map((r) => r[1]))].sort().map((k) => (
                <option key={k}>{k}</option>
              ))}
            </StyledSelect>
          </div>
        </div>
        {data && (
          <ListHeader
            sticky={false}
            className="border-t bg-muted/40 px-4"
            count={rows.length}
            shown={limit}
            noun={['result', 'results']}
          />
        )}
        <ListState
          loading={!data && !error}
          error={error ? 'The reference index is unavailable. Reload to try again.' : null}
          empty={rows.length === 0}
          onReset={() => filter('', '')}
        >
          <div className="divide-y">
            {rows.slice(0, limit).map(([id, kind, subject, area, author, year, title, page, url, input, method]) => (
              <article key={id} className="grid gap-1.5 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-4">
                <h3 className="min-w-0 text-sm font-medium">
                  <ExternalLink href={url} className="text-sm text-foreground dark:text-foreground">
                    {subject || title}
                  </ExternalLink>
                </h3>
                <Badge className="w-fit self-start">{kind}</Badge>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  {[author, area, year, page && 'p. ' + page].filter(Boolean).join(' · ')}
                </p>
                <details className="text-xs leading-5 text-muted-foreground sm:col-span-2">
                  <summary className="w-fit cursor-pointer hover:text-foreground">{input || 'Source details'}</summary>
                  <p className="mt-1">
                    {title} · {method || 'Processing evidence unavailable.'}
                  </p>
                </details>
              </article>
            ))}
          </div>
          {limit < rows.length && (
            <div className="border-t p-3 text-center">
              <Button size="sm" variant="outline" onClick={() => setLimit(limit + 20)}>
                Show {Math.min(20, rows.length - limit)} more
              </Button>
            </div>
          )}
        </ListState>
      </section>
      <section className="mt-5" aria-labelledby="plan-links">
        <h2 className="mb-2 text-base font-semibold" id="plan-links">
          Stream classification examples
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {references.map(([title, desc, url]) => (
            <a
              className="rounded-lg border bg-card p-4 transition-colors hover:bg-accent"
              href={url}
              key={title}
              target="_blank"
              rel="noreferrer"
            >
              <h3 className="flex items-center justify-between gap-2 text-sm font-semibold">
                {title}
                <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">{desc}</p>
            </a>
          ))}
        </div>
      </section>
    </>
  )
}
const downloads = [
  [
    'Stream screening guide',
    'Follow drainage across tiles and check the evidence for fish status and riparian classes.',
    guide,
    'PDF',
  ],
  [
    'Field log',
    'Record widths, fish observations, barriers and follow-up work for each visit.',
    fieldLog,
    'CSV',
    'Stream-field-log.csv',
  ],
  [
    'LiDAR boundary tests',
    'Compare three overlap distances on five pairs of adjacent terrain sheets.',
    seamResults,
    'CSV',
    'Stream-boundary-tests.csv',
  ],
  [
    'DK045 and Marvin Creek',
    'Read the overlap audit and compare crossings on three LiDAR road trials.',
    overlapReport,
    'PDF',
  ],
  ['BC watershed atlas', 'Review 15 map types and 173 checks against published results.', atlasReport, 'PDF'],
  [
    'DK045 riparian classes',
    'Inspect the first trace, reach classes, zone widths and public stream comparison.',
    planReport,
    'PDF',
  ],
  [
    'Fish passage near Prince George',
    'Compare trial pipes, field evidence and modelled channel widths.',
    passageReport,
    'PDF',
  ],
  ['Graham Lake drainage', 'Compare ground, road fill and a culvert on the same catchment.', grahamReport, 'PDF'],
  [
    'QGIS projects and tables',
    'Extract both projects, terrain, trial results and the full reference index together.',
    fieldData,
    'ZIP',
    'Stream-evidence.zip',
  ],
] as const

export function Reports() {
  return (
    <section aria-label="Reports and GIS files" className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {downloads.map(([title, desc, url, format, filename]) => {
        const Icon = format === 'ZIP' ? FileArchive : format === 'CSV' ? FileSpreadsheet : FileText
        const Action = filename ? Download : ArrowUpRight
        return (
          <a
            key={title}
            className="flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors hover:bg-accent"
            href={url}
            target="_blank"
            rel="noreferrer"
            download={filename}
          >
            <div className="flex items-center gap-2">
              <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
              <Badge>{format}</Badge>
              <Action className="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold">{title}</h2>
              <p className="mt-1 text-sm leading-5 text-muted-foreground">{desc}</p>
            </div>
          </a>
        )
      })}
    </section>
  )
}
