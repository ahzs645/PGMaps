import { lazy, Suspense, useMemo, useState } from 'react'
import {
  MapKey,
  MapPaneLegend,
  LegendPlacementField,
  type MapKeyData,
  type LegendPlacement,
} from '@/components/ui/map-key'
import { ArrowLeft, FolderOpen, Trees } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { Atom } from 'effect/reactivity'
import type { ToolbarAction } from '@/components/ui/responsive-toolbar'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ReadoutGrid } from '@/components/ui/readout-grid'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { shownRead } from '@/lib/state/results'
import { readHybridAtom } from '../state/web/hybrid'
import { LidarToolLayout } from '../LidarToolLayout'
import { ComparisonMap } from '../comparisons/ComparisonMap'
import type { Basemap } from '../basemaps'
import { InventoryToolbar } from './InventoryToolbar'
import { themes, colour, standSummary, type HybridData, type HybridCell } from './hybrid'

const PropertyWorkspace = lazy(() => import('./property/PropertyWorkspace'))
export function useHybridImport(basemap: Basemap) {
  const [params, setParams] = useSearchParams()
  function toggle(open: boolean) {
    const next = new URLSearchParams(params)
    if (open) next.set('property', '1')
    else next.delete('property')
    setParams(next)
  }
  const [result, read] = useOwnedRun(readHybridAtom)
  const { data, error } = shownRead(result)
  const actions: ToolbarAction[] = [
    {
      id: 'property',
      label: 'Property inventory',
      icon: Trees,
      variant: 'default',
      iconOrder: 10,
      menuOrder: 15,
      onSelect: () => toggle(true),
    },
    {
      id: 'hybrid',
      label: result.waiting ? 'Reading inventory…' : 'Open hybrid inventory',
      icon: FolderOpen,
      menuOrder: 4,
      disabled: result.waiting,
      file: { label: 'Open PGMaps hybrid inventory JSON', accept: '.json', onFiles: ([f]) => read(f) },
    },
  ]
  return {
    actions,
    alert: error && <InlineAlert tone="error">{error}</InlineAlert>,
    viewer:
      params.get('property') === '1' ? (
        <Suspense
          fallback={
            <InlineAlert tone="info" loading>
              Opening property inventory…
            </InlineAlert>
          }
        >
          <PropertyWorkspace basemap={basemap} close={() => toggle(false)} />
        </Suspense>
      ) : data ? (
        <HybridInventory data={data} basemap={basemap} close={() => read(Atom.Reset)} />
      ) : null,
  }
}
const fields = [
  ['area_ha', 'Area (ha)'],
  ['valid_ha', 'Valid (ha)'],
  ['detected', 'Detected crowns'],
  ['TOT_STEM_GT_10m', 'Modelled stems >10 m'],
  ['SPH_GT_10m', 'Hybrid stems/ha'],
  ['aba_sph', 'Area model stems/ha'],
  ['suppressed_ha', 'Suppressed/ha'],
  ['unlinked_ha', 'Unlinked/ha'],
  ['unlinked_suppressed_ha', 'Unlinked suppressed/ha'],
  ['SPH_MERCH', 'Merch. stems/ha'],
  ['TOT_STEM_MERCH', 'Merch. stems'],
  ['Basal_Area_Ha', 'Basal area (m²/ha)'],
  ['AV_DIAM', 'Mean DBH (cm)'],
  ['QMD', 'QMD (cm)'],
  ['Top_Height', 'Top (m)'],
  ['LoreyHt', 'Lorey (m)'],
  ['MAX_HT', 'Donor max (m)'],
  ['GROSS_MVOL_PRED_HA', 'Gross (m³/ha)'],
  ['DWB_Factor', 'Retained fraction'],
  ['NET_MVOL_PRED_HA', 'Net (m³/ha)'],
  ['NET_VOL_TREE', 'Net (m³/stem)'],
  ['logs', 'Candidate logs'],
  ['paid', 'Paid (m³)'],
  ['trim', 'Trim (m³)'],
  ['residual', 'Residual (m³)'],
  ['cad', 'Scenario CAD'],
] as const
const columns = [
  textColumn<HybridCell>('id', 'Hexagon', (r) => r.id),
  textColumn<HybridCell>('stand', 'Stand', (r) => r.stand),
  textColumn<HybridCell>('outside', 'Range', (r) => (r.outside ? 'Outside' : 'Within')),
  textColumn<HybridCell>('mix', 'VRI context', (r) => r.SPECIES_LABEL),
  ...fields.map(([key, title]) => numberColumn<HybridCell>(key, title, (r) => r[key])),
]
function HybridInventory({ data, basemap, close }: { data: HybridData; basemap: Basemap; close: () => void }) {
  const [id, select] = useState(data.cells[0].properties.id)
  const [key, setKey] = useState<string>('outside')
  const [outlines, setOutlines] = useState(true)
  const standLayer = useMemo(() => ({ type: 'FeatureCollection' as const, features: data.stands }), [data.stands])
  const theme = themes.find((x) => x.key === key) ?? themes[0]
  const [placement, setPlacement] = useState<LegendPlacement>('map')
  const legend: MapKeyData = {
    title: theme.title,
    items: theme.palette.map((color, i) => ({
      color,
      label:
        key === 'outside'
          ? ['Within', 'Outside'][i]
          : i < theme.breaks.length
            ? '≤ ' + theme.breaks[i]
            : '> ' + theme.breaks.at(-1),
    })),
  }
  if (key !== 'outside') legend.items.push({ label: 'Unknown', color: '#94a3b8' })
  const { bounds } = data
  const features = useMemo(
    () =>
      data.cells.map((c) => ({
        ...c,
        properties: { id: c.properties.id, colour: colour(c.properties, theme), selected: c.properties.id === id },
      })),
    [data, theme, id],
  )
  const sources = useMemo(
    () => [
      defineTableSource<HybridCell>({
        id: 'hybrid',
        label: 'Hybrid hexagons',
        shape: 'fill',
        rows: data.cells.map((c) => c.properties),
        columns,
        getRowId: (r) => r.id,
        exportFileName: 'hybrid-hexagons',
      }),
    ],
    [data],
  )
  const table = useMapTable({
    sources,
    selectedRowId: id,
    onSelectRow: (r, s) => select(s.getRowId(r)),
    url: false,
    flyOnSelect: false,
    inlineButton: true,
  })
  const p = (data.cells.find((c) => c.properties.id === id) ?? data.cells[0]).properties
  const stand = useMemo(() => standSummary(data.cells, p.stand), [data.cells, p.stand])
  const calibration = data.calibration
  return (
    <LidarToolLayout
      toolId="inventory"
      label="Hybrid inventory"
      subtitle="BC research scenario"
      table={table}
      mobilePeekSubtitle={p.id + ' · ' + p.stand}
      reserveMobileSheet
      sidebar={
        <>
          <SidebarSection
            title="Hybrid inventory"
            subtitle={data.cells.length + ' hexagons · ' + data.stands.length + ' proposed stands'}
          >
            <SelectField label="Map attribute" value={key} onChange={(e) => setKey(e.target.value)}>
              {themes.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.title}
                </option>
              ))}
            </SelectField>
            <LegendPlacementField value={placement} onChange={setPlacement} />
            {placement === 'sidebar' && <MapKey legend={legend} />}
            <CheckboxField label="Show proposed stands" checked={outlines} onCheckedChange={setOutlines} />
            <p className="text-xs text-muted-foreground">
              Cyan lines group adjoining cells by species mix, density and top height. These are proposed forest stands.
              Survey and harvest boundaries require separate verification.
            </p>
            {calibration && (
              <p className="text-xs text-muted-foreground">
                {calibration.plots} calibration plots ·{' '}
                {calibration.method === 'Forest' ? 'Tree ensemble' : 'Weighted neighbours'} · {calibration.links}{' '}
                tentative diameter links
              </p>
            )}
          </SidebarSection>
          <SidebarSection
            title={'Proposed stand ' + p.stand}
            subtitle={stand.count + ' cells · ' + stand.area.toFixed(2) + ' ha'}
          >
            <ReadoutGrid
              minColumnWidth="11rem"
              items={[
                { label: 'Valid area', value: stand.valid.toFixed(3) + ' ha' },
                { label: 'Outside calibration', value: stand.flagged.toFixed(3) + ' ha' },
                { label: 'Expected stems >10 m', value: stand.total.toFixed(1) },
                { label: 'Net scenario on valid area', value: stand.net.toFixed(1) + ' m³' },
              ]}
            />
          </SidebarSection>
          <SidebarSection title={p.id + ' · ' + p.stand} subtitle={'VRI composition · ' + p.SPECIES_LABEL}>
            <InlineAlert tone={p.outside ? 'warning' : 'info'}>
              {p.outside ? 'Outside calibration range. ' : 'Within individual input ranges. '}Expected stems have no
              assigned positions. Logs and illustrative CAD use detected candidates only.
            </InlineAlert>
            <ReadoutGrid
              minColumnWidth="11rem"
              items={fields.map(([k, label]) => ({
                label,
                value:
                  p[k]?.toLocaleString(undefined, {
                    maximumFractionDigits: k === 'valid_ha' || k === 'area_ha' ? 5 : 3,
                  }) ?? '—',
              }))}
            />
          </SidebarSection>
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <InventoryToolbar
          table={table}
          actions={[
            { id: 'back', label: 'Back to crowns', icon: ArrowLeft, iconOrder: 2, menuOrder: 21, onSelect: close },
          ]}
          status="Select a hexagon to inspect the cell and its proposed stand"
        />
        <div className="relative min-h-[180px] flex-1">
          <ComparisonMap
            label="Hybrid inventory hexagons"
            centre={[(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]}
            bounds={bounds}
            focusKey="hybrid"
            view="top"
            basemap={basemap}
            features={{ type: 'FeatureCollection', features }}
            references={outlines ? standLayer : undefined}
            onFeaturePick={select}
            overlayOpacity={0.78}
          >
            {placement === 'map' && <MapPaneLegend legend={legend} />}
          </ComparisonMap>
        </div>
      </div>
    </LidarToolLayout>
  )
}
