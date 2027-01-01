import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAtom, useAtomSet } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { useOwnedRun } from '@/lib/state/web/hooks'
import { failureText } from '@/lib/state/results'
import { regionRunAtom, regionViewAtom } from '../state/web/regional'
import { fileSurvey, regionSurvey } from '../survey'
import { SurveyPanel } from '../SurveyPanel'
import { indexName, indexAddress, type RegionSource } from './regional'
import { RegionalPanel } from './RegionalPanel'
import { useLidarFrame } from '../lidarFrame'
import { occlusionInputAtom } from '../state/web/occlusion'
import { importedPlot } from '../occlusion/plot'
import { InfoTip } from '@/components/ui/info-tip'
import { MapOverlay, SidebarSection } from '@/components/ui/map-panels'
import { Button, buttonVariants } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { cn } from '@/lib/utils'
import { downloadBlob, downloadText } from '@/lib/download'
import type { Basemap } from '../basemaps'
import { LidarToolLayout } from '../LidarToolLayout'
import { ImportMap } from './ImportMap'
import { ImportSidebar } from './ImportSidebar'
import { checkLasBudget, inspectLas, needsChunkedRead, streamingUrl, type LasHeader } from './las'
import { LargeCloudSection, type LargeCloud } from './LargeCloudSection'
import { DETAIL_POINTS, overviewStride, planLargeLaz, writeLas, type NativeBox } from '@/lib/lidar/largeLaz'
import { readLargeLaz, thinRecords, type LargeLazProgress } from '@/lib/lidar/largeLazRead'
import type { MapView } from './coordinates'
import { fileLayer, restoreProject, exportProject } from './files'
import { useImportSession, useImportSessionStore } from './session'
import { LIMITS, errorText, type PointSource } from './types'
import { CRS_OPTION_GROUPS, isMetricCrs } from '@/lib/geo/projectedCrs'
import { DEFAULT_LOCALE } from '@/lib/format'

export function ImportWorkspace({
  basemap,
  cloudBase,
  onOpenExplorer,
}: {
  basemap: Basemap
  cloudBase: string
  onOpenExplorer?: () => void
}) {
  const frame = useLidarFrame()
  const setOcclusion = useAtomSet(occlusionInputAtom)
  const session = useImportSession(),
    { get: getImportSession, set: setImportSession, reset: resetImportSession } = useImportSessionStore(),
    epoch = useRef(0),
    pending = useRef<AbortController | null>(null)
  const plot = importedPlot(session.point)
  const handoffHint = useId()
  const localPoint = session.point?.kind === 'file' ? session.point : undefined
  const localFile = localPoint?.file
  // A chunked import can leave a generated overview or crop as the active file.
  // Only that file is passed through the session. The original stays with this tool.
  const tooLarge =
    !!localFile && (localFile.size > LIMITS.plainBytes || (localPoint?.pointCount ?? 0) > LIMITS.plainPoints)

  // Cancelling aborts the work itself (reads, checksums, gzip, GeoTIFF decoding, project layers),
  // not just its result; the epoch still discards anything that completes after a cancel.
  const stopPending = () => {
    epoch.current++
    pending.current?.abort(new DOMException('Import cancelled', 'AbortError'))
    pending.current = null
  }
  const [selected, setSelected] = useState(session.layers[0]?.id ?? ''),
    [feature, setFeature] = useState<number | null>(null),
    [fit, setFit] = useState(0),
    [importing, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [pointStatus, setPointStatus] = useState(''),
    [sample, setSample] = useState(''),
    [crs, setCrs] = useState('auto'),
    // A link from the LiDAR catalogue (`/dev/lidar/data/?copc=…`) fills in the stream's address.
    [url, setUrl] = useState(() => new URLSearchParams(globalThis.location?.search).get('copc') ?? ''),
    [view3d, setView3d] = useState(false),
    [large, setLarge] = useState<LargeCloud | null>(null),
    [mapView, setMapView] = useState<MapView | null>(null)
  const [region, setRegion] = useAtom(regionViewAtom)
  const [regional, runRegion] = useOwnedRun(regionRunAtom)
  const [fitRegion, setFitRegion] = useState(0)
  const [sheetCollapse, setSheetCollapse] = useState(0)
  const revealMap = () => setSheetCollapse((n) => n + 1)
  const [pointFailed, setPointFailed] = useState(false)
  const blockFailed = pointFailed && !!region && session.point?.regionalBlock === region.selected
  const busy = importing || regional.waiting
  const survey = useMemo(() => {
    if (!region) return session.point?.survey
    const { index, source } = region.region
    const selected = index.files.find((b) => b.file === region.selected)
    return regionSurvey(
      index,
      'files' in source ? source.files.size : undefined,
      session.point?.regionalBlock === region.selected ? selected : undefined,
    )
  }, [region, session.point])
  useEffect(() => stopPending, [])
  const choose = (id: string) => {
    setSelected(id)
    setFeature(null)
    setSample('')
  }
  const layer = session.layers.find((l) => l.id === selected) ?? session.layers[0]
  const point = (next: PointSource, keepLarge = false) => {
    if (!keepLarge) setLarge(null)
    if (!next.regionalBlock) {
      runRegion(Atom.Reset)
      setRegion(null)
    }
    const old = getImportSession()
    const survey =
      next.survey ??
      (keepLarge ? old.point?.survey : undefined) ??
      (next.kind !== 'file' ? { scope: 'stream' as const, evidence: { format: next.kind } } : undefined)
    setImportSession({
      ...old,
      point: { ...next, survey },
      missingPoints: old.missingPoints.filter((n) => n !== next.name),
    })
    setView3d(true)
  }
  const clearIndex = () => {
    runRegion(Atom.Reset)
    setRegion(null)
    const old = getImportSession()
    if (old.point?.regionalBlock) setImportSession({ ...old, point: null })
    setMessage('')
  }
  const openIndex = (source: RegionSource) => {
    setMessage('')
    runRegion({
      kind: 'index',
      source,
      opened: () => {
        const old = getImportSession()
        if (old.point?.regionalBlock) setImportSession({ ...old, point: null })
        setView3d(false)
        setFitRegion((n) => n + 1)
      },
    })
  }
  const pickBlock = (key: string) => {
    if (!region || importing || !region.region.index.files.some((b) => b.file === key)) return
    runRegion(Atom.Reset)
    setRegion({ ...region, selected: key })
    setMessage('')
  }
  const streamBlock = () => {
    if (!region) return
    setMessage('')
    runRegion({
      kind: 'block',
      view: region,
      opened: (source) => {
        point(source)
        setMessage('Header checked for ' + source.name + '. Display budget · 750,000 points.')
      },
    })
  }
  async function files(files: File[], projectOnly = false) {
    if (!projectOnly && files.some((f) => indexName(f.name)) && files.some((f) => /\.copc\.laz$/i.test(f.name))) {
      openIndex({ files })
      return
    }
    stopPending()
    const run = epoch.current,
      controller = new AbortController(),
      signal = controller.signal
    pending.current = controller
    setBusy(true)
    const results: string[] = []
    try {
      for (const file of files) {
        if (run !== epoch.current) return
        setMessage('Reading ' + file.name + '…')
        try {
          const project =
            projectOnly ||
            /\.pgmaps\.json$/i.test(file.name) ||
            (/\.json$/i.test(file.name) &&
              /"schema"\s*:\s*"pgmaps-lidar-project"/.test(await file.slice(0, 2048).text()))
          if (project) {
            const restored = await restoreProject(file, signal)
            if (run !== epoch.current) return
            clearIndex()
            setLarge(null)
            setImportSession(restored)
            choose(restored.layers[0]?.id ?? '')
            setFit((n) => n + 1)
            results.push(
              'Restored ' + restored.layers.length + ' processed layers; point sources require reattachment.',
            )
          } else if (/\.(las|laz)$/i.test(file.name)) {
            const header = await inspectLas(file, signal)
            if (header.hasCRS && needsChunkedRead(header, file.size)) {
              const done = await openLarge(file, header, run, signal)
              if (done) results.push(done)
              continue
            }
            checkLasBudget(header, file.size)
            if (run !== epoch.current) return
            point({
              id: crypto.randomUUID(),
              name: file.name,
              kind: header.copc ? 'copc' : 'file',
              file,
              epsg: header.epsg,
              pointCount: header.points,
              survey: fileSurvey(header, file.size),
            })
            results.push(
              file.name +
                ': ' +
                header.points.toLocaleString(DEFAULT_LOCALE) +
                ' points, ' +
                (header.copc ? 'COPC streaming' : 'bounded full-file load') +
                '.',
            )
          } else {
            const parsed = await fileLayer(file, crs, signal)
            if (run !== epoch.current) return
            const old = getImportSession()
            setImportSession({ ...old, layers: [...old.layers, parsed] })
            choose(parsed.id)
            setFit((n) => n + 1)
            results.push(file.name + ': imported.' + (parsed.note ? ' ' + parsed.note : ''))
          }
        } catch (e) {
          if (signal.aborted) return
          results.push(file.name + ': ' + errorText(e))
        }
      }
    } finally {
      if (pending.current === controller) pending.current = null
      if (run === epoch.current) {
        setBusy(false)
        setMessage(results.join(' '))
      }
    }
  }
  const progressText = (name: string, p: LargeLazProgress) =>
    `Reading ${name} in chunks: ${Math.floor((100 * p.read) / p.total)}% · ${p.read.toLocaleString(DEFAULT_LOCALE)} of ${p.total.toLocaleString(DEFAULT_LOCALE)} points · ${p.kept.toLocaleString(DEFAULT_LOCALE)} kept`
  const stem = (name: string) => name.replace(/\.(las|laz)$/i, '')
  /** Read a too-large LAS/LAZ once and show an even overview of all of it. */
  async function openLarge(file: File, header: LasHeader, run: number, signal: AbortSignal) {
    const plan = await planLargeLaz(file, header, signal)
    const stride = overviewStride(plan.header.points)
    const started = performance.now()
    const { records, count } = await readLargeLaz(
      file,
      plan,
      { kind: 'overview', stride },
      { signal, onProgress: (p) => run === epoch.current && setMessage(progressText(file.name, p)) },
    )
    if (run !== epoch.current) return null
    const overview = new File([writeLas(plan, records, count) as BlobPart], stem(file.name) + '.overview.las')
    point({
      id: crypto.randomUUID(),
      name: file.name + ' · whole-file overview',
      kind: 'file',
      file: overview,
      epsg: plan.epsg,
      thinned: stride > 1,
      pointCount: count,
      survey: fileSurvey(header, file.size),
    })
    setLarge({ file, plan, stride, overview, overviewPoints: count, detail: null })
    return (
      `${file.name}: read ${plan.header.points.toLocaleString(DEFAULT_LOCALE)} points in ${plan.chunks.length.toLocaleString(DEFAULT_LOCALE)} chunks ` +
      `(${Math.round((performance.now() - started) / 1000)} s). Showing one point in ${stride}; zoom in and choose Full detail for this view to see every point there.`
    )
  }
  /** Read the large file again, keeping every point inside `box`. */
  async function loadDetail(box: NativeBox) {
    if (!large) return
    stopPending()
    const run = epoch.current,
      controller = new AbortController()
    pending.current = controller
    setBusy(true)
    try {
      const { file, plan } = large
      const read = await readLargeLaz(
        file,
        plan,
        { kind: 'area', box, limit: DETAIL_POINTS },
        {
          signal: controller.signal,
          onProgress: (p) => run === epoch.current && setMessage(progressText(file.name, p)),
        },
      )
      if (run !== epoch.current) return
      const { records, count } = thinRecords(read.records, read.count, plan.header.pointLength, DETAIL_POINTS)
      if (!count) {
        setMessage('No points fall inside this view. Move the map over the point cloud and try again.')
        return
      }
      const hectares = ((box[2] - box[0]) * (box[3] - box[1])) / 10_000
      const detail = new File([writeLas(plan, records, count) as BlobPart], stem(file.name) + '.detail.las')
      point(
        {
          id: crypto.randomUUID(),
          name: file.name + ' · full detail',
          kind: 'file',
          file: detail,
          epsg: plan.epsg,
          pointCount: count,
          thinned: read.count > count,
        },
        true,
      )
      setLarge({ ...large, detail: { points: count, hectares, thinned: read.count > count ? read.count : null } })
      setMessage(
        `Full detail: ${count.toLocaleString(DEFAULT_LOCALE)} points over ${hectares.toFixed(1)} ha` +
          (read.count > count
            ? `, thinned evenly from ${read.count.toLocaleString(DEFAULT_LOCALE)} to fit the ${DETAIL_POINTS.toLocaleString(DEFAULT_LOCALE)}-point limit.`
            : '.'),
      )
    } catch (e) {
      if (!controller.signal.aborted && run === epoch.current) setMessage(errorText(e))
    } finally {
      if (pending.current === controller) pending.current = null
      if (run === epoch.current) setBusy(false)
    }
  }
  function showOverview() {
    if (!large) return
    point(
      {
        id: crypto.randomUUID(),
        name: large.file.name + ' · whole-file overview',
        kind: 'file',
        file: large.overview,
        epsg: large.plan.epsg,
        thinned: large.stride > 1,
        pointCount: large.overviewPoints,
      },
      true,
    )
    setLarge({ ...large, detail: null })
  }
  function connect(value: string) {
    try {
      const index = indexAddress(value)
      if (index) {
        openIndex({ url: index.href })
        return
      }
      const source = streamingUrl(value)
      point({
        ...source,
        id: crypto.randomUUID(),
        name: new URL(source.url).pathname.split('/').pop() ?? 'Streaming source',
      })
      setMessage(
        'Connecting with a 750,000-point display budget. URL servers must support CORS and byte ranges for COPC.',
      )
    } catch (e) {
      setMessage(errorText(e))
    }
  }
  function save() {
    try {
      downloadText(exportProject(getImportSession()), 'lidar-project.pgmaps.json', 'application/json')
      setMessage('Project saved with original processed-layer bytes. Reattach point sources after restore.')
    } catch (e) {
      setMessage(errorText(e))
    }
  }
  function sourceDownload() {
    if (!layer) return
    downloadBlob(new Blob([layer.original]), layer.source.name)
  }
  return (
    <LidarToolLayout
      toolId="data"
      title="Import & data"
      subtitle="Your point clouds, grids and candidate layers · local to this tab"
      label="LiDAR import and project workspace"
      collapseSheetKey={sheetCollapse}
      reserveMobileSheet
      mobilePeekSubtitle={`${session.layers.length} layer${session.layers.length === 1 ? '' : 's'}${session.point ? ' · point cloud' : ''}`}
      sidebar={
        <>
          <SidebarSection
            title="Add data"
            actions={
              <InfoTip label="About importing">
                Files stay in this tab. Save project keeps processed layers. Reattach point sources after restore.
                Canopy occlusion can use an unthinned LAS/LAZ plot up to 32 MiB and 500,000 returns. Open a bare-earth
                GeoTIFF in Terrain &amp; watersheds. Other tools may use the bundled BC example. LAS/LAZ files up to 2
                million points and 64 MiB load whole. For larger files, zoom in on the overview to load full detail.
                COPC streams. The layer CRS applies only to files without an embedded CRS.
              </InfoTip>
            }
          >
            <div className="flex flex-wrap gap-2">
              <label
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'cursor-pointer focus-within:ring-2 focus-within:ring-ring',
                )}
              >
                Import files
                <input
                  aria-label="Import LiDAR or processed layers"
                  aria-describedby={onOpenExplorer && !localFile ? handoffHint : undefined}
                  type="file"
                  className="sr-only"
                  multiple
                  accept=".las,.laz,.tif,.tiff,.geojson,.json,.gz"
                  disabled={busy}
                  onChange={(e) => {
                    const selectedFiles = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    void files(selectedFiles)
                  }}
                />
              </label>
              <label
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'cursor-pointer focus-within:ring-2 focus-within:ring-ring',
                )}
              >
                Restore project
                <input
                  aria-label="Restore LiDAR project"
                  type="file"
                  className="sr-only"
                  accept=".json"
                  disabled={busy}
                  onChange={(e) => {
                    const f = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    void files(f, true)
                  }}
                />
              </label>
            </div>
            {onOpenExplorer && (
              <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                {!localFile ? (
                  <p id={handoffHint}>
                    For Potree 2 or a <strong>.pgmaps</strong> survey, choose <strong>3D explorer</strong> in the tool
                    menu.
                  </p>
                ) : !localPoint?.epsg || !isMetricCrs(localPoint.epsg) ? (
                  <p>
                    To use the 3D explorer, choose a file with a metre-based BC Albers or UTM code embedded in the
                    header.
                  </p>
                ) : tooLarge ? (
                  <p>The 3D explorer accepts up to 2 million points and 64 MiB. Load a smaller area to continue.</p>
                ) : (
                  <>
                    <Button size="sm" onClick={() => onOpenExplorer()} aria-describedby={handoffHint} disabled={busy}>
                      Open in 3D explorer
                    </Button>
                    <p id={handoffHint}>
                      Choose <strong>From Import &amp; data</strong> in the explorer to reuse this file and check its
                      vertical reference.
                      {localPoint.thinned && ' This file contains a sample of the survey.'}
                    </p>
                  </>
                )}
              </div>
            )}
            <label className="mt-3 block text-xs font-medium">
              Layer CRS
              <StyledSelect
                aria-label="Imported layer CRS"
                value={crs}
                onChange={(e) => setCrs(e.target.value)}
                className="mt-1"
              >
                <option value="auto">From file / WGS84 GeoJSON</option>
                {CRS_OPTION_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </StyledSelect>
            </label>
          </SidebarSection>
          {large && (
            <LargeCloudSection
              cloud={large}
              view={mapView}
              busy={busy}
              onDetail={loadDetail}
              onOverview={showOverview}
            />
          )}
          <SidebarSection title="Stream a point cloud" subtitle="COPC, EPT or regional index.json over HTTPS">
            <div className="flex flex-wrap items-center gap-2">
              <input
                aria-label="Streaming COPC or EPT URL"
                type="url"
                className="min-w-[140px] flex-1 rounded border bg-background p-1"
                placeholder="https://…/index.json"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <Button size="sm" variant="outline" disabled={busy} onClick={() => connect(url)}>
                Connect stream
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  point({
                    id: crypto.randomUUID(),
                    name: 'BC original sample · EPT',
                    kind: 'ept',
                    url: new URL('ept.json', cloudBase).href,
                  })
                  setMessage('Streaming the original BC sample through its preprocessed EPT hierarchy.')
                }}
              >
                BC sample EPT
              </Button>
              {frame && plot && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setOcclusion((prev) => ({ ...prev, file: plot }))
                    frame.openTool('occlusion')
                  }}
                >
                  Analyse canopy occlusion
                </Button>
              )}
              {session.point && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setImportSession({ ...getImportSession(), point: null })
                    setLarge(null)
                    setMessage('')
                    setPointStatus('')
                  }}
                >
                  Remove points
                </Button>
              )}
            </div>
          </SidebarSection>
          <RegionalPanel
            view={region}
            blocked={busy}
            reading={regional.waiting}
            error={
              failureText(regional, 'Could not open the regional index or block.') ??
              (blockFailed ? pointStatus : undefined)
            }
            active={region ? session.point?.name : undefined}
            onFolder={(files) => openIndex({ files })}
            onPick={pickBlock}
            onStream={streamBlock}
            onFit={() => {
              if (region) setRegion({ ...region, visible: true })
              setFitRegion((n) => n + 1)
              revealMap()
            }}
            onCancel={() => runRegion(Atom.Reset)}
            onClear={clearIndex}
          />
          {survey && (
            <SurveyPanel
              key={region ? region.id + '/' + region.selected + '/' + survey.scope : session.point?.id}
              survey={survey}
            />
          )}
          <SidebarSection title="Project">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy || (!session.layers.length && !session.point)}
                onClick={save}
              >
                Save project
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  stopPending()
                  setBusy(false)
                  clearIndex()
                  resetImportSession()
                  setLarge(null)
                  choose('')
                  setSample('')
                  setMessage('Session cleared. Your original disk files are unchanged.')
                }}
              >
                Clear session
              </Button>
              {importing && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    stopPending()
                    setBusy(false)
                    setMessage('Pending import cancelled. Earlier completed imports remain.')
                  }}
                >
                  Cancel import
                </Button>
              )}
            </div>
          </SidebarSection>
          <ImportSidebar
            session={session}
            selected={layer?.id ?? ''}
            feature={feature}
            onSelect={choose}
            onFeature={setFeature}
            onDownload={sourceDownload}
            onFit={() => setFit((n) => n + 1)}
          />
        </>
      }
    >
      {message && (
        <p
          role="status"
          className="max-h-[10dvh] shrink-0 overflow-y-auto border-b bg-amber-50 p-2 text-xs max-md:order-1 dark:bg-amber-950"
        >
          {message}
        </p>
      )}
      {session.missingPoints.length > 0 && (
        <p className="max-h-[8dvh] shrink-0 overflow-y-auto bg-amber-50 p-2 text-xs dark:bg-amber-950">
          Reattach point sources: {session.missingPoints.join(', ')}
        </p>
      )}
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          <ImportMap
            session={session}
            region={region}
            fitRegion={fitRegion}
            onBlock={pickBlock}
            onBlockReady={revealMap}
            onRegionVisible={(visible) => setRegion((current) => (current ? { ...current, visible } : null))}
            basemap={basemap}
            selected={layer?.id ?? ''}
            feature={feature}
            fit={fit}
            view3d={view3d}
            onPick={(id, index) => {
              setSelected(id)
              setFeature(index)
            }}
            onSample={setSample}
            onPointSurvey={(id, survey) => {
              const current = getImportSession()
              if (current.point?.id === id) setImportSession({ ...current, point: { ...current.point, survey } })
            }}
            onPointStatus={(text, failed) => {
              setPointFailed(!!failed)
              setPointStatus(text)
            }}
            onView={setMapView}
          />
        </div>
        <MapOverlay
          position="top-left"
          clearChrome
          role="toolbar"
          aria-label="Imported data map toolbar"
          className="left-16 flex flex-wrap gap-1 p-1"
        >
          <Button size="sm" variant="outline" onClick={() => setFit((n) => n + 1)}>
            Fit layers
          </Button>
          <Button size="sm" variant="outline" onClick={() => setView3d((v) => !v)}>
            {view3d ? 'Top view' : '3D view'}
          </Button>
        </MapOverlay>
      </div>
      <div className="max-h-[16dvh] shrink-0 overflow-y-auto border-t p-2 text-2xs" aria-live="polite">
        {sample && <p>{sample}</p>}
        <p>{blockFailed ? 'Could not load the block. Check Regional COPC for details.' : pointStatus}</p>
      </div>
    </LidarToolLayout>
  )
}
