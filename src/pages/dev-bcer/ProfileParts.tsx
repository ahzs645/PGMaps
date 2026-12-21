import { useMemo } from 'react'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import type { MapTableSource } from '@/components/map/useMapTable'
import { formatValue, sortWells } from '@/lib/bcer/data'
import type { BcerWell } from '@/lib/bcer/types'
import type { BcerNav } from './nav'
import { BcerTable, WellTable } from './WellTable'

/** A profile's wells start with the highest producers. Dashboard rankings keep their source order. */
export function ProfileWells({ wells, nav, fileName }: { wells: readonly BcerWell[]; nav: BcerNav; fileName: string }) {
  const sorted = useMemo(() => sortWells(wells, 'high3YrProd'), [wells])
  return <WellTable wells={sorted} nav={nav} label="Wells" fileName={fileName} />
}

export interface IndexItem {
  key: string
  title: string
  subtitle?: string
  wells: number
  gas: number
}

export function ProfileIndex({
  items,
  selectedKey,
  onSelect,
  kind,
  title,
  loading,
}: {
  items: readonly IndexItem[]
  selectedKey: string | null
  onSelect: (key: string) => void
  kind: 'operator' | 'area' | 'formation'
  title: string
  loading: boolean
}) {
  const source = useMemo<MapTableSource<IndexItem>>(
    () => ({
      id: kind,
      label: title,
      color: kind === 'formation' ? '#10b981' : '#06b6d4',
      rows: [...items].sort((a, b) => b.wells - a.wells),
      columns: [
        textColumn<IndexItem>('title', kind.charAt(0).toUpperCase() + kind.slice(1), (item) => item.title, {
          width: 200,
        }),
        numberColumn<IndexItem>('wells', 'Wells', (item) => item.wells, {
          width: 108,
          format: (value) => formatValue(value, 0),
        }),
        numberColumn<IndexItem>('gas', '3-yr gas (000 m³)', (item) => item.gas, {
          width: 176,
          format: (value) => formatValue(value, 0),
        }),
        ...(kind === 'operator' ? [textColumn<IndexItem>('abbr', 'Abbreviation', (item) => item.subtitle)] : []),
        numberColumn<IndexItem>('code', kind === 'operator' ? 'Operator ID' : 'Code', (item) => Number(item.key), {
          format: String,
        }),
      ],
      getRowId: (item) => item.key,
      status: loading ? 'loading' : 'ready',
      emptyMessage: `No ${title.toLowerCase()} match.`,
      exportFileName: `bcer-${title.toLowerCase()}`,
    }),
    [items, kind, loading, title],
  )
  return (
    <BcerTable
      source={source}
      selectedRowId={selectedKey}
      onSelect={(item) => onSelect(item.key)}
      className="h-[clamp(20rem,56dvh,36rem)] lg:sticky lg:top-3 lg:h-[calc(100dvh-9rem)] lg:min-h-80"
    />
  )
}
