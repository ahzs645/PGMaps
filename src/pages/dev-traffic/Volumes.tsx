import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { useMemo, useRef, useState } from 'react'
import { CarFront, LocateFixed } from 'lucide-react'
import { fitMapToPoints } from '@pgmaps/geo-toolkit/map/map-fit'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { Map, MapControls, MapScaleBar, type MapRef } from '@/components/ui/map'
import { MapSidebarShell, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListHeader, ListState, ResultRow } from '@/components/ui/result-list'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { StickyListToolbar, useRevealBelowSticky, useStickyListToolbar } from '@/components/ui/sticky-list-toolbar'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useIsMobile } from '@/hooks/useIsMobile'
import { features, readCorridors, historyBySite } from './database'
import type { ViewProps } from './ViewPicker'
import { ViewPicker } from './ViewPicker'
import { formatNumber } from '@/lib/format'
import {
  bcBounds,
  colorFor,
  filterRows,
  layers,
  mapPoints,
  recordsAtPoint,
  normalize,
  pgCenter,
  scopeRows,
  yearOptions,
  type Area,
  type Layer,
  type Metric,
  type TrafficRecord,
} from './data'
import { Legend, TrafficLayers } from './TrafficLayers'
import { TrafficDetail } from './TrafficDetail'
import { TrafficSources } from './TrafficSources'

const styles = { light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json' }
const areaOptions = [
  { value: 'pg', label: 'Prince George' },
  { value: 'bc', label: 'All B.C.' },
] as const
const metricOptions = [
  { value: 'annual', label: 'Annual' },
  { value: 'summer', label: 'Summer' },
] as const

const notes = {
  roads: 'B.C. map estimates have no count year. Open the segment report to check dates and figures.',
  stations: 'Sites since 2004. Open a station for its summary and detailed counts. Report types vary by site and year.',
  city: 'The City lists intersection names and count IDs here. Vehicle totals are unavailable in this layer.',
  history:
    'Averages by measurement point. Choose a year to compare sites. Directions and composite counts can overlap.',
  surveys: 'Select an intersection to download a dated survey. Several surveys can share a location.',
}
const nouns = {
  roads: ['segment', 'segments'],
  stations: ['station record', 'station records'],
  city: ['location', 'locations'],
  history: ['measurement point', 'measurement points'],
  surveys: ['survey', 'surveys'],
} as const

export function Volumes({ db, onView }: ViewProps) {
  const map = useRef<MapRef>(null)
  const pgZoom = useIsMobile() ? 11.2 : 11.5
  const [area, setArea] = useState<Area>('pg')
  const [layer, setLayer] = useState<Layer>('roads')
  const [year, setYear] = useState(0)
  const [metric, setMetric] = useState<Metric>('annual')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>('544')
  const [snap, setSnap] = useState(0)
  const local = layer === 'roads' && area === 'pg'
  const data = useMemo(() => {
    const records = normalize(layer, features(db, layer))
    if (layer !== 'history') return records
    const readings = historyBySite(db)
    return records.map((r) => ({ ...r, category: r.title, readings: readings.get(r.id) }))
  }, [db, layer])
  const sites = useMemo(() => features(db, 'city'), [db])
  const corridors = useMemo(() => readCorridors(db), [db])
  const scoped = useMemo(() => scopeRows(data, layer, area, corridors), [data, layer, area, corridors])
  const years = useMemo(() => yearOptions(scoped), [scoped])
  const rows = useMemo(() => filterRows(scoped, query, year, metric), [scoped, query, year, metric])
  const selected = rows.find((row) => row.id === selectedId)
  const { toolbarRef } = useStickyListToolbar()
  const detailRef = useRef<HTMLDivElement>(null)
  useRevealBelowSticky(toolbarRef, detailRef, selected && selected.id + snap)

  function changeView(nextArea: Area, nextLayer: Layer) {
    setArea(nextArea)
    setLayer(nextLayer)
    setYear(0)
    setQuery('')
    setMetric('annual')
    setSelectedId(nextArea === 'pg' && nextLayer === 'roads' ? '544' : null)
    if (nextArea === 'bc') map.current?.fitBounds(bcBounds, { padding: 42, duration: 400 })
    else map.current?.easeTo({ center: pgCenter, zoom: pgZoom, duration: 400 })
  }

  function select(row: TrafficRecord, fromList = false) {
    setSelectedId(row.id)
    setSnap((value) => value + 1)
    if (!fromList || !map.current) return
    fitMapToPoints(map.current, mapPoints(row), { maxZoom: layer === 'roads' ? 13 : 15, minSpan: 0.001, padding: 55 })
  }

  const sources = useMemo(
    () => [
      defineTableSource<TrafficRecord>({
        id: 'traffic',
        label: layers[layer],
        rows,
        columns: [
          textColumn('name', 'Location', (r) => r.title, { width: 230 }),
          textColumn('detail', 'Description', (r) => r.detail, { width: 270 }),
          textColumn('id', 'ID', (r) => r.id),
          numberColumn('year', 'Count year', (r) => r.year, { format: String }),
          numberColumn('count', 'Vehicles per day', (r) => r.volume),
        ],
        getRowId: (r) => r.id,
        getRowCenter: (r) => r.anchor,
      }),
    ],
    [rows, layer],
  )
  const table = useMapTable({
    sources,
    onSelectRow: (r: TrafficRecord) => select(r, true),
    selectedRowId: selectedId,
    flyOnSelect: false,
    inlineButton: true,
    buttonText: null,
    url: false,
  })
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Traffic volumes"
      icon={CarFront}
      iconClassName="bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
      actions={
        <>
          {table.button}
          <TrafficSources db={db} />
        </>
      }
    >
      <SidebarSection className="space-y-2.5">
        <SegmentedControl<Area>
          label="Traffic coverage"
          fullWidth
          value={area}
          options={areaOptions}
          variant="solid"
          onChange={(next) => changeView(next, layer === 'city' && next === 'bc' ? 'stations' : layer)}
        />
        <StyledSelect
          aria-label="Traffic layer"
          value={layer}
          onChange={(e) => {
            const next = e.target.value as Layer
            changeView(next === 'city' ? 'pg' : area, next)
          }}
        >
          {Object.entries(layers).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
              {value === 'city' ? ' · Prince George' : ''}
            </option>
          ))}
        </StyledSelect>
        {(local || years.length > 0) && (
          <div className="flex items-center gap-2">
            {(local || layer === 'history') && (
              <SegmentedControl<Metric>
                label="Daily average"
                value={metric}
                onChange={setMetric}
                options={metricOptions}
              />
            )}
            <StyledSelect
              aria-label="Count year"
              className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              <option value={0}>
                {local ? 'Latest per road' : layer === 'history' ? 'Latest per site' : 'All years'}
              </option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </StyledSelect>
          </div>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {local
            ? year
              ? 'Only segments with a reported value for this year are shown.'
              : 'Years vary by segment. Choose a single year to compare roads.'
            : notes[layer]}
        </p>
      </SidebarSection>
      <StickyListToolbar
        ref={toolbarRef}
        search={
          <SearchInput
            icon
            aria-label="Search traffic records"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            placeholder={layer === 'city' ? 'Street or count ID' : 'Road, place or ID'}
          />
        }
      />
      {selected && (
        <div className="px-3 pt-3" ref={detailRef}>
          <TrafficDetail
            row={selected}
            related={recordsAtPoint(rows, selected)}
            onChange={setSelectedId}
            onClear={() => setSelectedId(null)}
          />
        </div>
      )}
      <ListHeader
        count={rows.length}
        noun={nouns[layer]}
        sticky={false}
        aside={
          <button
            type="button"
            className="flex items-center gap-1 font-medium text-sky-700 disabled:opacity-50 dark:text-sky-400"
            disabled={!rows.length}
            onClick={() => {
              if (map.current)
                fitMapToPoints(map.current, rows.flatMap(mapPoints), { maxZoom: 14, minSpan: 0.001, padding: 54 })
            }}
          >
            <LocateFixed className="size-3.5" />
            Fit results
          </button>
        }
      />
      <ListState
        loading={false}
        loadingLabel="Loading traffic data…"
        empty={!rows.length}
        onReset={() => {
          setQuery('')
          setYear(0)
        }}
      >
        <VirtualResultList items={rows} getKey={(row) => row.id} estimateSize={69} label={layers[layer]}>
          {(row) => (
            <ResultRow
              title={row.readings ? row.title + ' · ' + row.detail : row.title}
              subtitle={
                layer === 'history'
                  ? 'Measurement point · ' + row.year
                  : row.readings
                    ? 'Segment ' + row.id + ' · ' + row.year
                    : row.detail
              }
              dotColor={colorFor(layer, row.volume)}
              trailing={
                row.volume != null ? (
                  <>
                    {formatNumber(row.volume)}
                    <span className="block text-[11px] font-normal text-muted-foreground">
                      {layer === 'history' ? row.year : '/ day'}
                    </span>
                  </>
                ) : undefined
              }
              selected={row.id === selectedId}
              onClick={() => select(row, true)}
              accent="violet"
            />
          )}
        </VirtualResultList>
      </ListState>
    </MapSidebarShell>
  )

  return (
    <MapSectionLayout
      table={table}
      desktopSidebarWidth={375}
      sidebar={sidebar}
      mobileSnapTo={snap ? 'half' : undefined}
      mobileSnapKey={snap}
      mobilePeekTitle={
        selected?.volume != null
          ? selected.title + ' · ' + formatNumber(selected.volume) + ' vehicles/day · ' + (selected.year ?? 'Undated')
          : (selected?.title ?? layers[layer])
      }
      mobilePeekSubtitle={selected?.detail ?? formatNumber(rows.length) + ' ' + nouns[layer][1]}
    >
      <Map
        ref={map}
        center={pgCenter}
        zoom={pgZoom}
        styles={styles}
        controls={<MapControls position="top-right" showZoom showFullscreen />}
      >
        <MapTableBridge table={table} />
        <TrafficLayers rows={rows} layer={layer} selected={selected} onSelect={select} />
        <ViewPicker view="volumes" onView={onView} />
        <MapScaleBar />
        <Legend sites={sites} local={local} layer={layer} summer={metric === 'summer'} />
      </Map>
    </MapSectionLayout>
  )
}
