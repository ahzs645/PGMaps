import { memo, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { FeatureCollection, Polygon } from 'geojson'
import { Download, FolderOpen, Play, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { InfoTip } from '@/components/ui/info-tip'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { basemapStyles, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { CarriedWithMap } from '@/components/ui/map-carried'
import { MapGeoJsonLayer, MapImageLayer } from '@/components/ui/map-layers'
import { InlineAlert, KeyValueRows, MapSwatch, SidebarSection } from '@/components/ui/map-panels'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { RasterFormatField } from '@/components/ui/raster-format-field'
import { AppSelect } from '@/components/ui/select'
import { ToggleRow } from '@/components/ui/toggle-row'
import { downloadBlob } from '@/lib/download'
import { DEFAULT_LOCALE } from '@/lib/format'
import { CHM_OUTPUT_FOLDER, chmVrt, outputNames, surveyOf, vrtName } from '@/lib/lidar/tileChmFolder'
import { CHM_MAX_HEIGHT_M, CHM_NEIGHBOUR_BUFFER_M } from '@/lib/lidar/tileChm'
import { duration as seconds, estimateTileRun, GROUND_CACHE_MIB, modelSecondsLeft } from '@/lib/lidar/tileChmTime'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { styleLegend } from '@/lib/rasterSources/style'
import type { Basemap } from '../basemaps'
import { tileModelGrids } from '../carried'
import { LidarLayersControl, LidarLayersPane, LidarTerrain } from '../LidarMap'
import { LidarToolLayout } from '../LidarToolLayout'
import { LIDAR_BASE } from '../workspaceTools'
import { canWriteFolders, memoryFolder, pickWritableFolder } from './chmFolderAccess'
import { finishedSurveys, gridCorners, MAX_WORKERS, phaseLabel, useTileChmRun, type TileState } from './useTileChmRun'

const BC_CENTRE: [number, number] = [-122.8, 53.9]
const STATUS_COLOURS: Record<TileState['status'], string> = {
  waiting: '#64748b',
  working: '#0284c7',
  done: '#059669',
  failed: '#dc2626',
}
const STATUS_TEXT: Record<TileState['status'], string> = {
  waiting: 'Waiting',
  working: 'Working',
  done: 'Made',
  failed: 'Failed',
}
const count = (n: number) => n.toLocaleString(DEFAULT_LOCALE)
const megabytes = (bytes: number) => `${(bytes / 1e6).toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 0 })} MB`

function FitTo({ bounds }: { bounds: [number, number, number, number] | null }) {
  const { map, isLoaded } = useMap()
  const key = bounds?.join(',')
  useEffect(() => {
    if (!map || !isLoaded || !bounds) return
    map.fitBounds(
      [
        [bounds[0], bounds[1]],
        [bounds[2], bounds[3]],
      ],
      { padding: 60, maxZoom: 15, duration: 600 },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, isLoaded, key])
  return null
}

function StatusLine({ state }: { state: TileState | undefined }) {
  if (!state || state.status === 'waiting')
    return <span className="text-muted-foreground">{state?.reusingGround ? 'Ground ready' : 'Waiting'}</span>
  if (state.status === 'working') {
    const reusing = state.phase === 'ground' && state.reusingGround
    const label = reusing ? 'Reusing ground' : phaseLabel(state.phase)
    const indeterminate = reusing || state.phase === 'triangulate' || state.phase === 'writing'
    return (
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate">{label}</span>
        {!indeterminate && <span>{Math.floor(100 * state.share)}%</span>}
        <progress
          className="h-1.5 w-16 shrink-0"
          value={indeterminate ? undefined : state.share}
          max={1}
          aria-label={label}
        />
      </span>
    )
  }
  if (state.status === 'failed') return <span className="text-destructive">{state.message}</span>
  const { record } = state
  return (
    <span className="text-muted-foreground">
      {state.resumed ? 'Made earlier' : `Model ${seconds(record.seconds)}`}
      {!state.resumed && record.stats.reads && ` · ${record.stats.reads.passes} reads`}
      {!state.resumed &&
        record.stats.decompression &&
        record.stats.decompression.batchCalls > 0 &&
        (record.stats.decompression.pointCalls ? ' · mixed LAZ' : ' · batched LAZ')}
      {!state.resumed &&
        record.stats.normalization &&
        (record.stats.normalization.engine === 'rust-wasm'
          ? ' · Rust heights'
          : record.stats.normalization.engine === 'mixed'
            ? ' · Rust + JS heights'
            : record.stats.normalization.reason
              ? ' · JS fallback'
              : ' · JS heights')}
      {record.maxHeightM != null && ` · tallest ${record.maxHeightM.toFixed(1)} m`}
    </span>
  )
}

export function TileChmWorkspace({ basemap }: { basemap: Basemap }) {
  const run = useTileChmRun()
  const [pickError, setPickError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const writable = canWriteFolders()
  const style = useMemo(() => rasterSource('meta-chm-v2')?.style ?? null, [])
  const legend = useMemo(() => (style ? styleLegend(style, 'm') : []), [style])

  useEffect(() => {
    if (!run.running) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => {
      window.clearInterval(timer)
      setNow(Date.now())
    }
  }, [run.running])

  const choose = async () => {
    setPickError(null)
    try {
      const folder = await pickWritableFolder()
      if (folder) await run.open(folder)
    } catch (e) {
      setPickError(e instanceof Error ? e.message : String(e))
    }
  }

  const left = run.tiles.length - run.counts.done
  const plan = useMemo(() => {
    if (run.running && run.estimate) return run.estimate
    const pending = run.tiles.flatMap((t, i) => (run.states[t.name]?.status === 'done' ? [] : [i]))
    return estimateTileRun(run.tiles, pending, run.matchEdges, run.workerCount)
  }, [run.tiles, run.states, run.matchEdges, run.workerCount, run.running, run.estimate])
  const elapsed = run.started == null ? 0 : Math.max(0, (now - run.started) / 1000)
  const remaining = run.running
    ? modelSecondsLeft(run.tiles, run.states, run.workerCount, now, { ...plan, elapsed })
    : null
  const surveys = [...new Set(run.tiles.map(surveyOf))]
  const mosaics = [...finishedSurveys(run.tiles, run.states)]
  const totalBytes = run.tiles.reduce((s, t) => s + t.size, 0)

  const download = async (name: string) => {
    const blob = await run.folder?.read(name)
    if (blob) downloadBlob(blob, name)
  }

  const sidebar = (
    <>
      <SidebarSection
        title="Your tiles"
        subtitle="Download LidarBC point cloud tiles into one folder, then choose it here."
        actions={
          <InfoTip label="How a tile is made">
            Each tile is made in this browser by FAIB’s method as lidR runs it: withheld returns and classes 7 and 18
            are dropped, the ground returns (classes 2 and 9) are triangulated, every return takes its height above the
            triangle under it, heights above {CHM_MAX_HEIGHT_M} m are dropped, and each 1 m cell takes its highest
            return, with 0 for anything below the ground. On the Albreda tile (28 million returns) 99.75% of cells equal
            lidR’s to the millimetre; the rest lie near the edge of the survey, where lidR’s 200 m chunks triangulate
            differently. The file is read in chunks and never loaded whole. Standard format 6 LAZ tiles use batched
            decoding automatically when available. The Rust switch controls height calculations separately.
          </InfoTip>
        }
      >
        <div className="flex flex-wrap gap-2">
          {writable && (
            <Button size="sm" onClick={choose} disabled={run.running || run.scanning}>
              <FolderOpen className="size-4" aria-hidden="true" />
              Choose folder
            </Button>
          )}
          <FileButton
            size="sm"
            variant={writable ? 'outline' : 'default'}
            label={writable ? 'Read a folder only' : 'Choose folder'}
            multiple
            disabled={run.running || run.scanning}
            inputProps={{ ...({ webkitdirectory: '' } as object) }}
            onFiles={(files) => void run.open(memoryFolder(files))}
          >
            {!writable && <FolderOpen className="size-4" aria-hidden="true" />}
            {writable ? 'Read a folder only' : 'Choose folder'}
          </FileButton>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {writable
            ? `The canopy models are written into a “${CHM_OUTPUT_FOLDER}” folder inside the one you choose, and a later visit carries on where this one stopped. “Read a folder only” keeps them in this visit to download.`
            : 'This browser can read a folder but not write to it, so the canopy models are kept for this visit to download. Chrome and Edge write them into the folder and carry on where a run stopped.'}{' '}
          <Link to={`${LIDAR_BASE}coverage/`} className="underline underline-offset-2">
            Find tiles in BC coverage
          </Link>
          .
        </p>
        {pickError && (
          <InlineAlert tone="error" className="mt-2">
            {pickError}
          </InlineAlert>
        )}
        {run.scanning && (
          <InlineAlert loading className="mt-2">
            Reading the tiles’ headers…
          </InlineAlert>
        )}
        {run.folder && !run.scanning && (
          <KeyValueRows
            className="mt-3"
            rows={[
              { label: 'Folder', value: run.folder.label },
              {
                label: 'Tiles',
                value: `${count(run.tiles.length)} · ${megabytes(totalBytes)} · ${count(run.tiles.reduce((s, t) => s + t.points, 0))} returns`,
              },
              surveys.length > 1 && { label: 'Surveys', value: `${surveys.length}, each its own mosaic` },
              { label: 'Made', value: `${count(run.counts.done)} of ${count(run.tiles.length)}` },
              run.counts.failed > 0 && { label: 'Failed', value: count(run.counts.failed) },
              {
                label: 'Saved to',
                value: run.folder.writable ? `${run.folder.label}/${CHM_OUTPUT_FOLDER}` : 'This visit only',
              },
            ]}
          />
        )}
        {run.folder && !run.scanning && !run.tiles.length && (
          <InlineAlert tone="warning" className="mt-2">
            No LAS or LAZ tiles were found at the top of this folder.
          </InlineAlert>
        )}
        {run.unreadable.length > 0 && (
          <InlineAlert tone="warning" className="mt-2" title={`${run.unreadable.length} files left out`}>
            <ul className="space-y-0.5">
              {run.unreadable.map((u) => (
                <li key={u.name}>
                  <span className="font-medium">{u.name}</span>: {u.message}
                </li>
              ))}
            </ul>
          </InlineAlert>
        )}
      </SidebarSection>

      {run.tiles.length > 0 && (
        <SidebarSection title="Run">
          <div className="space-y-2">
            <ToggleRow
              active={run.matchEdges}
              disabled={run.running || run.scanning}
              onClick={() => run.setMatchEdges(!run.matchEdges)}
              label="Join the ground over shared edges"
              description={`Each tile borrows ground within ${CHM_NEIGHBOUR_BUFFER_M} m of its edges. The first read also keeps the tile’s own ground when it fits in memory. Otherwise, joining can take a third read.`}
            />
            <p className="text-xs text-muted-foreground">
              {!run.matchEdges
                ? 'Each tile uses only its own ground.'
                : plan.lenders
                  ? `${plan.lenders} tiles can lend ground. The outside perimeter is still exposed.`
                  : left
                    ? 'No neighbouring ground available for the remaining tiles.'
                    : 'Check the outside perimeter.'}{' '}
              Heights near exposed edges can be too high or low. Include a ring of adjoining tiles from the same survey
              for areas of interest.
            </p>
            <RasterFormatField kind="height" value={run.formatId} onChange={run.setFormatId} />
            <ToggleRow
              active={run.rustHeights}
              disabled={run.running || run.scanning}
              onClick={() => run.setRustHeights(!run.rustHeights)}
              label="Use Rust for canopy heights"
              description="Experimental · JavaScript fallback"
            />
            {run.rustHeights && (
              <p className="text-xs text-muted-foreground">
                WebAssembly processes heights in batches. Allow up to 448 MiB extra per active tile during setup. Larger
                ground models use JavaScript. Finished tiles stay unchanged.
              </p>
            )}
            <div className="flex items-center justify-between gap-2 text-xs">
              <span>
                Tiles at once
                <InfoTip label="Tiles at once">
                  Each tile being made holds its ground model, about half a gigabyte for a 28-million-return tile. Two
                  at once suits a laptop with 16 GB of memory. One is safest with 8 GB. Joining reserves up to{' '}
                  {GROUND_CACHE_MIB * run.workerCount} MiB across this run to reuse ground.
                </InfoTip>
              </span>
              <AppSelect
                className="w-24"
                triggerAriaLabel="Tiles at once"
                value={String(run.workerCount)}
                disabled={run.running || run.scanning}
                onValueChange={(v) => run.setWorkerCount(Number(v))}
                options={Array.from({ length: MAX_WORKERS }, (_, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                }))}
              />
            </div>
            {!run.running && left > 0 && (
              <p className="text-xs text-muted-foreground">
                Allow about {seconds(plan.low)}–{seconds(plan.high)} for {count(left)} {left === 1 ? 'tile' : 'tiles'}
                {plan.lenders > 0 ? ', including the shared ground pass' : ''}. This LAZ estimate depends on the
                computer, ground density and saved work.
              </p>
            )}
            <div className="flex gap-2">
              {run.running ? (
                <Button size="sm" variant="outline" onClick={run.stop}>
                  <Square className="size-4" aria-hidden="true" />
                  Stop
                </Button>
              ) : (
                <Button size="sm" onClick={() => void run.start(plan)} disabled={left === 0 || run.scanning}>
                  <Play className="size-4" aria-hidden="true" />
                  {run.counts.failed > 0
                    ? 'Retry unfinished tiles'
                    : run.counts.done > 0 && left > 0
                      ? `Make the other ${count(left)}`
                      : left
                        ? `Make ${count(left)} ${left === 1 ? 'tile' : 'tiles'}`
                        : 'All made'}
                </Button>
              )}
            </div>
            {run.started != null && (
              <p className="text-xs text-muted-foreground">
                {seconds(elapsed)} {run.running ? 'so far' : 'total for this run'}
                {run.running &&
                  run.estimate &&
                  (remaining != null
                    ? remaining < 2
                      ? ' · finishing'
                      : ` · about ${seconds(remaining)} left at this pace`
                    : elapsed >= run.estimate.high
                      ? ' · taking longer than estimated'
                      : elapsed >= run.estimate.low
                        ? ' · measuring progress'
                        : ` · about ${seconds(run.estimate.low - elapsed)}–${seconds(run.estimate.high - elapsed)} left`)}
              </p>
            )}
            {run.runError && <InlineAlert tone="error">{run.runError}</InlineAlert>}
          </div>
        </SidebarSection>
      )}

      {run.tiles.length > 0 && (
        <SidebarSection title="Tiles" subtitle="One canopy height model each, at 1 m on the tile’s own grid and CRS.">
          <ul className="divide-y divide-border text-xs" aria-label="Tiles">
            {run.tiles.map((t) => {
              const state = run.states[t.name]
              const names = outputNames(t)
              return (
                <li key={t.name} className="flex items-start gap-2 py-1.5" data-status={state?.status ?? 'waiting'}>
                  <MapSwatch color={STATUS_COLOURS[state?.status ?? 'waiting']} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium" title={t.name}>
                      {t.lidarBc ? `${t.lidarBc.tile} · ${t.lidarBc.year}` : t.name}
                    </p>
                    <StatusLine state={state} />
                  </div>
                  {state?.status === 'done' && !run.folder?.writable && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      className="shrink-0"
                      aria-label={`Download ${names.tif}`}
                      title={`Download ${names.tif}`}
                      onClick={() => void download(names.tif)}
                    >
                      <Download className="size-4" aria-hidden="true" />
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        </SidebarSection>
      )}

      {run.counts.done > 0 && (
        <SidebarSection title="Mosaic">
          <p className="text-xs text-muted-foreground">
            Keep each VRT beside its survey’s GeoTIFFs. QGIS and GDAL use the last valid tile at overlaps in the
            standard VRT.
          </p>
          {mosaics.some(([, m]) => m.files.length > 1) && (
            <p className="mt-2 text-xs text-muted-foreground">
              The maximum VRT keeps the tallest valid height in each overlap. Use it for tiles from the same flight with
              joined ground. Requires GDAL 3.12 or newer.
            </p>
          )}
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() =>
              downloadBlob(
                new Blob(
                  [
                    JSON.stringify(
                      run.tiles.flatMap((t) => {
                        const state = run.states[t.name]
                        return state?.status === 'done' ? [state.record] : []
                      }),
                      null,
                      2,
                    ),
                  ],
                  { type: 'application/json' },
                ),
                'canopy-records.json',
              )
            }
          >
            Download tile timings and details
          </Button>
          <ul className="mt-2 space-y-1 text-xs">
            {mosaics.map(([s, { epsg, files }]) => (
              <li key={s} className="flex flex-wrap items-center justify-between gap-2">
                <span className="truncate font-mono">{vrtName(s)}</span>
                {!run.folder?.writable && (
                  <Button size="sm" variant="outline" onClick={() => void download(vrtName(s))}>
                    Download
                  </Button>
                )}
                {files.length > 1 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={run.running}
                    onClick={() =>
                      downloadBlob(
                        new Blob([chmVrt(epsg, files, 'max')], { type: 'application/xml' }),
                        vrtName(s).replace(/\.vrt$/, '_max.vrt'),
                      )
                    }
                  >
                    Download maximum VRT
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </SidebarSection>
      )}

      {legend.length > 0 && run.counts.done > 0 && (
        <SidebarSection title="Canopy height" variant="subsection">
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            {legend.map((row) => (
              <li key={row.label} className="flex items-center gap-2">
                <MapSwatch color={row.color} />
                {row.label}
              </li>
            ))}
          </ul>
        </SidebarSection>
      )}
    </>
  )

  return (
    <LidarToolLayout
      toolId="tiles"
      sidebar={sidebar}
      mobilePeekSubtitle={
        run.tiles.length
          ? `${count(run.counts.done)} of ${count(run.tiles.length)} tiles made`
          : 'Choose a folder of tiles'
      }
    >
      <TileMap basemap={basemap} tiles={run.tiles} states={run.states} folder={run.folder} />
    </LidarToolLayout>
  )
}

// Progress belongs to the sidebar. Rebuild map sources only when an outline or picture changes.
type TileMapProps = Pick<ReturnType<typeof useTileChmRun>, 'tiles' | 'states' | 'folder'> & { basemap: Basemap }
const TileMap = memo(
  function TileMap({ basemap, ...run }: TileMapProps) {
    const outlines = useMemo<FeatureCollection<Polygon> | null>(() => {
      if (!run.tiles.length) return null
      return {
        type: 'FeatureCollection',
        features: run.tiles.flatMap((t) => {
          if (!t.epsg) return []
          const corners = gridCorners(t.epsg, t.box[0], t.box[3], t.box[2], t.box[1])
          const status = run.states[t.name]?.status ?? 'waiting'
          return [
            {
              type: 'Feature' as const,
              id: t.name,
              properties: { name: t.name, status, colour: STATUS_COLOURS[status], points: t.points },
              geometry: { type: 'Polygon' as const, coordinates: [[...corners, corners[0]]] },
            },
          ]
        }),
      }
    }, [run.tiles, run.states])
    const bounds = useMemo<[number, number, number, number] | null>(() => {
      const ring = outlines?.features.flatMap((f) => f.geometry.coordinates[0])
      if (!ring?.length) return null
      const xs = ring.map((p) => p[0]),
        ys = ring.map((p) => p[1])
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }, [outlines])

    return (
      <div className="relative min-h-0 flex-1">
        <Map
          className="absolute inset-0"
          styles={basemapStyles(basemap)}
          controls={
            <MapControls position="top-right" showZoom showCompass>
              <LidarLayersControl />
            </MapControls>
          }
          center={BC_CENTRE}
          zoom={6}
        >
          <SatelliteImagery visible={basemap === 'satellite'} />
          <LidarTerrain />
          <LidarLayersPane />
          <FitTo bounds={bounds} />
          <CarriedWithMap
            give={() => {
              const style = rasterSource('meta-chm-v2')?.style
              const made = run.tiles.flatMap((tile) => {
                const state = run.states[tile.name]
                return state?.status === 'done' && state.picture ? [{ tile, record: state.record }] : []
              })
              return { grids: run.folder && style ? tileModelGrids(run.folder, made, style) : [] }
            }}
          />
          {run.tiles.map((t) => {
            const state = run.states[t.name]
            return state?.status === 'done' && state.picture ? (
              <MapImageLayer
                key={t.name}
                id={`tile-chm-${outputNames(t).tif}`}
                image={state.picture.image}
                coordinates={state.picture.coordinates}
                opacity={0.9}
                resampling="nearest"
              />
            ) : null
          })}
          {outlines && (
            <MapGeoJsonLayer
              data={outlines}
              layerOrder={2}
              idProperty="name"
              color={['get', 'colour']}
              fillOpacity={0}
              lineWidth={1.5}
              lineOpacity={0.9}
              hoverHtml={(p) =>
                mapTooltipHtml({ title: String(p.name), subtitle: STATUS_TEXT[p.status as TileState['status']] })
              }
            />
          )}
        </Map>
      </div>
    )
  },
  (prev, next) =>
    prev.basemap === next.basemap &&
    prev.tiles === next.tiles &&
    prev.folder === next.folder &&
    next.tiles.every((t) => {
      const a = prev.states[t.name],
        b = next.states[t.name]
      return a === b || (a?.status === 'working' && b?.status === 'working')
    }),
)
