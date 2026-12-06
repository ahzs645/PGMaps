import { useMemo, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/map-panels'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { downloadText } from '@/lib/download'
import { cleanText, formatMonth, formatValue, orientationLabel, textMatcher, wellTitle } from '@/lib/bcer/data'
import type { BcerWell } from '@/lib/bcer/types'
import type { BcerNav } from './nav'

const PAGE_SIZE = 20

/** A profile's wells: searchable, highest producers first, each opening its well. */
export function ProfileWells({ wells, nav, fileName }: { wells: readonly BcerWell[]; nav: BcerNav; fileName: string }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const matches = useMemo(() => {
    const match = textMatcher(query)
    const textWa = /^\d+$/.test(query.trim()) ? Number(query.trim()) : null
    return [...wells]
      .filter((well) => !query.trim() || match(well.wellName) || well.waNum === textWa)
      .sort((a, b) => b.gasProd3Yr - a.gasProd3Yr || b.waNum - a.waNum)
  }, [query, wells])
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE))
  const shown = Math.min(page, pageCount - 1)
  const exportCsv = () =>
    downloadText(
      csvRows([
        [
          'WA number',
          'Well',
          'Operator',
          'Area',
          'Formation',
          'Orientation',
          'First production',
          '3-yr gas (000 m3)',
          '5-yr gas (000 m3)',
        ],
        ...matches.map((well) => [
          well.waNum,
          wellTitle(well),
          cleanText(well.operator),
          cleanText(well.areaDesc),
          cleanText(well.formDesc),
          orientationLabel(well.orientation),
          well.firstProdMon,
          well.gasProd3Yr,
          well.gasProd5Yr,
        ]),
      ]),
      `${fileName}.csv`,
      'text/csv',
    )
  return (
    <div className="space-y-2">
      <SearchInput
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setPage(0)
        }}
        placeholder="Well name or WA number"
        aria-label="Search these wells"
      />
      <ListHeader
        count={matches.length}
        noun={['well', 'wells']}
        sticky={false}
        aside={
          <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!matches.length}>
            <Download className="size-3.5" aria-hidden="true" />
            CSV
          </Button>
        }
      />
      {matches.length ? (
        matches
          .slice(shown * PAGE_SIZE, shown * PAGE_SIZE + PAGE_SIZE)
          .map((well) => (
            <ResultRow
              key={well.waNum}
              title={wellTitle(well)}
              subtitle={`WA ${well.waNum} · ${cleanText(well.operator)}`}
              meta={`${cleanText(well.areaDesc) || '—'} / ${cleanText(well.formDesc) || '—'} · first production ${formatMonth(well.firstProdMon)}`}
              trailing={<span className="text-xs tabular-nums">{formatValue(well.gasProd3Yr, 0)}</span>}
              onClick={() => nav.well(well.waNum)}
            />
          ))
      ) : (
        <ListState empty emptyLabel="No wells match." />
      )}
      {matches.length > PAGE_SIZE && (
        <PaginationControls page={shown} pageCount={pageCount} onPageChange={setPage} label="Profile well pages" />
      )}
    </div>
  )
}

export interface IndexItem {
  key: string
  title: string
  subtitle?: string
  wells: number
  gas: number
}

/** The searchable list of operators, areas or formations beside a profile. */
export function ProfileIndex({
  items,
  selectedKey,
  onSelect,
  noun,
  loading,
  header,
}: {
  items: readonly IndexItem[]
  selectedKey: string | null
  onSelect: (key: string) => void
  noun: readonly [string, string]
  loading: boolean
  header?: ReactNode
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'wells' | 'gas' | 'name'>('wells')
  const [page, setPage] = useState(0)
  const shownItems = useMemo(() => {
    const term = query.trim().toLowerCase()
    return items
      .filter((item) => !term || `${item.title} ${item.subtitle ?? ''}`.toLowerCase().includes(term))
      .sort((a, b) =>
        sort === 'name' ? a.title.localeCompare(b.title) : sort === 'gas' ? b.gas - a.gas : b.wells - a.wells,
      )
  }, [items, query, sort])
  const pageCount = Math.max(1, Math.ceil(shownItems.length / PAGE_SIZE))
  const shown = Math.min(page, pageCount - 1)
  return (
    <section aria-label={`${noun[1]} list`} className="min-w-0 space-y-2 rounded-xl border bg-card p-3">
      {header}
      <SearchInput
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setPage(0)
        }}
        placeholder={`Search ${noun[1]}`}
        aria-label={`Search ${noun[1]}`}
      />
      <SegmentedControl
        label="Sort by"
        size="sm"
        value={sort}
        onChange={(value) => {
          setSort(value)
          setPage(0)
        }}
        options={[
          { value: 'wells', label: 'Most wells' },
          { value: 'gas', label: 'Most 3-yr gas' },
          { value: 'name', label: 'Name' },
        ]}
      />
      <ListHeader count={shownItems.length} noun={noun} sticky={false} />
      {loading ? (
        <ListState loading />
      ) : shownItems.length ? (
        shownItems
          .slice(shown * PAGE_SIZE, shown * PAGE_SIZE + PAGE_SIZE)
          .map((item) => (
            <ResultRow
              key={item.key}
              title={item.title}
              subtitle={item.subtitle}
              meta={`${formatValue(item.wells, 0)} wells · ${formatValue(item.gas, 0)} 000 m³ 3-yr gas`}
              selected={item.key === selectedKey}
              onClick={() => onSelect(item.key)}
            />
          ))
      ) : (
        <ListState empty emptyLabel={`No ${noun[1]} match.`} />
      )}
      {shownItems.length > PAGE_SIZE && (
        <PaginationControls page={shown} pageCount={pageCount} onPageChange={setPage} label={`${noun[1]} pages`} />
      )}
    </section>
  )
}
