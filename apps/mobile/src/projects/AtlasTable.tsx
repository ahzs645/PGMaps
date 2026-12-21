import { Button, Host, Row, Spacer } from '@expo/ui'
import { useMemo, useRef, useState } from 'react'
import { View, Text } from 'react-native'
import { format, type AtlasModel, type Point } from '@pgmaps/atlas/model'
import { areaPoint, linkedColumns } from '@/maps/project-linked/linkedAreas'
import { orderRows } from '@/lib/mapApps/table'
import type { ResultSort } from '@/lib/mapApps/resultTable'
import { useTheme } from '../components/theme'
import { ResultGrid } from '../features/map/ResultGrid'
import { resultCsv } from '../features/map/tableExport'
import { shareTable } from '../features/map/shareTable'

export function AtlasTable({
  model,
  selected,
  done,
}: {
  model: AtlasModel
  selected: number[]
  done: (point?: Point) => void
}) {
  const theme = useTheme()
  const anchor = useRef({ row: 0, field: 1 })
  const [sort, setSort] = useState<ResultSort>()
  const [sharing, setSharing] = useState(false)
  const { columns, areas, metrics, headers } = useMemo(() => {
    const fields = linkedColumns(model.metrics, selected)
    const columns = [
      { id: 'area', index: 0, label: model.areaLabel, width: 118 },
      ...fields.map(({ metric }, i) => ({
        id: metric.id,
        index: i + 1,
        label: metric.title,
        numeric: true,
        width: 112,
      })),
    ]
    return {
      columns,
      headers: columns.map((c, i) => (i ? { ...c, label: fields[i - 1].exportHeader } : c)),
      metrics: new Map(fields.map(({ metric }) => [metric.id, metric])),
      areas: model.tracts.map((tract) => ({
        tract,
        place: { title: model.areaLabel + ' ' + tract.name, layer: model.areaName, detail: [] },
        cells: [tract.name, ...fields.map(({ value }) => value(tract))],
      })),
    }
  }, [model, selected])
  const rows = useMemo(
    () => (sort ? orderRows(areas, (row) => row.cells[sort.index], sort.direction) : areas),
    [areas, sort],
  )
  async function share() {
    if (sharing) return
    setSharing(true)
    try {
      await shareTable(model.title, resultCsv(rows, headers))
    } finally {
      setSharing(false)
    }
  }
  return (
    <View style={{ flex: 1 }}>
      <Host seedColor={theme.tint} matchContents={{ vertical: true }}>
        <Row style={{ paddingHorizontal: 12 }}>
          <Button label="Maps" variant="text" onPress={() => done()} />
          <Spacer flexible />
          <Button label={sharing ? 'Sharing…' : 'Share CSV'} disabled={sharing} variant="text" onPress={share} />
        </Row>
      </Host>
      <Text style={{ color: theme.secondaryLabel, paddingHorizontal: 16, marginBottom: 10 }}>
        {rows.length + ' areas · Tap a heading to sort or a row to pin it on every map.'}
      </Text>
      <Host seedColor={theme.tint} style={{ flex: 1 }}>
        <ResultGrid
          anchor={anchor}
          rows={rows}
          columns={columns}
          sort={sort}
          onSort={setSort}
          formatValue={(id, value) => format(metrics.get(id)!, value)}
          emptyMessage="No areas to compare"
          onSelect={(row) => {
            const item = rows.find((r) => r === row)
            if (item) done(areaPoint(item.tract))
          }}
        />
      </Host>
    </View>
  )
}
