import { EMPTY_REVIEW, type TreeReview } from '../types'
import { useMatchedStems } from '../stems/useStemScans'
import { StemPanel } from '../stems/StemPanel'
import { useMemo, useState, useEffect } from 'react'
import { ArrowLeft, Check, Download, Eraser, Layers, Maximize, PenLine, Save, Trees, Undo2, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { MapKey, LegendPlacementField, type LegendPlacement } from '@/components/ui/map-key'
import { calculator } from './biomass'
import { Atom } from 'effect/reactivity'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { useSaveAs } from '@/components/ui/save-as-button'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { useMapSketch } from '@/components/ui/map-sketch'
import { defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { shownRead } from '@/lib/state/results'
import { META_CHM_CREDIT } from '@/lib/forestry/canopy/metaChm'
import { downloadBlob } from '@/lib/download'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import { parcelFile, vegetationFile } from './province'
import { inventoryRunAtom, boundaryAtom } from '../../state/web/property'
import { LidarToolLayout } from '../../LidarToolLayout'
import type { Basemap } from '../../basemaps'
import { InventoryToolbar } from '../InventoryToolbar'
import { drawnPolygon } from '../geometry'
import { frame, projected, examples, exampleShape, area, type Shape, type XY } from './grid'
import { defaults, withStemEvidence, type Inventory } from './inventory'
import type { Source } from './sources'
import { PropertyMap, propertyLegend } from './PropertyMap'
import { panels, themes } from './themes'
import { terrain, pixel, profile, watershed } from './terrain'
import { ReviewPanel } from './ReviewPanel'
import { HybridGuide } from './HybridGuide'
import { availableSearch, type Search } from './recovery'
import { workshopPath } from './lessons'
import { quesnelCrownKey, quesnelReplayCentre, quesnelReplayUrl } from './quesnelLink'
import { ScenarioControls, type Scenario } from './ScenarioControls'
import { archive, reviewRow, treeRow, cellRow, standRows, type Row } from './reports'
import { Results, RouteStats, fmt, StockReadout, scenarioResult } from './Results'
import { FilesHere, Parameters } from './Inputs'

function tables(data: Inventory, method: Search) {
  const source = (id: string, label: string, rows: Row[]) =>
    defineTableSource<Row>({
      id,
      label,
      rows,
      exportFileName: 'property-' + id,
      getRowId: (r) => String(r.id),
      columns: Object.keys(rows[0] ?? {}).map((k) =>
        rows.some((r) => typeof r[k] === 'string')
          ? textColumn<Row>(k, k, (r) => String(r[k] ?? ''))
          : numberColumn<Row>(k, k, (r) => r[k] as number | null),
      ),
    })
  return [
    source('cells', 'Inventory cells', data.cells.map(cellRow)),
    source('stands', 'Proposed stands', standRows(data)),
    source(
      'crowns',
      'Candidate trees',
      data.cells.flatMap((c) => c.trees.map(treeRow)),
    ),
    source(
      'review',
      'Review candidates',
      (data.review[method] ?? []).map((p) => reviewRow(p, method)),
    ),
  ].filter((s) => s.columns.length)
}

export default function PropertyWorkspace({
  basemap,
  close,
  scenario,
}: {
  basemap: Basemap
  close: () => void
  scenario?: Scenario
}) {
  const { lesson, site = examples[0], testing = false } = scenario ?? {}
  const trial = testing ? lesson?.trial : undefined
  const [runState, run] = useOwnedRun(inventoryRunAtom),
    [readState, read] = useOwnedRun(boundaryAtom)
  const { data: original, error } = shownRead(runState),
    boundary = shownRead(readState)
  const scans = useMatchedStems(original)
  const [reviews, setReviews] = useState<Record<string, TreeReview>>({})
  const data = useMemo(
    () => (original ? withStemEvidence(original, reviews, scans.fits) : null),
    [original, reviews, scans.fits],
  )
  const stemItems = useMemo(
    () =>
      data?.cells.flatMap((c) =>
        c.trees.map((t) => ({ id: t.key, label: t.key, stem: t.stem, review: t.observations })),
      ) ?? [],
    [data],
  )
  // Each workshop link opens one named public run. The same owned worker
  // handles cancellation and file-based reruns in the property workspace.
  const initialSettings = useMemo(
    () => ({ ...defaults, squares: lesson?.id === 'inventory', ...trial?.settings }),
    [lesson, trial?.settings],
  )
  useEffect(() => {
    if (lesson) run({ source: site.value, shape: exampleShape(site), settings: initialSettings, vri: false })
  }, [lesson, run, site, initialSettings])
  const [draft, setDraft] = useState<Shape>(() => exampleShape(site))
  const shape = boundary.data ?? draft
  const [source, setSource] = useState<Source>(site.value),
    [settings, setSettings] = useState(initialSettings)
  const [surface, setSurface] = useState<File>(),
    [ground, setGround] = useState<File>()
  const [layer, setLayer] = useState<File>(),
    [point, setPoint] = useState<XY>()
  const [vri, setVri] = useState(false),
    [parameters, showSettings] = useState(false),
    [lookup, showLookup] = useState(false)
  const [params] = useSearchParams()
  const preset = params.get('stock')
  const [preference, prefer] = useState<Search>('fine')
  const method = data ? availableSearch(data.review, preference) : preference
  const initialMode = trial?.mode ?? lesson?.mode ?? (!lesson && preset === 'carbon' ? 'carbonOverlay' : 'net')
  const initialGroup =
    !lesson && params.get('stems') === '1'
      ? 'stemChecks'
      : trial?.mode
        ? 'single'
        : (trial?.group ?? lesson?.group ?? (!lesson && preset === 'biomass' ? 'stocks' : 'single'))
  const [mode, setMode] = useState(initialMode),
    [group, setGroup] = useState(initialGroup),
    [selected, pick] = useState('')
  const [custom, setCustom] = useState(false)
  const [opened, setOpened] = useState(false)
  if (data && lesson && !opened) {
    setOpened(true)
    const peak = params.get('peak')
    if (lesson.id === 'search') {
      const centre = params.get('crown')
      if (site.value === 'quesnel' && centre) pick(quesnelCrownKey(data.cells, centre) ?? '')
      else if (peak && data.review[method]?.some((p) => p.key === peak)) pick(peak)
    }
    if (lesson.id === 'bucking') pick(data.cells.flatMap((c) => c.trees).find((t) => t.cut?.logs.length)?.key ?? '')
    if (lesson.id === 'hexagons') pick(data.cells.find((c) => c.ha > 0.039 && c.trees.length >= 4)?.id ?? '')
  }
  const [locator, setLocator] = useState(false),
    [tilt, setTilt] = useState(false),
    [outlines, setOutlines] = useState(true)
  const [message, setMessage] = useState(''),
    [fit, setFit] = useState(0)
  const [path, setPath] = useState<XY[]>(() => (lesson?.id === 'profile' ? workshopPath(site) : [])),
    [width, setWidth] = useState(trial?.width ?? 6),
    [outlet, setOutlet] = useState(-1)
  const [previousTest, setPreviousTest] = useState(testing)
  const [legendPlacement, setLegendPlacement] = useState<LegendPlacement>('map')
  const [smallerPaths, setSmallerPaths] = useState(false)
  if (previousTest !== testing) {
    setPreviousTest(testing)
    setGroup(initialGroup)
    setMode(initialMode)
    setWidth(trial?.width ?? 6)
  }
  const t = useMemo(() => (data ? terrain(data.s) : null), [data])
  const basin = useMemo(() => (t && outlet >= 0 ? watershed(t, outlet) : undefined), [t, outlet])
  const route = useMemo(
    () =>
      data
        ? profile(
            data.s,
            t,
            path.map(([x, y]) => lngLatToAlbers(x, y)),
            width,
          )
        : null,
    [data, t, path, width],
  )
  const sketch = useMapSketch()
  const drawing = sketch.state.mode === 'drawing'
  const choices = useMemo(() => (data ? tables(data, method) : []), [data, method])
  const showReplay = !!data && lesson?.id === 'search' && site.value === 'quesnel' && !custom
  const replayCentre = showReplay ? quesnelReplayCentre(data.cells, selected) : undefined
  const table = useMapTable({
    sources: choices,
    defaultSourceId: replayCentre ? 'crowns' : undefined,
    selectedRowId: selected,
    onSelectRow: (r, s) => {
      if ((s.id === 'review' && !reviewing) || (s.id === 'crowns' && reviewing && !maps.some((k) => themes[k].tree)))
        reviewView('review')
      pick(s.getRowId(r))
    },
    url: false,
    flyOnSelect: false,
    inlineButton: true,
  })
  const sample = examples.find((e) => e.value === source)
  function clear() {
    scans.reset()
    setReviews({})
    setSmallerPaths(false)
    setCustom(true)
    run(Atom.Reset)
    pick('')
    setOutlet(-1)
    setPath([])
    setMessage('')
    setLocator(false)
    if (group !== 'stocks' && group !== 'vriStock' && group !== 'compareCarbon') setGroup('single')
    if (!['dotCarbon', 'dotMass', 'hybridCarbon', 'hybridMass', 'massOverlay', 'carbonOverlay'].includes(mode))
      setMode('net')
    sketch.clear()
  }
  function change(s: Source) {
    clear()
    setSource(s)
    showLookup(false)
    setSurface(undefined)
    setGround(undefined)
    const example = examples.find((e) => e.value === s)
    if (example) {
      read(Atom.Reset)
      setDraft(exampleShape(example))
      setFit((v) => v + 1)
    }
  }
  function finish() {
    if (!sketch.canFinish) return
    if (sketch.state.shape === 'line') {
      setPath(sketch.state.points)
      sketch.clear()
      return
    }
    try {
      const next = projected(drawnPolygon(sketch.state.points))
      frame(next)
      clear()
      read(Atom.Reset)
      setDraft(next)
      setFit((v) => v + 1)
    } catch (e) {
      setMessage(String(e))
    }
  }
  function locate(p: XY) {
    clear()
    if (sample) setSource('satellite')
    setPoint(p)
    setLayer(undefined)
    read({ point: p })
  }
  const loading = runState.waiting || readState.waiting
  const file = () => archive(data!, route!, path, method)
  const saveAs = useSaveAs({
    suggestedName: 'PGMaps-property',
    fileType: { description: 'Property inventory', mime: 'application/zip', extension: 'zip' },
    content: file,
  })
  const maps = group === 'single' ? [mode] : panels[group].maps
  const stemView = maps.some((k) => k.startsWith('stem'))
  const legends = maps.filter((k) => themes[k].legend.length > 0)
  const reviewing = maps.some((k) => themes[k].review)
  const candidate = data?.review[method]?.find((p) => p.key === selected)
  const detailId = candidate?.cell ?? selected
  function reviewView(key: string) {
    if (key === 'extra' && !candidate) pick('')
    if (key === 'beforeAfter') {
      setGroup(key)
      setMode('review')
    } else {
      setGroup('single')
      setMode(key)
    }
  }
  const stockMap = maps.some((k) =>
    [
      'dotCarbon',
      'dotMass',
      'hybridCarbon',
      'hybridMass',
      'massOverlay',
      'carbonOverlay',
      'biomass',
      'carbon',
    ].includes(k),
  )
  const dryMap = group === 'single' && ['dotMass', 'hybridMass', 'massOverlay', 'biomass'].includes(mode)
  const flow = data && t && maps.includes('flow')
  const result = useMemo(() => {
    if (!lesson || !data || custom) return
    if (lesson.id === 'profile' && route && path.length)
      return fmt(width) + ' m width · ' + fmt(route.nominalHa, 3) + ' ha nominal footprint'
    return scenarioResult(data, lesson.id) ?? (group === 'single' ? themes[mode].title : panels[group].title)
  }, [data, lesson, custom, route, path.length, width, group, mode])
  const title =
    fmt(area(shape) / 1e4, 3) +
    ' ha · ' +
    (sample?.label ?? (source === 'satellite' ? 'Satellite estimate' : 'Local raster'))
  return (
    <LidarToolLayout
      toolId={lesson ? 'forsite' : 'inventory'}
      label={lesson?.title ?? 'Property inventory'}
      subtitle="BC research scenarios"
      mobilePeekSubtitle={title}
      reserveMobileSheet
      table={data ? table : undefined}
      sidebar={
        <>
          <SidebarSection
            title={lesson ? 'Workshop scenario' : 'Property inventory'}
            subtitle={custom || !lesson ? title : undefined}
          >
            <div className="space-y-3">
              {scenario && !custom && (
                <ScenarioControls scenario={scenario} ready={!!data} result={result} replayCentre={replayCentre} />
              )}
              {scenario && custom && (
                <Button variant="outline" size="sm" onClick={scenario.reset}>
                  Reset scenario
                </Button>
              )}
              {testing && !custom && lesson?.trial.settings?.sigma && (
                <p className="text-xs">Sensitivity test only. The field model was calibrated at 0.4 m smoothing.</p>
              )}
              {data ? (
                <>
                  <Button variant="outline" size="sm" onClick={clear}>
                    Change property or settings
                  </Button>
                  <div className="flex flex-wrap gap-1">
                    {!data.s.estimated && (
                      <Button
                        size="sm"
                        variant={reviewing ? 'default' : 'outline'}
                        onClick={() => reviewView('review')}
                      >
                        Find more trees
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={stemView ? 'default' : 'outline'}
                      onClick={() => {
                        setGroup('stemChecks')
                        setMode('stemDelta')
                      }}
                    >
                      Compare stems
                    </Button>
                    <Button
                      size="sm"
                      variant={group === 'stocks' ? 'default' : 'outline'}
                      onClick={() => setGroup('stocks')}
                    >
                      Biomass and carbon
                    </Button>
                    {stockMap && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setGroup('single')
                          setMode('net')
                        }}
                      >
                        Volume
                      </Button>
                    )}
                  </div>
                  {stockMap && (
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          [dryMap ? 'dotMass' : 'dotCarbon', 'Tree dots'],
                          [dryMap ? 'hybridMass' : 'hybridCarbon', 'Hybrid'],
                          [dryMap ? 'massOverlay' : 'carbonOverlay', 'Overlay'],
                        ] as const
                      ).map(([key, label]) => (
                        <Button
                          key={key}
                          size="sm"
                          variant={group === 'single' && mode === key ? 'default' : 'outline'}
                          onClick={() => {
                            setMode(key)
                            setGroup('single')
                          }}
                        >
                          {label}
                        </Button>
                      ))}
                    </div>
                  )}
                  {reviewing && (
                    <ReviewPanel
                      data={data}
                      method={method}
                      change={(m) => {
                        prefer(m)
                        pick('')
                      }}
                      selected={selected}
                      show={reviewView}
                      clear={() => pick('')}
                    />
                  )}
                  {stockMap && <StockReadout data={data} id={detailId} clear={() => pick('')} />}
                  <SelectField label="Comparison" value={group} onChange={(e) => setGroup(e.target.value)}>
                    {Object.entries(panels)
                      .filter(([, p]) =>
                        p.maps.every((k) => (t || !themes[k].terrain) && (!themes[k].review || !data.s.estimated)),
                      )
                      .map(([k, p]) => (
                        <option key={k} value={k}>
                          {p.title}
                        </option>
                      ))}
                  </SelectField>
                  {group === 'single' && (
                    <SelectField label="Map attribute" value={mode} onChange={(e) => setMode(e.target.value)}>
                      {Object.entries(themes)
                        .filter(([, v]) => (t || !v.terrain) && (!v.review || !data.s.estimated))
                        .map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.title}
                          </option>
                        ))}
                    </SelectField>
                  )}
                  {stemView && (
                    <StemPanel
                      items={stemItems}
                      selected={selected}
                      pick={pick}
                      property
                      scans={scans}
                      review={(patch) =>
                        setReviews((old) => ({ ...old, [selected]: { ...EMPTY_REVIEW, ...old[selected], ...patch } }))
                      }
                    />
                  )}
                  {stockMap && (
                    <p className="text-xs">
                      {maps.some((k) => themes[k].radius) &&
                        'Click a dot for a detected crown. Larger dots indicate more mass. '}
                      {maps.includes('massOverlay') && 'Dark dots show dry kg per crown over cell colours in t/ha. '}
                      {maps.includes('carbonOverlay') && 'Dark dots show kg C per crown over cell colours in t C/ha. '}
                      Hybrid cells include estimated live stems over 10 m. Compare the totals separately.
                    </p>
                  )}
                  {legends.length > 0 && group !== 'exploded' && (
                    <LegendPlacementField value={legendPlacement} onChange={setLegendPlacement} />
                  )}
                  {(legendPlacement === 'sidebar' || (group === 'exploded' && legendPlacement !== 'hidden')) &&
                    legends.map((k) => (
                      <div key={k} className="space-y-1.5">
                        <p className="text-xs font-medium">{themes[k].title}</p>
                        <MapKey legend={propertyLegend(k, smallerPaths)} />
                      </div>
                    ))}
                  {maps.some((k) => themes[k].cell) && (
                    <CheckboxField
                      label="Cyan proposed stand boundaries"
                      disabled={group === 'exploded'}
                      checked={outlines}
                      onCheckedChange={setOutlines}
                    />
                  )}
                  <CheckboxField
                    disabled={group === 'exploded'}
                    label="Tilt map"
                    checked={tilt}
                    onCheckedChange={setTilt}
                  />
                  <p className="text-xs">
                    Rose marks the property. Cyan groups adjoining forest cells. Purple shows traditional VRI polygons.
                    Proposed stands may cross roads and streams.
                  </p>
                  {flow && (
                    <p className="text-xs">
                      The largest contributing area in this grid is {fmt(t.peakFlow, 0)} m².{' '}
                      {outlet >= 0
                        ? fmt(t.flow[outlet], 0) + ' m² drains to this outlet.'
                        : 'Click an outlet to trace uphill.'}{' '}
                      D8 stops at pits and raster edges.
                    </p>
                  )}
                  {data.s.estimated && (
                    <InlineAlert tone="info">
                      Satellite-estimated canopy. Zero may mean absent data. All model outputs are exploratory.
                    </InlineAlert>
                  )}
                  {!data.s.stands.length && (
                    <InlineAlert tone="info">
                      No VRI polygons loaded. Stand attributes are unavailable. Specify species and BEC under settings
                      for an illustrative log schedule.
                    </InlineAlert>
                  )}
                </>
              ) : (
                <>
                  <SelectField
                    label="Height source"
                    value={source}
                    disabled={loading}
                    onChange={(e) => change(e.target.value as Source)}
                  >
                    {examples.map((e) => (
                      <option key={e.value} value={e.value}>
                        {e.label}
                      </option>
                    ))}
                    <option value="satellite">Online · Meta canopy estimate</option>
                    <option value="paired">Local · DSM and DEM</option>
                    <option value="local">Local · canopy height</option>
                  </SelectField>
                  <p className="text-xs">
                    {sample
                      ? 'Public 9 ha example with 1 m LiDAR and VRI. Draw a smaller area here or select another source for your property.'
                      : source === 'satellite'
                        ? 'Uses satellite imagery, mostly from 2018–2020. Run requests canopy tiles for this location from Source Cooperative.'
                        : 'Use north-up GeoTIFFs in metres, 1 m or finer with 30 m of context. Files stay on this device.'}
                  </p>
                  <div className="flex flex-wrap gap-1">
                    <Button
                      disabled={loading}
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setLocator(false)
                        sketch.start('polygon')
                      }}
                    >
                      Draw property
                    </Button>
                    <FileButton
                      label="Import one WGS84 property"
                      accept=".geojson,.json"
                      disabled={loading}
                      onFiles={([file]) => {
                        clear()
                        if (sample) setSource('satellite')
                        setPoint(undefined)
                        setLayer(undefined)
                        read({ file })
                      }}
                    >
                      Import GeoJSON
                    </FileButton>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={loading}
                      onClick={() => {
                        sketch.clear()
                        setLocator(!locator)
                      }}
                    >
                      {locator ? 'Cancel parcel' : 'Pick parcel'}
                    </Button>
                  </div>
                  {locator && (
                    <p className="text-xs">
                      Click inside a parcel. Sends that point to ParcelMap BC. Check the boundary before running.
                    </p>
                  )}
                  {boundary.error && (
                    <InlineAlert tone="error">
                      {boundary.error}{' '}
                      {point && (
                        <a href={parcelFile(point)} target="_blank" rel="noreferrer" className="underline">
                          Save parcel GeoJSON from DataBC and import it
                        </a>
                      )}
                    </InlineAlert>
                  )}
                  {!sample && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => showLookup(!lookup)}>
                        {lookup ? 'Hide tile links' : 'Find LidarBC files here'}
                      </Button>
                      {lookup && <FilesHere shape={shape} />}
                      {source !== 'satellite' && (
                        <div className="flex flex-wrap gap-1">
                          <FileButton
                            label="Select height raster"
                            accept=".tif,.tiff"
                            disabled={loading}
                            onFiles={([file]) => setSurface(file)}
                          >
                            {surface?.name ?? (source === 'paired' ? 'Open DSM' : 'Open canopy GeoTIFF')}
                          </FileButton>
                          {source === 'paired' && (
                            <FileButton
                              label="Select terrain raster"
                              accept=".tif,.tiff"
                              disabled={loading}
                              onFiles={([file]) => setGround(file)}
                            >
                              {ground?.name ?? 'Open DEM'}
                            </FileButton>
                          )}
                        </div>
                      )}
                      <CheckboxField
                        label="Request VRI from DataBC using the bounding box"
                        checked={vri}
                        onCheckedChange={setVri}
                        disabled={!!layer || loading}
                      />
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <a href={vegetationFile(shape)} rel="noreferrer" target="_blank" className="underline">
                          Download VRI for this box
                        </a>
                        {layer ? (
                          <Button variant="outline" size="sm" disabled={loading} onClick={() => setLayer(undefined)}>
                            Remove {layer.name}
                          </Button>
                        ) : (
                          <FileButton
                            label="Load VRI stand polygons"
                            accept=".geojson,.json,application/json"
                            disabled={loading}
                            onFiles={([f]) => setLayer(f)}
                          >
                            Import VRI
                          </FileButton>
                        )}
                      </div>
                    </>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {loading ? (
                      <Button
                        size="sm"
                        onClick={() => {
                          if (readState.waiting) read(Atom.Reset)
                          run(Atom.Reset)
                        }}
                      >
                        Stop
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={drawing || locator || !!boundary.error}
                        onClick={() => {
                          setMessage('')
                          run({ shape, source, settings, layer, vri, surface, terrain: ground })
                        }}
                      >
                        Run inventory
                      </Button>
                    )}
                    <Button size="sm" variant="outline" disabled={loading} onClick={() => showSettings(!parameters)}>
                      {parameters ? 'Hide settings' : 'Model and log settings'}
                    </Button>
                  </div>
                  {loading && (
                    <InlineAlert tone="info" loading>
                      {readState.waiting
                        ? 'Looking up the boundary…'
                        : 'Processing canopy, forest plots and log schedules…'}
                    </InlineAlert>
                  )}
                  {error && <InlineAlert tone="error">{error}</InlineAlert>}
                  {parameters && <Parameters value={settings} change={setSettings} />}
                  <p className="text-xs">
                    Choose one WGS84 polygon or multipolygon. Buffered work area up to 160 ha and 5 km per side.
                  </p>
                </>
              )}
              {message && <InlineAlert tone="error">{message}</InlineAlert>}
            </div>
          </SidebarSection>
          {data && lesson?.id === 'profile' && route && path.length > 0 && (
            <SidebarSection title="Alignment profile">
              <RouteStats route={route} width={width} setWidth={setWidth} />
            </SidebarSection>
          )}
          {data && <Results data={data} initialReport={lesson?.report} id={detailId} pick={pick} stockMap={stockMap} />}
          {lesson?.id !== 'profile' && data && route && path.length > 0 && (
            <SidebarSection title="Alignment profile">
              <RouteStats route={route} width={width} setWidth={setWidth} />
            </SidebarSection>
          )}
          <SidebarSection title="Sources and limits">
            <div className="space-y-2 text-xs text-muted-foreground">
              <p>
                Research estimates from 130 BC field plots. A crown peak is a candidate. Suppressed counts have no
                mapped positions. Tree species use a stand proxy or a chosen scenario. Field confirmation is required.
              </p>
              <p>
                Contains information licensed under the Open Government Licence – British Columbia. LidarBC, provincial
                sample plots and Vegetation Resources Inventory.
              </p>
              <p>
                Aboveground mass uses local fits to the{' '}
                <a className="underline" href={calculator} target="_blank" rel="noreferrer">
                  Canadian NFI calculator
                </a>
                . Tree dots use the cell’s field species mix. The taper species setting only affects timber.
              </p>
              {source === 'satellite' && <p>{META_CHM_CREDIT}</p>}
              {data?.s.sources.map((src, i) => (
                <p className="break-all" key={i}>
                  {src.split('/').pop()}
                </p>
              ))}
            </div>
          </SidebarSection>
          {data && (
            <HybridGuide cell={data.cells.find((c) => c.id === detailId || c.trees.some((t) => t.key === selected))} />
          )}
        </>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <InventoryToolbar
          table={drawing ? undefined : table}
          actions={
            drawing
              ? [
                  {
                    id: 'finish',
                    label: sketch.state.shape === 'line' ? 'Finish line' : 'Finish property',
                    icon: Check,
                    variant: 'default',
                    iconOrder: 3,
                    disabled: !sketch.canFinish,
                    onSelect: finish,
                  },
                  {
                    id: 'undo',
                    label: 'Undo',
                    icon: Undo2,
                    iconOrder: 1,
                    menuOrder: 4,
                    disabled: !sketch.canUndo,
                    onSelect: sketch.undo,
                  },
                  { id: 'cancel', label: 'Cancel', icon: X, iconOrder: 2, menuOrder: 5, onSelect: sketch.clear },
                ]
              : [
                  {
                    id: 'back',
                    label: lesson ? 'All examples' : 'Back to trees',
                    icon: ArrowLeft,
                    iconOrder: 2,
                    menuOrder: 21,
                    onSelect: close,
                  },
                  showReplay && {
                    id: 'harvest-replay',
                    label: replayCentre ? 'Replay selected crown' : 'Quesnel harvest replay',
                    icon: Trees,
                    menuOrder: 2,
                    to: quesnelReplayUrl(replayCentre),
                  },
                  !lesson && {
                    id: 'examples',
                    label: 'Forest inventory',
                    icon: Layers,
                    variant: 'ghost',
                    menuOrder: 3,
                    to: '/dev/lidar/forsite/',
                  },
                  {
                    id: 'fit',
                    label: 'Fit property',
                    icon: Maximize,
                    iconOrder: 4,
                    menuOrder: 8,
                    disabled: group === 'exploded',
                    onSelect: () => setFit((v) => v + 1),
                  },
                  !!data &&
                    !!t && {
                      id: 'draw',
                      label: 'Draw profile',
                      icon: PenLine,
                      iconOrder: 7,
                      menuOrder: 10,
                      onSelect: () => sketch.start('line'),
                    },
                  !!data &&
                    path.length > 0 && {
                      id: 'clear',
                      label: 'Clear profile',
                      icon: Eraser,
                      menuOrder: 6,
                      onSelect: () => setPath([]),
                    },
                  !!data && {
                    id: 'download',
                    label: 'Download results',
                    icon: Download,
                    iconOrder: 9,
                    variant: 'default',
                    onSelect: () => downloadBlob(file(), 'PGMaps-property.zip'),
                  },
                  !!data &&
                    saveAs.supported && {
                      id: 'save',
                      label: saveAs.pending ? 'Saving…' : saveAs.saved ? 'Saved' : 'Save as…',
                      icon: Save,
                      menuOrder: 5,
                      disabled: saveAs.pending,
                      onSelect: saveAs.save,
                    },
                ]
          }
          status={
            !drawing &&
            data && (
              <>
                {data.cells.length} cells · {data.stands.length} proposed stands {saveAs.message}
              </>
            )
          }
        />
        <PropertyMap
          key={data ? group : 'single'}
          {...{
            basemap,
            data,
            shape,
            mode,
            method,
            group,
            selected,
            pick,
            outlines,
            tilt,
            fit,
            sketch,
            finish,
            path,
            basin,
            smallerPaths,
            setSmallerPaths,
            locator,
          }}
          onMapLegends={legendPlacement === 'map'}
          terrain={t}
          openSurface={(key) => {
            setMode(key)
            setGroup('single')
          }}
          click={locator ? locate : flow ? (p) => setOutlet(pixel(data!.s, lngLatToAlbers(...p))) : undefined}
        />
      </div>
    </LidarToolLayout>
  )
}
