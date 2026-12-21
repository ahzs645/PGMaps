import { useMemo, useState } from 'react'
import { SearchInput } from '@/components/ui/map-panels'
import { ListHeader, ResultRow, ListState } from '@/components/ui/result-list'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { isStream, itemKey, periodClass, streamColor, type Stream, type Gauge, type Item } from './hydrology'
import { measure } from './Details'

interface BrowserProps {
  streams: Stream[]
  gauges: Gauge[]
  selected: Item | null
  onPick: (item: Item) => void
  local: boolean
}
export function Browser({ streams, gauges, selected, onPick, local }: BrowserProps) {
  const [tab, setTab] = useState<'stations' | 'segments'>(gauges.length || !streams.length ? 'stations' : 'segments')
  const [search, setSearch] = useState('')
  const stations = tab === 'stations'
  const items = useMemo(() => {
    const all: Item[] = stations ? gauges : streams
    const term = search.trim().toLowerCase()
    return all
      .filter(({ properties: p }) => (p.name + ' ' + p.id).toLowerCase().includes(term))
      .sort((a, b) =>
        isStream(a) && isStream(b)
          ? (b.properties.order ?? 0) - (a.properties.order ?? 0)
          : a.properties.name.localeCompare(b.properties.name),
      )
  }, [gauges, streams, stations, search])
  return (
    <>
      <div className="sticky top-0 z-10 space-y-2 bg-background px-4 pb-3">
        <SegmentedControl
          label="Data type"
          value={tab}
          onChange={(value) => {
            setTab(value)
            setSearch('')
          }}
          options={[
            { label: local ? 'Gauges' : 'All B.C. gauges', value: 'stations' },
            { label: local ? 'Segments' : 'Local segments', value: 'segments' },
          ]}
        />
        <SearchInput
          icon
          value={search}
          aria-label="Search by name or ID"
          placeholder="Search by name or ID"
          onChange={(e) => setSearch(e.target.value)}
          onClear={() => setSearch('')}
        />
        <ListHeader
          count={items.length}
          sticky={false}
          className="border-0 p-0"
          noun={stations ? ['gauge', 'gauges'] : ['segment', 'segments']}
        />
      </div>
      <ListState
        empty={!items.length}
        emptyLabel={
          search
            ? 'No matching records.'
            : stations
              ? 'No gauge records.'
              : 'No segments loaded. Check the layer and zoom in.'
        }
      >
        <VirtualResultList items={items} getKey={itemKey} estimateSize={64} label="Hydrology data">
          {(item) => (
            <ResultRow
              title={item.properties.name}
              accent="teal"
              className="border-b"
              selected={!!selected && itemKey(item) === itemKey(selected)}
              subtitle={
                item.properties.id +
                ' · ' +
                (isStream(item)
                  ? 'Order ' + (item.properties.order ?? 'unknown')
                  : item.properties.returnPeriod || 'Unclassified')
              }
              dotColor={
                isStream(item) ? streamColor(item.properties.order) : periodClass(item.properties.returnPeriod).color
              }
              trailing={
                <span className="text-xs">
                  {isStream(item)
                    ? measure(item.properties.lengthM, ' m', 0)
                    : item.properties.dischargeM3s != null
                      ? measure(item.properties.dischargeM3s, ' m³/s', 3)
                      : measure(item.properties.levelM, ' m', 3)}
                </span>
              }
              onClick={() => onPick(item)}
            />
          )}
        </VirtualResultList>
      </ListState>
    </>
  )
}
