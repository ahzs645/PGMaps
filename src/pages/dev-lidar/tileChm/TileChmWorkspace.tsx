import { useEffect, useMemo, useState } from 'react'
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
import { CHM_OUTPUT_FOLDER, outputNames, surveyOf, vrtName } from '@/lib/lidar/tileChmFolder'
import { CHM_MAX_HEIGHT_M, CHM_NEIGHBOUR_BUFFER_M } from '@/lib/lidar/tileChm'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { styleLegend } from '@/lib/rasterSources/style'
import type { Basemap } from '../basemaps'
import { tileModelGrids } from '../carried'
import { LidarLayersControl, LidarLayersPane, LidarTerrain } from '../LidarMap'
import { LidarToolLayout } from '../LidarToolLayout'
import { LIDAR_BASE } from '../workspaceTools'
import { canWriteFolders, memoryFolder, pickWritableFolder } from './chmFolderAccess'
import { gridCorners, MAX_WORKERS, phaseLabel, useTileChmRun, type TileState } from './useTileChmRun'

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
const seconds = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`)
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
  if (!state || state.status === 'waiting') return <span className="text-muted-foreground">Waiting</span>
  if (state.status === 'working')
    return (
      <span className="flex min-w-0 items-center gap-2">
        <span className="truncate">{phaseLabel(state.phase)}</span>
        <progress className="h-1.5 w-16 shrink-0" value={state.share} max={1} aria-label={phaseLabel(state.phase)} />
      </span>
    )
  if (state.status === 'failed') return <span className="text-destructive">{state.message}</span>
  const { record } = state
  return (
    <span className="text-muted-foreground">
      {state.resumed ? 'Made earlier' : `Made in ${seconds(record.seconds)}`}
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
    return () => window.clearInterval(timer)
  }, [run.running])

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

  const choose = async () => {
    setPickError(null)
    try {
      const folder = await pickWritableFolder()
      if (folder) await run.open(folder)
    } catch (e) {
      setPickError(e instanceof Error ? e.message : String(e))
    }
  }

  const made = run.tiles.filter(
    (t) => run.states[t.name]?.status === 'done' && !(run.states[t.name] as { resumed?: boolean }).resumed,
  )
  const meanSeconds = made.length
    ? made.reduce((s, t) => s + (run.states[t.name] as Extract<TileState, { status: 'done' }>).record.seconds, 0) /
      made.length
    : null
  const left = run.counts.waiting + run.counts.working
  const surveys = [...new Set(run.tiles.map(surveyOf))]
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
            differently. The file is read in chunks and never loaded whole.
          </InfoTip>
        }
      >
        <div className="flex flex-wrap gap-2">
          {writable && (
            <Button size="sm" onClick={choose} disabled={run.running}>
              <FolderOpen className="size-4" aria-hidden="true" />
              Choose folder
            </Button>
          )}
          <FileButton
            size="sm"
            variant={writable ? 'outline' : 'default'}
            label={writable ? 'Read a folder only' : 'Choose folder'}
            multiple
            disabled={run.running}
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
              disabled={run.running}
              onClick={() => run.setMatchEdges(!run.matchEdges)}
              label="Join the ground over shared edges"
              description={`Each tile borrows its neighbours’ ground returns within ${CHM_NEIGHBOUR_BUFFER_M} m of its edge, so the ground model runs on over the edge. Costs one more read of each tile.`}
            />
            <RasterFormatField kind="height" value={run.formatId} onChange={run.setFormatId} />
            <div className="flex items-center justify-between gap-2 text-xs">
              <span>
                Tiles at once
                <InfoTip label="Tiles at once">
                  Each tile being made holds its ground model, about half a gigabyte for a 28-million-return tile. Two
                  at once suits a laptop with 16 GB of memory; one is safest with 8 GB.
                </InfoTip>
              </span>
              <AppSelect
                className="w-24"
                triggerAriaLabel="Tiles at once"
                value={String(run.workerCount)}
                disabled={run.running}
                onValueChange={(v) => run.setWorkerCount(Number(v))}
                options={Array.from({ length: MAX_WORKERS }, (_, i) => ({
                  value: String(i + 1),
                  label: String(i + 1),
                }))}
              />
            </div>
            <div className="flex gap-2">
              {run.running ? (
                <Button size="sm" variant="outline" onClick={run.stop}>
                  <Square className="size-4" aria-hidden="true" />
                  Stop
                </Button>
              ) : (
                <Button size="sm" onClick={() => void run.start()} disabled={left === 0}>
                  <Play className="size-4" aria-hidden="true" />
                  {run.counts.done > 0 && left > 0
                    ? `Make the other ${count(left)}`
                    : left
                      ? `Make ${count(left)} tiles`
                      : 'All made'}
                </Button>
              )}
            </div>
            {run.running && run.started && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {seconds((now - run.started) / 1000)} so far
                {meanSeconds != null &&
                  ` · about ${seconds((meanSeconds * left) / Math.max(1, run.workerCount))} left at ${seconds(meanSeconds)} a tile`}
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
            A GDAL virtual raster for each survey sets its finished tiles side by side; QGIS and GDAL open it with the
            GeoTIFFs beside it. A cell on the line between two tiles takes the later tile’s returns only.
          </p>
          <ul className="mt-2 space-y-1 text-xs">
            {[...new Set(run.tiles.filter((t) => run.states[t.name]?.status === 'done').map(surveyOf))].map((s) => (
              <li key={s} className="flex items-center justify-between gap-2">
                <span className="truncate font-mono">{vrtName(s)}</span>
                {!run.folder?.writable && (
                  <Button size="sm" variant="outline" onClick={() => void download(vrtName(s))}>
                    Download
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
    </LidarToolLayout>
  )
}
