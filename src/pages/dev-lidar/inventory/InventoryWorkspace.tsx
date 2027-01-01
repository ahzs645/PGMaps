import { useSearchParams } from 'react-router-dom'
import { createComparisonLink } from '../comparisons/ComparisonMap'
import { stemPairs, stemThemes } from './stems/themes'
import { changed, StemPanel } from './stems/StemPanel'
import { StemTable } from './stems/StemTable'
import { useStemScans } from './stems/useStemScans'
import { useHybridImport } from './HybridInventory'
import { splitFamily } from './refinement'
import { supportedInventory } from './experimental'
import { SelectField } from '@/components/ui/form-field'
import { InventorySidebar, InventorySidebarTabs } from './InventorySidebar'
import { InventoryActions } from './InventoryActions'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useKeyedState } from '../useKeyedState'
import type { FeatureCollection } from 'geojson'
import { Boxes } from 'lucide-react'
import { ResponsiveToolbar } from '@/components/ui/responsive-toolbar'
import { useMapTable } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { ReadoutGrid } from '@/components/ui/readout-grid'
import { ResultRow } from '@/components/ui/result-list'
import { TabBar } from '@/components/ui/tab-bar'
import { useIsMobile } from '@/hooks/useIsMobile'
import type { Basemap } from '../basemaps'
import { LidarToolLayout } from '../LidarToolLayout'
import { ComparisonMap } from '../comparisons/ComparisonMap'
import { useInventoryData } from './useInventoryData'
import { useInventoryPoints } from './useInventoryPoints'
import { number } from './InventoryDetail'
import { InventoryLegend, INVENTORY_COLOUR_OPTIONS } from './InventoryLegend'
import { InventoryPoints } from './InventoryPoints'
import { InventoryCandidates } from './InventoryCandidates'
import { DEFAULT_CANDIDATE_RANGE, filterCandidates } from './candidateTable'
import { StandTable, MethodTable, ReturnTable } from './InventoryTables'
import { inventoryTableSources } from './inventoryTable'
import { containsTree, drawnPolygon, parseInventoryPolygon, type InventoryPolygon } from './geometry'
import {
  inventoryRows,
  summarizeInventory,
  inventoryMapFeatures,
  INVENTORY_REVIEW_COLOURS,
  INVENTORY_SELECTION_COLOUR,
  INVENTORY_SUPPORT_COLOUR,
} from './summary'
import { DEFAULT_RULES, EMPTY_REVIEW, type InventoryData, type InventoryRules, type TreeReview } from './types'
import { parseReviews, reviewManifest } from './reviews'

const REVIEW_QUEUE: TreeReview['status'][] = ['unreviewed', 'split', 'merged', 'excluded', 'accepted']
const TABLE_TABS = [
  { value: 'stand', label: 'Stand & size classes' },
  { value: 'candidates', label: 'Candidates' },
  { value: 'stems', label: 'Stem checks' },
  { value: 'compare', label: 'Compare methods' },
  { value: 'returns', label: 'Return structure' },
  { value: 'review', label: 'Review queue' },
] as const
type TableTab = (typeof TABLE_TABS)[number]['value']

export function InventoryWorkspace({ basemap, sourceSha }: { basemap: Basemap; sourceSha?: string }) {
  const { data, error, retry, warning } = useInventoryData(sourceSha)
  const hybrid = useHybridImport(basemap)
  if (!data && hybrid.viewer) return hybrid.viewer
  if (!data)
    return (
      <LidarToolLayout
        toolId="inventory"
        mobilePeekSubtitle={error ? 'Could not load' : 'Loading…'}
        sidebar={
          <p className="p-4 text-sm text-muted-foreground">The controls appear once the inventory has loaded.</p>
        }
      >
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto bg-background p-6">
          <InlineAlert
            className="w-full max-w-md"
            tone={error ? 'error' : 'info'}
            loading={!error}
            title={error ? 'Could not load the inventory' : undefined}
          >
            {error || 'Loading the completed inventory comparison…'}
          </InlineAlert>
          {error && <Button onClick={retry}>Retry inventory</Button>}
          <ResponsiveToolbar label="Inventory actions" moreLabel="More inventory actions" actions={hybrid.actions} />
          {hybrid.alert}
        </div>
      </LidarToolLayout>
    )
  return (
    <>
      {warning && (
        <p role="status" className="text-xs">
          {warning}
        </p>
      )}
      <InventoryViews data={data} basemap={basemap} hybrid={hybrid} />
    </>
  )
}
export function InventoryViews({
  data,
  basemap,
  hybrid,
}: {
  data: InventoryData
  basemap: Basemap
  hybrid?: ReturnType<typeof useHybridImport>
}) {
  const mobile = useIsMobile()
  const [params] = useSearchParams()
  const startStems = params.get('stems') === '1'
  const scans = useStemScans(data)
  const [method, setMethod] = useState('foresttools-base'),
    [areaId, setAreaId] = useState(
      startStems
        ? 'all'
        : ([...data.support.features].sort(
            (a, b) => Number(b.properties?.returns ?? 0) - Number(a.properties?.returns ?? 0),
          )[0].properties?.id as string),
    ),
    [custom, setCustom] = useState<InventoryPolygon | null>(null),
    [drawing, setDrawing] = useState(false),
    [vertices, setVertices] = useState<[number, number][]>([]),
    [message, setMessage] = useState(''),
    [colour, setColour] = useState(startStems ? 'stemDelta' : 'height'),
    [sideTab, setSideTab] = useState(startStems ? 'stems' : 'tree'),
    [tableTab, setTableTab] = useState<TableTab>(startStems ? 'stems' : 'stand'),
    [showPoints, setShowPoints] = useState(!mobile && !startStems),
    [panel, setPanel] = useState(true),
    [rules, setRules] = useState<InventoryRules>(DEFAULT_RULES),
    [search, setSearch] = useState(''),
    [fit, setFit] = useState(0)
  const processing = useMemo(() => supportedInventory(data, method), [data, method])
  const storageKey = `pgmaps-inventory-review-${data.run_id}`
  const [initial] = useState(() => {
    try {
      const stored = localStorage.getItem(storageKey)
      return { reviews: stored ? parseReviews(JSON.parse(stored), data) : {}, blocked: false }
    } catch {
      return { reviews: {}, blocked: true }
    }
  })
  const storageBlocked = initial.blocked
  const [reviews, setReviews] = useState<Record<string, TreeReview>>(initial.reviews)
  useEffect(() => {
    if (storageBlocked) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(reviewManifest(data, reviews)))
    } catch {
      setMessage('Browser storage unavailable; download the review manifest to retain changes.')
    }
  }, [reviews, data, storageKey, storageBlocked])
  const polygon =
    custom ?? (areaId === 'all' ? null : (processing.support.features.find((f) => f.properties?.id === areaId) ?? null))
  const rows = useMemo(
    () => inventoryRows(data, method, rules, reviews, polygon, scans.fits),
    [data, method, rules, reviews, polygon, scans.fits],
  )
  // Keep the all-core counts in the comparison link, but start close enough
  // to see a disagreement. Normal inventory links retain the busiest core.
  // An empty string follows the first eligible row. Null is a deliberate clear.
  const [selected, setSelected] = useState<string | null>(() =>
    startStems ? ((rows.find(changed) ?? rows.find((r) => r.stem.delta !== null))?.tree.properties.id ?? '') : '',
  )
  const [focus, setFocus] = useState(selected ?? '')
  const [range, setRange] = useKeyedState(method, () => DEFAULT_CANDIDATE_RANGE)
  const candidates = useMemo(() => filterCandidates(rows, range), [rows, range])
  // Only the display, its map table and navigation follow a linked range.
  // Inventory totals, method comparisons and inventory exports retain their full scope.
  const mapRows = tableTab === 'candidates' && range.linked ? candidates.rows : rows
  const lookup = useMemo(() => {
    const query = search.trim()
    if (!query.includes(':')) return null
    const p = data.crowns.features.find(({ properties: p }) => p.id === query || p.local_id === query)?.properties
    if (!p || rows.some((r) => r.tree.properties.id === p.id)) return null
    if (custom && !containsTree(custom, p.lon, p.lat)) return { p, reason: 'Outside the drawn boundary' }
    if (p.height_m < rules.minHeight || (p.point_count != null && p.point_count < rules.minPoints))
      return { p, reason: 'Hidden by the height or point filter' }
    return { p, reason: drawing ? 'Finish drawing before switching candidates' : '' }
  }, [data, search, rows, custom, rules, drawing])
  const chosen = rows.find((r) => r.tree.properties.id === selected)
  const active =
    selected === null || (chosen && !mapRows.includes(chosen))
      ? null
      : (chosen ?? (sideTab === 'stems' ? mapRows.find((r) => r.stem.delta !== null) : undefined) ?? mapRows[0] ?? null)
  const stems = useMemo(
    () =>
      rows.map((r) => ({
        id: r.tree.properties.id,
        label: r.tree.properties.chunk + ' / #' + r.tree.properties.label,
        stem: r.stem,
        review: r.review,
      })),
    [rows],
  )
  const activeId = active?.tree.properties.id ?? ''
  const related = useMemo(
    () =>
      active
        ? splitFamily(data, active.tree.properties).filter(
            (p) => p.height_m >= rules.minHeight && containsTree(polygon, p.lon, p.lat),
          )
        : [],
    [active, data, polygon, rules.minHeight],
  )
  const totals = useMemo(() => summarizeInventory(rows, processing, polygon, rules), [rows, processing, polygon, rules])
  const pair = stemPairs[colour]
  const maps = useMemo(
    () => (pair?.maps ?? [colour]).map((key) => ({ key, features: inventoryMapFeatures(mapRows, key, activeId) })),
    [activeId, mapRows, colour, pair],
  )
  const pointView = showPoints && !pair
  const refs = useMemo<FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: [
        ...processing.support.features.map((f) => ({
          ...f,
          properties: { ...f.properties, colour: INVENTORY_SUPPORT_COLOUR },
        })),
        ...(polygon
          ? [
              {
                ...polygon,
                properties: { id: 'Inventory selection', colour: INVENTORY_SELECTION_COLOUR },
              },
            ]
          : []),
        ...vertices.map((p, i) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: p },
          properties: { id: `draw-${i}`, colour: INVENTORY_SELECTION_COLOUR },
        })),
        ...(vertices.length > 1
          ? [
              {
                type: 'Feature' as const,
                geometry: { type: 'LineString' as const, coordinates: vertices },
                properties: { id: 'Drawing boundary', colour: INVENTORY_SELECTION_COLOUR },
              },
            ]
          : []),
      ],
    }),
    [processing.support, polygon, vertices],
  )
  const bounds = useMemo<[number, number, number, number]>(() => {
    if (!polygon) return data.bounds
    const c =
      polygon.geometry.type === 'Polygon' ? polygon.geometry.coordinates.flat() : polygon.geometry.coordinates.flat(2)
    return [
      Math.min(...c.map((p) => p[0])),
      Math.min(...c.map((p) => p[1])),
      Math.max(...c.map((p) => p[0])),
      Math.max(...c.map((p) => p[1])),
    ]
  }, [polygon, data.bounds])
  const target = rows.find((r) => r.tree.properties.id === focus)?.tree.properties
  const centre = useMemo<[number, number]>(
    () => (target ? [target.lon, target.lat] : [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2]),
    [bounds, target],
  )
  const frameKey = pair ? [...bounds, target?.id, fit].join('/') : null
  const liveCamera = useMemo(() => (frameKey ? createComparisonLink() : undefined), [frameKey])
  const points = useInventoryPoints(data, pointView ? (active?.tree ?? null) : null)
  const choose = useCallback(
    (id: string) => {
      setSelected(id)
      if (sideTab !== 'stems' || tableTab === 'candidates') setSideTab('tree')
      if (!mobile || tableTab !== 'candidates') setPanel(true)
    },
    [mobile, sideTab, tableTab],
  )
  const openStem = (id: string) => {
    setSideTab('stems')
    setPanel(true)
    setSelected(id)
    setFocus(id)
    setFit((n) => n + 1)
  }
  const switchTab = (value: string) => {
    setSideTab(value)
    if (value === 'stems') {
      if (!stemThemes[colour] && !pair) setColour('stemDelta')
      setShowPoints(false)
      setTableTab('stems')
    }
  }
  const paint = (value: string) => {
    setColour(value)
    if (stemThemes[value] || stemPairs[value]) {
      setSideTab('stems')
      setTableTab('stems')
      setShowPoints(false)
    }
  }
  const patch = (p: Partial<InventoryRules>) => setRules((old) => ({ ...old, ...p }))
  const review = (p: Partial<TreeReview>) => {
    if (!active) return
    setReviews((old) => ({
      ...old,
      [active.tree.properties.id]: { ...EMPTY_REVIEW, ...old[active.tree.properties.id], ...p },
    }))
  }
  const file = async (selectedFile: File, kind: 'polygon' | 'reviews') => {
    try {
      if (selectedFile.size > 2_000_000) throw Error('Use a file smaller than 2 MB')
      const text = await selectedFile.text()
      if (kind === 'polygon') {
        setCustom(parseInventoryPolygon(text))
        setAreaId('custom')
        setDrawing(false)
        setVertices([])
        setSelected('')
        setFocus('')
      } else setReviews(parseReviews(JSON.parse(text), data))
      setMessage('')
    } catch (e) {
      setMessage(String(e))
    }
  }
  const finish = () => {
    try {
      setCustom(drawnPolygon(vertices))
      setAreaId('custom')
      setDrawing(false)
      setVertices([])
      setSelected('')
      setFocus('')
      setMessage('')
    } catch (e) {
      setMessage(String(e))
    }
  }
  const name = data.methods.find((m) => m.id === method)!.name
  const tableSources = useMemo(() => inventoryTableSources(mapRows, name), [mapRows, name])
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: active?.tree.properties.id ?? null,
    onSelectRow: (row, source) => choose(source.getRowId(row)),
    // The LiDAR page writes its URL outside the router, and this map is not a shared `Map`
    // that could host `MapTableBridge`, so rows select without moving the camera.
    url: false,
    flyOnSelect: false,
    inlineButton: true,
  })
  if (hybrid?.viewer) return hybrid.viewer
  return (
    <LidarToolLayout
      toolId="inventory"
      subtitle={`${name} · run-scoped IDs from the original points`}
      label="Tree inventory workspace"
      table={table}
      sidebarOpen={panel}
      onSidebarOpenChange={setPanel}
      mobilePeekSubtitle={`${totals.candidates} candidates · ${number(totals.covered_ha, 3)} ha`}
      reserveMobileSheet
      metadata={<InventorySidebarTabs sideTab={sideTab} setSideTab={switchTab} />}
      sidebar={
        <>
          <SidebarSection title="Inventory" subtitle="Preliminary detected candidates · not a census">
            <div className="space-y-2">
              <SelectField
                label="Method"
                aria-label="Inventory method"
                value={method}
                onChange={(e) => {
                  const next = supportedInventory(data, e.target.value)
                  if (!custom && areaId !== 'all' && !next.support.features.some((f) => f.properties?.id === areaId))
                    setAreaId('all')
                  setMethod(e.target.value)
                  setSelected('')
                  setFocus('')
                }}
              >
                {data.methods.map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.name}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label="Area"
                aria-label="Inventory area preset"
                value={custom ? 'custom' : areaId}
                onChange={(e) => {
                  setAreaId(e.target.value)
                  setCustom(null)
                  setVertices([])
                  setDrawing(false)
                  setSelected('')
                  setFocus('')
                }}
              >
                <option value="all">All {processing.support.features.length} processed cores</option>
                {processing.support.features.map((f) => (
                  <option value={String(f.properties?.id)} key={String(f.properties?.id)}>
                    Core {String(f.properties?.id)} · 0.25 ha
                  </option>
                ))}
                {custom && <option value="custom">User polygon</option>}
              </SelectField>
              <SelectField
                label="Colour"
                aria-label="Inventory map colour"
                value={colour}
                onChange={(e) => paint(e.target.value)}
              >
                {INVENTORY_COLOUR_OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </SelectField>
            </div>
          </SidebarSection>
          {sideTab === 'stems' ? (
            <div role="tabpanel" id="inventory-side-panel-stems" aria-labelledby="inventory-side-tab-stems">
              <SidebarSection title="Stem comparison">
                <StemPanel
                  items={stems}
                  selected={activeId}
                  pick={openStem}
                  review={review}
                  scans={scans}
                  factor={rules.dbhFactor}
                  zoom={() => openStem(activeId)}
                />
              </SidebarSection>
            </div>
          ) : (
            <>
              <section className="border-b border-border px-4 py-3" aria-label="Inventory summary">
                <ReadoutGrid
                  className="min-w-[16rem] flex-1"
                  minColumnWidth="10rem"
                  items={[
                    { label: 'Candidates', value: totals.candidates },
                    {
                      label: 'Supported',
                      title: 'Supported (processed) area',
                      value: `${number(totals.covered_ha, 3)} ha`,
                    },
                    {
                      label: 'Density',
                      title: 'Candidates per supported hectare',
                      value: `${number(totals.trees_ha)} /ha`,
                    },
                    totals.coverage < 0.999 && {
                      label: 'Covered',
                      title: 'Share of the requested area that was processed',
                      value: `${number(totals.coverage * 100)}%`,
                      tone: 'warning',
                    },
                    totals.coverage < 0.999 && {
                      label: 'Unprocessed',
                      value: `${number(totals.requested_ha - totals.covered_ha, 3)} ha`,
                      tone: 'warning',
                    },
                    {
                      label: 'Merch. known',
                      title: 'Known modelled merchantable volume',
                      value: `${number(totals.merchant_m3, 2)} m³`,
                    },
                    { label: 'Volume known', value: `${totals.known_volume}/${totals.candidates}` },
                    {
                      label: 'Recovered',
                      title: 'Recovered-volume scenario',
                      value: `${number(totals.recovered_m3, 2)} m³`,
                    },
                  ]}
                />
              </section>
              <InventorySidebar
                data={processing}
                sideTab={sideTab}
                rows={mapRows}
                choose={choose}
                related={related}
                core={points.core}
                visible={(p) =>
                  p.height_m >= rules.minHeight &&
                  (p.point_count == null || p.point_count >= rules.minPoints) &&
                  containsTree(custom, p.lon, p.lat)
                }
                compare={(p) => {
                  setMethod(p.method)
                  choose(p.id)
                }}
                active={active}
                review={review}
                rules={rules}
                patch={patch}
                totals={totals}
                lookup={lookup}
                openLookup={() => {
                  if (!lookup || lookup.reason) return
                  const { p } = lookup
                  if (!custom && areaId !== 'all') setAreaId(p.chunk)
                  setMethod(p.method)
                  setSearch('')
                  choose(p.id)
                }}
                search={search}
                setSearch={setSearch}
              />
            </>
          )}
        </>
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <InventoryActions
          drawing={drawing}
          setDrawing={setDrawing}
          setVertices={setVertices}
          setMessage={setMessage}
          vertices={vertices}
          finish={finish}
          file={file}
          custom={custom}
          setCustom={setCustom}
          setAreaId={setAreaId}
          setSelected={setSelected}
          fit={() => {
            setFocus('')
            setFit((n) => n + 1)
          }}
          rows={rows}
          data={processing}
          rules={rules}
          polygon={polygon}
          reviews={reviews}
          totals={totals}
          table={table}
          tools={[
            ...(hybrid?.actions ?? []),
            {
              id: 'points',
              label: 'Points & profile',
              icon: Boxes,
              iconOrder: 6,
              menuOrder: 12,
              pressed: pointView,
              onSelect: () => {
                if (pair) setColour(pair.maps[1])
                setShowPoints(!pointView)
              },
            },
          ]}
        />
        {hybrid?.alert}
        {storageBlocked && (
          <InlineAlert tone="warning">
            Saved reviews are unavailable for this version. Download new reviews to retain them.
          </InlineAlert>
        )}
        {message && (
          <div role="status" className="shrink-0 border-b p-2">
            <InlineAlert tone="warning">{message}</InlineAlert>
          </div>
        )}
        <div className="flex min-h-[180px] flex-1 flex-col overflow-y-auto md:flex-row lg:overflow-hidden">
          <div
            className={
              pair
                ? 'grid min-h-0 min-w-0 flex-1 grid-rows-2 gap-px bg-border md:grid-cols-2 md:grid-rows-1'
                : 'relative min-h-0 min-w-0 flex-1 max-md:min-h-[220px]'
            }
          >
            {maps.map(({ key, features }, i) => (
              <div key={i} className="relative h-full min-h-0 min-w-0 overflow-hidden bg-background">
                <ComparisonMap
                  label={pair ? stemThemes[key].title : 'Tree inventory crown map'}
                  pane={pair ? (i === 0 ? 'primary' : 'secondary') : undefined}
                  liveCamera={liveCamera}
                  centre={centre}
                  bounds={target ? undefined : bounds}
                  focusKey={`inventory-${areaId}-${fit}-${target?.id ?? ''}`}
                  zoom={20}
                  view="top"
                  basemap={basemap}
                  features={features}
                  references={refs}
                  drawing={drawing}
                  onMapClick={(p) => {
                    if (drawing) setVertices((v) => [...v, p])
                  }}
                  onFeaturePick={choose}
                  overlayOpacity={stemThemes[key] ? 0.8 : 0.55}
                />
                {pair && (
                  <span
                    data-pane-title
                    className="pointer-events-none absolute left-2 top-2 rounded bg-background/95 px-2 py-1 text-xs font-medium shadow"
                  >
                    {stemThemes[key].title}
                  </span>
                )}
                <InventoryLegend colour={key} />
              </div>
            ))}
          </div>
          {pointView && (
            <div
              className={`w-full shrink-0 md:w-[38%] md:min-w-[240px] md:max-w-[420px] ${active ? 'max-md:h-[510px]' : ''}`}
            >
              {active ? (
                <InventoryPoints
                  crop={points.crop}
                  error={points.error}
                  retry={points.retry}
                  basemap={basemap}
                  neural={method === 'sat' || method === 'forainet' || method.startsWith('fora-')}
                />
              ) : (
                <p className="p-3 text-xs" role="status">
                  Select a candidate to inspect its returns.
                </p>
              )}
            </div>
          )}
        </div>
        <section
          className={`flex shrink-0 flex-col overflow-hidden border-t ${tableTab === 'candidates' ? 'h-[clamp(210px,32dvh,330px)]' : 'h-[25dvh] min-h-[130px] max-h-[300px]'}`}
          aria-label="Inventory summary tables"
        >
          <TabBar
            label="Inventory result table"
            idPrefix="inventory-table"
            variant="underline"
            className="shrink-0 px-1"
            value={tableTab}
            onChange={(t) => {
              if (t === 'stems') {
                switchTab('stems')
                setPanel(true)
              } else setTableTab(t)
            }}
            options={TABLE_TABS}
          />
          <div
            role="tabpanel"
            id={`inventory-table-panel-${tableTab}`}
            aria-labelledby={`inventory-table-tab-${tableTab}`}
            className="min-h-0 flex-1 overflow-auto p-2"
          >
            {tableTab === 'stand' ? (
              <StandTable rows={rows} area={totals.covered_ha} />
            ) : tableTab === 'candidates' ? (
              <InventoryCandidates
                rows={candidates.rows}
                total={rows.length}
                range={range}
                invalid={candidates.invalid}
                onRange={setRange}
                active={active}
                onSelect={choose}
                onClear={() => setSelected(null)}
              />
            ) : tableTab === 'stems' ? (
              <StemTable items={stems} selected={activeId} pick={openStem} />
            ) : tableTab === 'compare' ? (
              <MethodTable
                data={data}
                method={method}
                rules={rules}
                reviews={reviews}
                polygon={polygon}
                fits={scans.fits}
              />
            ) : tableTab === 'returns' ? (
              <ReturnTable core={points.core} polygon={polygon} />
            ) : (
              <div className="space-y-2">
                <div className="grid overflow-hidden rounded-md border sm:grid-cols-2 lg:grid-cols-5">
                  {REVIEW_QUEUE.map((status) => (
                    <ResultRow
                      key={status}
                      className="py-2"
                      dotColor={INVENTORY_REVIEW_COLOURS[status]}
                      title={status}
                      // A string, so a zero count still shows.
                      trailing={String(rows.filter((r) => r.review.status === status).length)}
                      onClick={() => {
                        setSearch(status)
                        setSideTab('list')
                        setPanel(true)
                      }}
                    />
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Select a category to open the searchable review list. Decisions, entered diameters and notes persist
                  locally and export in a source/run-scoped manifest.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </LidarToolLayout>
  )
}
