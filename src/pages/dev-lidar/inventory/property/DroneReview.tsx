import { useMemo, useState } from 'react'
import {
  MapKey,
  MapPaneLegend,
  LegendPlacementField,
  type MapKeyData,
  type LegendPlacement,
} from '@/components/ui/map-key'
import { ArrowLeft } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import type { Basemap } from '../../basemaps'
import { LidarToolLayout } from '../../LidarToolLayout'
import { ComparisonMap, createComparisonLink } from '../../comparisons/ComparisonMap'
import { Button } from '@/components/ui/button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { ReadoutGrid } from '@/components/ui/readout-grid'
import { InventoryToolbar } from '../InventoryToolbar'
import type { XY } from './grid'
import { ScenarioControls, type Scenario } from './ScenarioControls'
import raw from './drone/plots.txt?raw'

type Point = [number, number, number, number]
type Plot = {
  id: string
  corners: XY[]
  centre: XY
  percent: number
  first: Point[]
  extra: Point[]
  fine: number
  ref: Point[]
}
const plots: Plot[] = JSON.parse(raw)
const urls = import.meta.glob('./drone/*.webp', { query: '?url', import: 'default', eager: true }) as Record<
  string,
  string
>
const legend = [
  ['Original 1 m grid', '#00dbff'],
  ['Finer LiDAR', '#ff9b1f'],
  ['Near infrared', '#ef42cf'],
  ['Reference apex', '#2443bf'],
]
function rowsFor(p: Plot, layer: string) {
  const layers = [p.first, p.extra.slice(0, p.fine), p.extra.slice(p.fine), p.ref]
  return layers
    .flatMap((group, g) =>
      group.map(([lon, lat, height, hit], i) => ({
        id: p.id + '-' + ['A', 'L', 'N', 'R'][g] + (i + 1),
        group: g,
        lon,
        lat,
        height,
        hit: !!hit,
      })),
    )
    .filter((r) =>
      layer === 'refs'
        ? r.group === 3
        : layer === 'added'
          ? r.group === 1 || r.group === 2
          : layer === 'fine'
            ? r.group < 2
            : r.group < 3,
    )
}
type DisplayRow = ReturnType<typeof rowsFor>[number]
function Pair({
  plot: p,
  mapLegend,
  basemap,
  rows,
  selected,
  pick,
  show,
}: {
  plot: Plot
  mapLegend?: MapKeyData
  basemap: Basemap
  rows: DisplayRow[]
  selected: string
  pick: (id: string) => void
  show: boolean
}) {
  const [liveCamera] = useState(createComparisonLink)
  const frame = useMemo(() => {
    const x = p.corners.map((k) => k[0]),
      y = p.corners.map((k) => k[1])
    const bounds: [number, number, number, number] = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]
    return {
      bounds,
      images: ['rgb', 'nir'].map((k) => ({ url: urls['./drone/' + p.id + '-' + k + '.webp'], coordinates: p.corners })),
    }
  }, [p])
  const features = useMemo(
    () => ({
      type: 'FeatureCollection' as const,
      features: (show ? rows : []).map((r) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [r.lon, r.lat] },
        properties: { id: r.id, colour: legend[r.group][1], selected: selected === r.id, massRadius: 4.8 },
      })),
    }),
    [rows, show, selected],
  )
  return (
    <div className="grid min-h-0 flex-1 grid-rows-2 gap-px bg-border md:grid-cols-2 md:grid-rows-1">
      {['Visible light', 'Near infrared · false colour'].map((label, i) => (
        <div key={label} className="relative min-h-0 min-w-0">
          <ComparisonMap
            pane={i === 0 ? 'primary' : 'secondary'}
            label={label}
            centre={p.centre}
            zoom={21}
            bounds={frame.bounds}
            view="top"
            focusKey={p.id}
            basemap={basemap}
            image={frame.images[i]}
            features={features}
            liveCamera={liveCamera}
            onFeaturePick={pick}
          >
            {mapLegend && <MapPaneLegend legend={mapLegend} />}
          </ComparisonMap>
          <span className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-4.25rem)] rounded bg-background/95 px-2 py-1 text-xs font-medium leading-tight text-balance">
            {label}
          </span>
        </div>
      ))}
    </div>
  )
}
export default function DroneReview({
  basemap,
  close,
  scenario,
}: {
  basemap: Basemap
  close: () => void
  scenario: Scenario
}) {
  const initialLayer = scenario.testing ? (scenario.lesson.trial.layer ?? 'all') : 'all'
  const [params, setParams] = useSearchParams()
  const plot = plots.find((p) => p.id === params.get('plot')) ?? plots[0]
  const [layer, setLayer] = useState<string>(initialLayer),
    [selected, pick] = useState(''),
    [show, toggle] = useState(true)
  const [previousLayer, setPreviousLayer] = useState(initialLayer)
  if (previousLayer !== initialLayer) {
    setPreviousLayer(initialLayer)
    setLayer(initialLayer)
    toggle(true)
    pick('')
  }
  const rows = useMemo(() => rowsFor(plot, layer), [plot, layer])
  const [placement, setPlacement] = useState<LegendPlacement>('map')
  const keyData: MapKeyData = {
    title: 'Drone tree detections',
    items: legend
      .filter((_, g) => rows.some((r) => r.group === g))
      .map(([label, color]) => ({ label, color, shape: 'dot' })),
  }
  const hasKey = show && keyData.items.length > 0
  const summary = useMemo(
    () =>
      defineTableSource<DisplayRow>({
        id: 'drone',
        label: 'Crown candidates',
        rows,
        exportFileName: plot.id + '-crowns',
        getRowId: (r) => r.id,
        columns: [
          textColumn<DisplayRow>('id', 'ID', (r) => r.id),
          textColumn<DisplayRow>('method', 'Source', (r) => legend[r.group][0]),
          numberColumn<DisplayRow>('h', 'Height m', (r) => r.height),
          textColumn<DisplayRow>('match', 'Combined match', (r) => (r.hit ? 'Yes' : 'No')),
          numberColumn<DisplayRow>('lon', 'Longitude', (r) => r.lon),
          numberColumn<DisplayRow>('lat', 'Latitude', (r) => r.lat),
        ],
      }),
    [plot, rows],
  )
  const table = useMapTable({
    sources: [summary],
    selectedRowId: selected,
    onSelectRow: (r: DisplayRow) => pick(r.id),
    inlineButton: true,
    url: false,
    flyOnSelect: false,
  })
  const row = rows.find((r) => r.id === selected)
  return (
    <LidarToolLayout
      toolId="forsite"
      title="Drone imagery"
      label="Linked drone imagery"
      mobilePeekSubtitle={plot.id}
      table={table}
      reserveMobileSheet
      sidebar={
        <>
          <SidebarSection title="Workshop scenario" subtitle="Northern BC · 2022 · 24 m window">
            <div className="space-y-3 text-xs">
              <ScenarioControls
                scenario={scenario}
                plot={plot.id}
                ready
                result={show ? rows.length + (layer === 'refs' ? ' reference apices' : ' candidates') : 'Dots hidden'}
              >
                <SelectField
                  label="Drone plot"
                  value={plot.id}
                  onChange={(e) => {
                    const next = new URLSearchParams(params)
                    next.set('plot', e.target.value)
                    setParams(next)
                    pick('')
                  }}
                >
                  {plots.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} · {p.percent}% imagery
                    </option>
                  ))}
                </SelectField>
              </ScenarioControls>
              <SelectField
                label="Crown layer"
                value={layer}
                onChange={(e) => {
                  setLayer(e.target.value)
                  pick('')
                }}
              >
                <option value="all">All candidates</option>
                <option value="fine">LiDAR only</option>
                <option value="added">New candidates</option>
                <option value="refs">Reference apices</option>
              </SelectField>
              <CheckboxField label="Show dots" checked={show} onCheckedChange={toggle} />
              {plot.percent < 100 && (
                <InlineAlert tone="info">
                  Drone pixels cover {plot.percent}% of this display window. Gaps show the basemap.
                </InlineAlert>
              )}
              {hasKey && <LegendPlacementField value={placement} onChange={setPlacement} />}
              {hasKey && placement === 'sidebar' && <MapKey legend={keyData} />}
              <ReadoutGrid
                items={[
                  { label: 'Original', value: plot.first.length },
                  { label: 'New LiDAR', value: plot.fine },
                  { label: 'New infrared', value: plot.extra.length - plot.fine },
                  { label: 'Reference', value: plot.ref.length },
                  { label: 'Combined matches', value: plot.ref.filter((r) => r[3]).length },
                ]}
              />
              {row && (
                <div className="rounded-md border p-2">
                  <b>{row.id}</b>
                  <p>
                    {legend[row.group][0]} · {row.height} m
                  </p>
                  <p>{row.hit ? 'Matched' : 'Unmatched'} in the combined test</p>
                  <Button size="sm" variant="ghost" onClick={() => pick('')}>
                    Clear selection
                  </Button>
                </div>
              )}
              <p>
                Select a dot in either map. Matches use one reference apex per detection within 1 m horizontally and 3 m
                in height. First-pass matches are locked.
              </p>
            </div>
          </SidebarSection>
          <SidebarSection title="All 13 plots" subtitle="504 reviewed crowns taller than 5 m">
            <div className="space-y-2 text-xs">
              <p>
                The 1 m grid matched 128 crowns. Finer LiDAR raised that to 257. Adding infrared raised it to 309 but
                reduced F1 from 58.9% to 55.1%.
              </p>
              <p>
                This separate drone test uses no predicted stem limit. The property model covers live trees over 10 m.
                The reference apices come from labelled BorFIT returns. A match cannot establish stem identity.
              </p>
              <p>
                Kruse et al. (2026) ·{' '}
                <a className="underline" href="https://doi.org/10.1594/PANGAEA.980505">
                  BorFIT
                </a>{' '}
                and{' '}
                <a className="underline" href="https://doi.org/10.1594/PANGAEA.995738">
                  orthomosaics
                </a>
                . Haupt et al. (2025) ·{' '}
                <a className="underline" href="https://doi.org/10.1594/PANGAEA.982332">
                  field campaign
                </a>
                . Cropped, reprojected and stretched.{' '}
                <a className="underline" href="https://creativecommons.org/licenses/by/4.0/">
                  CC BY 4.0
                </a>
                .
              </p>
            </div>
          </SidebarSection>
        </>
      }
    >
      <InventoryToolbar
        table={table}
        actions={[{ id: 'back', label: 'All examples', icon: ArrowLeft, iconOrder: 2, menuOrder: 21, onSelect: close }]}
        status={plot.id}
      />
      <Pair
        mapLegend={hasKey && placement === 'map' ? keyData : undefined}
        key={plot.id}
        plot={plot}
        basemap={basemap}
        rows={rows}
        selected={selected}
        pick={pick}
        show={show}
      />
    </LidarToolLayout>
  )
}
