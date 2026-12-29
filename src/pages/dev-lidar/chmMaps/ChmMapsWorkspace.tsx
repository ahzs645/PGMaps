import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { InfoTip } from '@/components/ui/info-tip'
import { Map, MapControls, MapMarker, MarkerContent, type MapViewport } from '@/components/ui/map'
import { FileCode2 } from 'lucide-react'
import { CarriedWithMap } from '@/components/ui/map-carried'
import { MapControlButton } from '@/components/ui/map-control-button'
import { useMapSaveHtml } from '@/components/ui/map-save-html'
import { MapImageLayer } from '@/components/ui/map-layers'
import { basemapStyles, SatelliteImagery } from '@/components/ui/map-satellite-imagery'
import { InlineAlert, KeyValueRows, MapSwatch, SidebarSection } from '@/components/ui/map-panels'
import { TabBar } from '@/components/ui/tab-bar'
import { TableFrame } from '@/components/ui/table-frame'
import { ExternalLink } from '@/components/ui/text-button'
import { DEFAULT_LOCALE } from '@/lib/format'
import {
  DIFFERENCE_CLASSES,
  differenceColours,
  type LidarGrid,
  type MapComparison,
  type PairStats,
} from '@/lib/lidar/chmMapComparison'
import { LIDAR_BC_SAMPLE_LAZ } from '@/lib/lidar/bcLidarIndex'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { cellValue, styleLegend } from '@/lib/rasterSources/style'
import { crsProjection, windowCellOf, type RasterWindow } from '@/lib/rasterSources/window'
import { LidarGalleryLayers, LidarLayersControl, LidarLayersPane, LidarTerrain } from '../LidarMap'
import { LidarToolLayout } from '../LidarToolLayout'
import { lidarSideGrid, publishedGrids } from '../carried'
import { useLidarBasemap } from '../lidarFrame'
import type { AnalysisSummary } from '../types'
import {
  COMPARED_MAPS,
  useChmMapComparison,
  type ComparedMapId,
  type CornerPicture,
  type MapRead,
} from './useChmMapComparison'

/** The day the tile's returns were flown, from its LidarBC file name (`LIDAR_BC_SAMPLE_LAZ`). */
const TILE_FLOWN = '2024-07-13'
const TILE_YEAR = 2024
const RESEARCH_NOTE = 'docs/research/lidar-chm-methods-and-sources-2026-12-03.md'

type Show = 'heights' | 'difference'
/** The place under the pointer and the panel it is over. */
interface Hover {
  at: [number, number]
  from: string
}
const SHOW_OPTIONS = [
  { value: 'heights' as const, label: 'Heights' },
  { value: 'difference' as const, label: 'Difference at 10 m' },
]

function metres(v: number | null | undefined, digits = 1, signed = false) {
  if (v == null || !Number.isFinite(v)) return '—'
  // Rounded first, so a value that prints as zero carries no sign.
  const r = Number(v.toFixed(digits)) || 0
  const text = Math.abs(r).toLocaleString(DEFAULT_LOCALE, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return `${r < 0 ? '−' : signed && r > 0 ? '+' : ''}${text} m`
}
const share = (v: number) => `${Math.round(v * 100)} %`
const yearOf = (date: string) => Number(date.slice(0, 4))
function yearsBefore(year: number) {
  const gap = TILE_YEAR - year
  return gap <= 0 ? 'the same year as the LiDAR' : `${gap} ${gap === 1 ? 'year' : 'years'} before the LiDAR`
}

/** The published maps' figures from the Colab runs on two other LidarBC tiles (research note, first round). */
const COLAB_FIGURES: { map: string; at: string; albreda: string; quesnel: string }[] = [
  { map: 'Meta CHM v2', at: '1 m', albreda: '−1.26 / 7.71 / 0.56', quesnel: '−1.61 / 4.41 / 0.74' },
  { map: 'Meta CHM v2', at: '10 m, mean', albreda: '−1.26 / 5.32 / 0.72', quesnel: '−1.60 / 2.49 / 0.90' },
  { map: 'Meta CHM v2', at: '10 m, highest', albreda: '−12.99 / 13.48 / 0.75', quesnel: '−10.18 / 10.25 / 0.75' },
  { map: 'Meta CHM v1', at: '1 m', albreda: '−5.45 / 9.20 / 0.57', quesnel: '−2.29 / 5.24 / 0.64' },
  { map: 'ETH 2020', at: '10 m, highest', albreda: '−2.78 / 9.15 / 0.54', quesnel: '+1.15 / 4.74 / 0.55' },
  // ECHOSAT sends no CORS headers, so it is compared on Colab only (the note's third round).
  { map: 'ECHOSAT, flight year', at: '10 m, highest', albreda: '−2.20 / 6.32 / 0.79', quesnel: '−1.85 / 3.73 / 0.79' },
]

/** The LiDAR's value under a lon/lat, `null` where it holds none. */
function lidarAt(grid: LidarGrid, lon: number, lat: number) {
  const [x, y] = crsProjection(grid.epsg).forward([lon, lat])
  const col = Math.floor((x - grid.bounds[0]) / grid.resolution),
    row = Math.floor((grid.bounds[3] - y) / grid.resolution)
  if (col < 0 || row < 0 || col >= grid.width || row >= grid.height) return null
  const v = grid.heights[row * grid.width + col]
  return Number.isFinite(v) ? v : null
}
/** A map's value under a lon/lat, on its own cells. */
function mapAt(windows: readonly RasterWindow[], read: MapRead, lon: number, lat: number) {
  if (read.state !== 'ready') return null
  for (const w of windows) {
    const [cx, cy] = windowCellOf(w)(lon, lat)
    const x = Math.floor(cx),
      y = Math.floor(cy)
    if (x < 0 || y < 0 || x >= w.width || y >= w.height) continue
    const raw = w.data[y * w.width + x]
    if (raw === w.nodata || read.side.source.values?.nodata?.includes(raw)) return null
    return cellValue(raw, read.side.source.values)
  }
  return null
}

/** The 10 m difference of one map as a picture on the LiDAR's block grid. */
function differencePicture(grid: LidarGrid, comparison: MapComparison): CornerPicture {
  const { values, width, height } = comparison.difference
  const toLonLat = crsProjection(grid.epsg)
  const x0 = grid.bounds[0],
    y0 = grid.bounds[3],
    x1 = x0 + width * comparison.blockM,
    y1 = y0 - height * comparison.blockM
  const corner = (x: number, y: number) => toLonLat.inverse([x, y]) as [number, number]
  return {
    image: new ImageData(differenceColours(values), width, height),
    coordinates: [corner(x0, y0), corner(x1, y0), corner(x1, y1), corner(x0, y1)],
  }
}

/** The panels are too small for a status bar, where a map keeps *Save as a web page*. */
function SavePanel() {
  const { open, dialog } = useMapSaveHtml()
  return (
    <>
      <MapControlButton label="Save the comparison as a web page" onClick={open}>
        <FileCode2 className="size-4" aria-hidden="true" />
      </MapControlButton>
      {dialog}
    </>
  )
}

function Panel({
  title,
  subtitle,
  readout,
  children,
  viewport,
  onViewport,
  onHover,
  first,
  note,
  hover,
}: {
  hover: Hover | null
  title: string
  subtitle: ReactNode
  readout: ReactNode
  children?: ReactNode
  viewport: MapViewport
  onViewport: (v: MapViewport) => void
  onHover: (hover: Hover | null) => void
  first: boolean
  note?: ReactNode
}) {
  // Every panel shows the workspace's basemap and gallery layers; the first carries the Layers button.
  const [basemap] = useLidarBasemap()
  // `onHover` is a state setter and `title` fixed, so the map is told once, when it is made.
  const attach = useCallback(
    (map: MapLibreMap) => {
      let frame = 0
      const move = (e: MapMouseEvent) => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => onHover({ at: [e.lngLat.lng, e.lngLat.lat], from: title }))
      }
      const out = () => {
        cancelAnimationFrame(frame)
        onHover(null)
      }
      map.on('mousemove', move)
      map.on('mouseout', out)
      return () => {
        cancelAnimationFrame(frame)
        map.off('mousemove', move)
        map.off('mouseout', out)
      }
    },
    [onHover, title],
  )
  return (
    <section className="relative flex min-h-0 flex-col overflow-hidden rounded-md border bg-card" aria-label={title}>
      <header className="flex shrink-0 items-baseline justify-between gap-2 border-b px-2.5 py-1.5">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
        </div>
        <p className="shrink-0 font-mono text-xs tabular-nums" aria-live="off">
          {readout}
        </p>
      </header>
      <div className="relative min-h-[11rem] flex-1">
        {note ? (
          <div className="absolute inset-0 overflow-y-auto p-3 text-xs leading-5 text-muted-foreground">{note}</div>
        ) : (
          <Map
            className="absolute inset-0"
            viewport={viewport}
            onViewportChange={onViewport}
            onMapCreate={attach}
            styles={basemapStyles(basemap)}
            controls={
              first ? (
                <MapControls position="top-right" showZoom showCompass comparison>
                  <LidarLayersControl />
                  <SavePanel />
                </MapControls>
              ) : null
            }
            essentials={first ? { statusBar: false } : false}
          >
            <SatelliteImagery visible={basemap === 'satellite'} />
            <LidarTerrain />
            {first ? <LidarLayersPane /> : <LidarGalleryLayers />}
            {children}
            {/* Not under the pointer itself: a marker there takes the pointer from the map. */}
            {hover && hover.from !== title && (
              <MapMarker longitude={hover.at[0]} latitude={hover.at[1]}>
                <MarkerContent>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none block size-3 rounded-full border-2 border-foreground bg-background/40"
                  />
                </MarkerContent>
              </MapMarker>
            )}
          </Map>
        )}
      </div>
    </section>
  )
}

function StatsRows({ label, stats }: { label: string; stats: PairStats | null }) {
  if (!stats) return null
  return (
    <tr>
      <th scope="row" className="text-muted-foreground">
        {label}
      </th>
      <td>{metres(stats.biasM, 2, true)}</td>
      <td>{metres(stats.maeM, 2)}</td>
      <td>{stats.r == null ? '—' : stats.r.toLocaleString(DEFAULT_LOCALE, { maximumFractionDigits: 2 })}</td>
    </tr>
  )
}

function MapFigures({ read }: { read: MapRead }) {
  if (read.state === 'loading') return <InlineAlert loading>Reading over the tile…</InlineAlert>
  if (read.state === 'unreadable')
    return (
      <p className="text-xs leading-5 text-muted-foreground">
        Not read here: {read.source.unavailable} Its figures from the Colab runs are below.
      </p>
    )
  if (read.state === 'error') return <InlineAlert tone="error">{read.message}</InlineAlert>
  const { comparison: c, cellM } = read.side
  return (
    <div className="space-y-2">
      <TableFrame>
        <EngineeringTable rowHeaders compact>
          <thead>
            <tr>
              <ColumnHeader label="Map less LiDAR" className="text-left" />
              <ColumnHeader label="Bias" />
              <ColumnHeader label="MAE" />
              <ColumnHeader label="r" />
            </tr>
          </thead>
          <tbody>
            <StatsRows label="1 m, cell for cell" stats={c.atCell} />
            <StatsRows label={`${c.blockM} m, LiDAR mean`} stats={c.blockMean} />
            <StatsRows label={`${c.blockM} m, LiDAR highest`} stats={c.blockMax} />
          </tbody>
        </EngineeringTable>
      </TableFrame>
      <p className="text-xs text-muted-foreground">
        Bias by LiDAR height ({c.blockM} m, against the LiDAR mean):{' '}
        {c.blockMean.byClass.map((k) => `${k.label} ${metres(k.biasM, 1, true)}`).join(' · ') || 'too few blocks'}
      </p>
      <p className="text-xs text-muted-foreground">
        Cells about {metres(cellM, 1)} · holds a value at {share(c.coveredShare)} of the LiDAR’s cells ·{' '}
        {c.blockMean.n.toLocaleString(DEFAULT_LOCALE)} blocks compared
      </p>
    </div>
  )
}

/**
 * The bundled tile's own canopy height model beside the published maps over the same ground, read
 * live, on linked maps with one crosshair. The figures are measured here as the Colab comparison
 * measures them (`chmMapComparison.ts`).
 */
export function ChmMapsWorkspace({
  summary,
  error,
  analysisBase,
  onRetry,
}: {
  summary: AnalysisSummary | null
  error: string
  analysisBase: string
  onRetry: () => void
}) {
  const style = useMemo(() => rasterSource('meta-chm-v2')?.style ?? null, [])
  const { lidar, reads } = useChmMapComparison(analysisBase, summary, style)
  const [show, setShow] = useState<Show>('heights')
  const [hover, setHover] = useState<Hover | null>(null)
  const bounds = summary?.bounds_wgs84
  const [viewport, setViewport] = useState<MapViewport>({
    center: [-122.8125, 53.8938],
    zoom: 14.3,
    bearing: 0,
    pitch: 0,
  })
  useEffect(() => {
    if (bounds) setViewport((v) => ({ ...v, center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds?.join(',')])
  const legend = useMemo(() => (style ? styleLegend(style, 'm') : []), [style])
  const differences = useMemo(() => {
    const grid = lidar.side?.grid
    const out: Partial<Record<ComparedMapId, CornerPicture>> = {}
    if (!grid || show !== 'difference') return out
    for (const id of COMPARED_MAPS) {
      const read = reads[id]
      if (read?.state === 'ready') out[id] = differencePicture(grid, read.side.comparison)
    }
    return out
  }, [lidar.side, reads, show])

  const grid = lidar.side?.grid ?? null
  const lidarValue = hover && grid ? lidarAt(grid, hover.at[0], hover.at[1]) : null
  const sidebar = (
    <>
      <SidebarSection
        title="Canopy height: LiDAR against the maps"
        actions={
          <InfoTip label="How this is measured">
            Each map is read live over the tile and drawn on its own cells. For the figures it is sampled at the centre
            of every 1 m LiDAR cell (nearest cell), then compared cell for cell where the map is finer than 2 m, and in
            10 m blocks as the map’s mean against the LiDAR’s mean and highest height. A block counts when 90 % of its
            cells hold a value. This is how the Colab comparison in {RESEARCH_NOTE} measures them.
          </InfoTip>
        }
      >
        <p className="text-sm leading-6 text-muted-foreground">
          The bundled tile’s own canopy height model, measured from its returns, beside the published canopy height maps
          over the same ground. Move over any map to read every map at that place.
        </p>
        <KeyValueRows
          size="xs"
          rows={[
            { label: 'LiDAR', value: 'LidarBC 093G086 4.4.4' },
            { label: 'Flown', value: TILE_FLOWN },
            { label: 'Surface', value: 'Highest return less ground, 1 m' },
            summary && { label: 'Returns', value: summary.source_points.toLocaleString(DEFAULT_LOCALE) },
          ]}
        />
        <p className="text-xs text-muted-foreground">
          Point cloud: <ExternalLink href={LIDAR_BC_SAMPLE_LAZ}>LidarBC</ExternalLink> (a link only; the object store
          does not let a page read it).
        </p>
      </SidebarSection>
      <SidebarSection title="Show">
        <TabBar label="What the maps show" value={show} onChange={setShow} options={SHOW_OPTIONS} />
        <ul className="mt-2 space-y-1 text-xs" aria-label="Legend">
          {(show === 'heights' ? legend : DIFFERENCE_CLASSES).map((row) => (
            <li key={row.label} className="flex items-center gap-2">
              <MapSwatch color={row.color ?? 'transparent'} />
              {row.label}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">
          {show === 'heights'
            ? 'The block map sheet’s canopy classes, the same on every map.'
            : 'Map less LiDAR, each 10 m block’s mean. The LiDAR panel keeps its heights.'}
        </p>
      </SidebarSection>
      {COMPARED_MAPS.map((id) => {
        const read = reads[id]
        const source = rasterSource(id)
        return (
          <SidebarSection key={id} title={source?.label ?? id} variant="subsection" subtitle={source?.detail}>
            {read ? <MapFigures read={read} /> : <InlineAlert loading>Waiting for the LiDAR…</InlineAlert>}
          </SidebarSection>
        )
      })}
      <SidebarSection
        title="On two other tiles (Colab)"
        subtitle="Bias / MAE / r in m, map less LiDAR"
        variant="subsection"
      >
        <TableFrame>
          <EngineeringTable rowHeaders compact>
            <thead>
              <tr>
                <ColumnHeader label="Map, compared at" className="text-left" />
                <ColumnHeader label="Albreda 2020" />
                <ColumnHeader label="Quesnel 2023" />
              </tr>
            </thead>
            <tbody>
              {COLAB_FIGURES.map((row) => (
                <tr key={row.map + row.at}>
                  <th scope="row" className="text-muted-foreground">
                    {row.map}, {row.at}
                  </th>
                  <td>{row.albreda}</td>
                  <td>{row.quesnel}</td>
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
        <p className="mt-2 text-xs text-muted-foreground">
          From lidR’s highest return at 1 m on those tiles; method and every figure in {RESEARCH_NOTE}.
        </p>
      </SidebarSection>
    </>
  )

  const subtitleOf = (id: ComparedMapId, read: MapRead | undefined) => {
    if (id === 'eth-2020') return `Sentinel-2 and GEDI for 2020 · ${yearsBefore(2020)}`
    if (id === 'meta-chm-v1') return 'Maxar imagery; its dates vary by place'
    if (read?.state === 'ready' && read.side.dates)
      return `Imagery ${read.side.dates.from} to ${read.side.dates.to} · ${yearsBefore(yearOf(read.side.dates.to))}`
    return 'Maxar imagery of 2012–2020'
  }

  return (
    <LidarToolLayout
      toolId="maps"
      label="LiDAR canopy height against published maps"
      mobilePeekSubtitle="LiDAR against Meta CHM v2 and ETH 2020"
      sidebar={sidebar}
    >
      {!summary ? (
        <div className="m-4 space-y-2">
          {error ? (
            <InlineAlert tone="error" title="Could not load the LiDAR analysis">
              {error}{' '}
              <button type="button" className="underline" onClick={onRetry}>
                Retry
              </button>
            </InlineAlert>
          ) : (
            <InlineAlert loading>Loading the completed LiDAR analysis…</InlineAlert>
          )}
        </div>
      ) : (
        <div className="grid h-full min-h-0 grid-cols-1 gap-2 overflow-y-auto bg-muted/30 p-2 sm:grid-cols-2 sm:grid-rows-2 sm:overflow-hidden">
          <Panel
            title="LiDAR, 1 m"
            subtitle={`LidarBC, flown ${TILE_FLOWN}`}
            readout={hover ? metres(lidarValue) : ''}
            viewport={viewport}
            onViewport={setViewport}
            onHover={setHover}
            hover={hover}
            first
            note={
              lidar.error ? (
                <InlineAlert tone="error">{lidar.error}</InlineAlert>
              ) : !lidar.side ? (
                <InlineAlert loading>Reading the tile’s canopy height model…</InlineAlert>
              ) : undefined
            }
          >
            {/* Saved from this panel, the page holds every map of the comparison. */}
            <CarriedWithMap
              give={() => ({
                grids:
                  grid && style
                    ? [
                        lidarSideGrid(grid, style),
                        ...COMPARED_MAPS.flatMap((id) => {
                          const read = reads[id]
                          return read?.state === 'ready' ? publishedGrids(id, read.side, grid, style) : []
                        }),
                      ]
                    : [],
              })}
            />
            {lidar.side && (
              <MapImageLayer
                id="chm-lidar"
                image={lidar.side.picture.image}
                coordinates={lidar.side.picture.coordinates}
                opacity={0.9}
                resampling="nearest"
              />
            )}
          </Panel>
          {COMPARED_MAPS.map((id) => {
            const read = reads[id]
            const source = rasterSource(id)
            const value =
              hover && read?.state === 'ready' ? mapAt(read.side.windows, read, hover.at[0], hover.at[1]) : null
            const difference = differences[id]
            return (
              <Panel
                key={id}
                title={source?.label ?? id}
                subtitle={subtitleOf(id, read)}
                readout={
                  hover && read?.state === 'ready'
                    ? value == null
                      ? '—'
                      : lidarValue == null
                        ? metres(value)
                        : `${metres(value)} (${metres(value - lidarValue, 1, true)})`
                    : ''
                }
                viewport={viewport}
                onViewport={setViewport}
                onHover={setHover}
                hover={hover}
                first={false}
                note={
                  read?.state === 'unreadable' ? (
                    <>
                      <p className="font-medium text-foreground">Not readable from a web page</p>
                      <p className="mt-1">{read.source.unavailable}</p>
                      {read.source.instead && <p className="mt-1">{read.source.instead}</p>}
                      <p className="mt-1">
                        On Colab it read 2–5 m lower than Meta CHM v2, with the same pattern: short cover high, tall
                        trees low (sidebar).
                      </p>
                    </>
                  ) : read?.state === 'error' ? (
                    <InlineAlert tone="error">{read.message}</InlineAlert>
                  ) : !read || read.state === 'loading' ? (
                    <InlineAlert loading>Reading {source?.label ?? id} over the tile…</InlineAlert>
                  ) : undefined
                }
              >
                {read?.state === 'ready' &&
                  (difference ? (
                    <MapImageLayer
                      id={`chm-${id}-difference`}
                      image={difference.image}
                      coordinates={difference.coordinates}
                      opacity={0.9}
                      resampling="nearest"
                    />
                  ) : (
                    read.side.pictures.map((p, i) => (
                      <MapImageLayer
                        key={i}
                        id={`chm-${id}-${i}`}
                        image={p.image}
                        coordinates={p.coordinates}
                        opacity={0.9}
                        resampling="nearest"
                        attribution={read.side.source.credit}
                      />
                    ))
                  ))}
              </Panel>
            )
          })}
        </div>
      )}
    </LidarToolLayout>
  )
}
