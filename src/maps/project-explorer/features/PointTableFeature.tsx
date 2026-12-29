import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { SidebarSection } from '@/components/ui/map-panels'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { usePagination } from '@/hooks/usePagination'
import { downloadText } from '@/lib/download'
import { DEFAULT_LOCALE } from '@/lib/format'
import { exportPoints, measuredPoints, sortPoints, type PointSort } from '../adapters/pointTable'
import type { ResearchRecordsAdapterData } from '../adapters/useResearchRecordsAdapter'
import type { ExplorerFeature } from './featureTypes'

export function PointTableFeature({
  feature,
  data,
}: {
  feature: ExplorerFeature<'point-table'>
  data: ResearchRecordsAdapterData
}) {
  const [sort, setSort] = useState<{ key: PointSort; descending: boolean }>({ key: 'value', descending: true })
  const start = useRef<HTMLDivElement>(null)
  const rows = useMemo(
    () => sortPoints(measuredPoints(data.filteredLocations, data.resourceTypeLabels), sort.key, sort.descending),
    [data.filteredLocations, data.resourceTypeLabels, sort],
  )
  const pagination = usePagination(rows, feature.limit, rows.map((row) => row.id).join(','))
  const Arrow = sort.descending ? ArrowDown : ArrowUp
  const columns = { name: 'Name', group: feature.groupLabel, value: rows[0]?.unit ?? 'Value' } as const
  return (
    <SidebarSection title={feature.title} className="p-3">
      <div ref={start} className="mb-2 flex items-center gap-1">
        <Download aria-hidden className="mr-1 size-3.5 text-muted-foreground" />
        {(['CSV', 'GeoJSON', 'JSON'] as const).map((format) => (
          <Button
            key={format}
            type="button"
            size="sm"
            variant="outline"
            className="flex-1"
            aria-label={`Export ${rows.length} records as ${format}`}
            disabled={!rows.length}
            onClick={() =>
              downloadText(
                exportPoints(rows, format),
                `points.${format.toLowerCase()}`,
                format === 'CSV' ? 'text/csv' : 'application/json',
              )
            }
          >
            {format}
          </Button>
        ))}
      </div>
      {rows.length ? (
        <TableFrame label={feature.title}>
          <EngineeringTable className="table-fixed text-xs">
            <thead>
              <tr>
                {(Object.keys(columns) as PointSort[]).map((key) => (
                  <th
                    key={key}
                    scope="col"
                    className={key === 'value' ? 'w-20 text-right' : key === 'group' ? 'w-20 text-left' : 'text-left'}
                    aria-sort={sort.key === key ? (sort.descending ? 'descending' : 'ascending') : 'none'}
                  >
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 py-1.5 text-muted-foreground"
                      onClick={() =>
                        setSort({ key, descending: key === sort.key ? !sort.descending : key === 'value' })
                      }
                    >
                      {columns[key]} {sort.key === key && <Arrow className="size-3" />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pagination.items.map((row) => (
                <tr key={row.id} aria-selected={data.selectedLocationId === row.id}>
                  <td className="text-left">
                    <button
                      type="button"
                      className="flex w-full items-center gap-1.5 whitespace-normal py-1.5 text-left font-medium hover:underline"
                      title={row.status}
                      onClick={() => data.setSelectedLocationId(row.id)}
                    >
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: data.resourceTypeColors[row.category] }}
                      />
                      {row.name}
                      <span className="sr-only">{row.status}</span>
                    </button>
                  </td>
                  <td className="whitespace-normal text-left text-muted-foreground">{row.group}</td>
                  <td>{row.value?.toLocaleString(DEFAULT_LOCALE) ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
      ) : (
        <p className="py-3 text-xs text-muted-foreground">No matching locations</p>
      )}
      {pagination.pageCount > 1 && (
        <PaginationControls
          label="Point table pages"
          page={pagination.page}
          pageCount={pagination.pageCount}
          onPageChange={(page) => {
            pagination.setPage(page)
            start.current?.scrollIntoView({ block: 'nearest' })
          }}
        />
      )}
    </SidebarSection>
  )
}
