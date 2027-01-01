import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { GeoTIFF } from 'geotiff'
import { desktopBridge } from '@/lib/desktop/bridge'
import { formatBytes } from '@/lib/lidar/bcLidarIndex'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { RasterFormatField, useRasterFormatChoice } from '@/components/ui/raster-format-field'
import type { RasterFormatId } from '@/lib/geotiff/tiffFormats'
import {
  demDownloadBatches,
  detailWindow,
  makeDemBoxes,
  projectDetailAreas,
  HRDEM_MAX_DOWNLOAD_BOXES,
  HRDEM_MAX_DOWNLOAD_CELLS,
  type DetailArea,
  type DemBox,
} from './hrdem'
import { cdedTilesFor } from './cdedDem'
import {
  ACCESS_LABEL,
  DEM_SOURCES,
  USE_LABEL,
  availabilityLabel,
  cdedAvailability,
  demSource,
  recommendDemSource,
  touchesBc,
  type DemAvailabilities,
  type DemAvailability,
  type DemSourceId,
} from './demSources'
import { GEM15_CELL_M, GEM15_MAX_CELLS, GEM15_PAGE, GEM15_VIEWER, gem15CellsFor } from './gem15Dem'
import { findLidarBcDem, type LidarBcDemTile, type LidarBcStatus } from './lidarBcDem'
import { lidarBcFetchPlan, type LidarBcFetchPlan } from './lidarBcFetchPlan'
import type { LidarBcDemEvidence } from './lidarBcDemEvidence'
import { cellFactorFor, LOCAL_DEM_MAX_CELL_FACTOR } from './localDemWindow'
import { localMetricGrid, MAX_ROAD_RASTER_CELLS } from './terrain'
import type { Coordinate, RoadProject } from './types'

/**
 * Where the detailed terrain comes from: NRCan and Google's GEM-15 stream into the page; LidarBC and
 * CDED are downloaded, then read back. The dialog checks which hold terrain under the chosen area and
 * starts on the best (`demSources.ts`) until the reader picks another.
 */
export type DetailSource = DemSourceId

export type DetailWindow = ReturnType<typeof detailWindow>

const COUNT = new Intl.NumberFormat('en-CA', { maximumSignificantDigits: 2 })
/** A cell count as read: "14,000" or "3.6 million". */
const cellCount = (cells: number) => (cells < 1e6 ? COUNT.format(cells) : `${COUNT.format(cells / 1e6)} million`)

export function DetailAreaDialog({
  project,
  view,
  importedAreas,
  portalContainer,
  onClose,
  onPreview,
  onLoad,
  onDownload,
  onDownloadBoxes,
  onLoadFiles,
  onFetchLidarBc,
  onLoadCded,
  onLoadGem15,
  initialSource,
  initialAreaId,
}: {
  project: RoadProject
  view: Coordinate[]
  importedAreas?: DetailArea[] | null
  portalContainer: HTMLElement | null
  onClose: () => void
  onPreview: (boxes: DemBox[]) => void
  onLoad: (window: DetailWindow, nearbyFsr: boolean) => void
  onDownload: (boxes: DemBox[], nearbyFsr: boolean, format: RasterFormatId) => void
  onDownloadBoxes: (boxes: DemBox[]) => void
  /** LidarBC: read `area` (lon/lat, widened by its buffer) out of the downloaded files at `cellFactor` × their cell. */
  onLoadFiles: (area: { coordinates: Coordinate[]; bufferM: number }, files: File[], cellFactor: number) => void
  /** PGMaps Desktop: download `tiles` into the app's cache, then read `area` out of them. */
  onFetchLidarBc?: (
    area: { coordinates: Coordinate[]; bufferM: number },
    tiles: LidarBcDemTile[],
    cellFactor: number,
  ) => void
  /** BC CDED: read `area` out of the `.dem.zip` files the reader downloaded. */
  onLoadCded: (area: { coordinates: Coordinate[]; bufferM: number }, files: File[]) => void
  /** Google GEM-15: read `area` straight from its published COGs. */
  onLoadGem15: (area: { coordinates: Coordinate[]; bufferM: number }) => void
  /** A source to start on; without one the dialog starts on the best source for the area. */
  initialSource?: DetailSource
  /** An area to start on, e.g. `road:<id>` for the road whose sections asked for better terrain. */
  initialAreaId?: string
}) {
  const features = useMemo(() => importedAreas ?? projectDetailAreas(project), [project, importedAreas])
  const areas = useMemo<DetailArea[]>(
    () => [...(view.length ? [{ id: 'view', name: 'Current map view', coordinates: view }] : []), ...features],
    [features, view],
  )
  const [areaId, setAreaId] = useState(
    initialAreaId && areas.some((a) => a.id === initialAreaId)
      ? initialAreaId
      : importedAreas?.length
        ? 'batch'
        : (areas[0]?.id ?? ''),
  )
  const batch = areaId === 'batch'
  const [picked, setPicked] = useState<DetailSource | null>(initialSource ?? null)
  const filePicker = useRef<HTMLInputElement>(null)
  const cdedPicker = useRef<HTMLInputElement>(null)
  const [bufferM, setBufferM] = useState(100)
  const [nearbyFsr, setNearbyFsr] = useState(false)
  const [demFormat, setDemFormat] = useRasterFormatChoice('road-hrdem', 'elevation')
  const [omitted, setOmitted] = useState<string[]>([])
  const selection = useMemo(() => {
    const areasToBox = batch ? features : areas.filter((a) => a.id === areaId)
    try {
      return {
        boxes: makeDemBoxes(areasToBox, bufferM),
        error: areasToBox.length ? null : 'Choose an area.',
      }
    } catch (error) {
      return { boxes: [], error: error instanceof Error ? error.message : 'Choose an area.' }
    }
  }, [features, areas, areaId, batch, bufferM])
  // More boxes than one download takes start on the first batch that fits, not on a refusal.
  const batches = useMemo(() => (batch ? demDownloadBatches(selection.boxes) : []), [batch, selection])
  const [batchIndex, setBatchIndex] = useState<number | null>(0)
  const batchIds =
    batches.length > 1 && batchIndex !== null
      ? new Set(batches[Math.min(batchIndex, batches.length - 1)].map((b) => b.id))
      : null
  const isChosen = (box: DemBox) => (!batchIds || batchIds.has(box.id)) && !omitted.includes(box.id)
  const boxes = selection.boxes.filter(isChosen)
  const cells = boxes.reduce((n, b) => n + b.window.width * b.window.height, 0)
  const problem =
    selection.error ??
    boxes.find((b) => b.window.problem)?.window.problem ??
    (boxes.length > HRDEM_MAX_DOWNLOAD_BOXES || cells > HRDEM_MAX_DOWNLOAD_CELLS
      ? `Select at most ${HRDEM_MAX_DOWNLOAD_BOXES} boxes and ${HRDEM_MAX_DOWNLOAD_CELLS / 1e6} million cells per download.`
      : null)
  // LidarBC, GEM-15 and CDED read one area back into the project, sized in UTM, the projection their
  // files use: the NRCan box above is drawn in Canada-wide LCC and comes out turned, and up to 2.7×
  // larger, in UTM.
  const [cellFactor, setCellFactor] = useState(1)
  const area = useMemo(() => {
    const chosen = batch ? null : areas.find((a) => a.id === areaId)
    if (!chosen?.coordinates.length) return null
    const grid = localMetricGrid(chosen.coordinates[0])
    const points = chosen.coordinates.map(grid.toGrid)
    const west = Math.min(...points.map((p) => p[0])) - bufferM,
      east = Math.max(...points.map((p) => p[0])) + bufferM,
      south = Math.min(...points.map((p) => p[1])) - bufferM,
      north = Math.max(...points.map((p) => p[1])) + bufferM
    const ring = (
      [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ] as [number, number][]
    ).map(grid.toLonLat)
    return { coordinates: chosen.coordinates, ring, nativeCells: Math.ceil(east - west) * Math.ceil(north - south) }
  }, [areaId, areas, batch, bufferM])
  const loadArea = area ? { coordinates: area.coordinates, bufferM } : null
  const lidarCells = area ? area.nativeCells / cellFactor ** 2 : 0
  const neededFactor = area ? cellFactorFor(area.nativeCells) : 1
  const lidarProblem = !area
    ? 'Choose one block, road or the map view: LidarBC loads one area at a time.'
    : lidarCells > MAX_ROAD_RASTER_CELLS
      ? `This area needs about ${(lidarCells / 1e6).toFixed(1)} million ${cellFactor} m cells (limit ${(MAX_ROAD_RASTER_CELLS / 1e6).toFixed(2)} million). ${neededFactor <= LOCAL_DEM_MAX_CELL_FACTOR ? `Choose ${neededFactor} m cells, or pick` : 'Pick'} one road or a smaller buffer.`
      : null
  const gemCells = area ? Math.ceil(area.nativeCells / GEM15_CELL_M ** 2) : 0
  const gemTiles = useMemo(() => (area ? gem15CellsFor(area.ring) : []), [area])
  const gemProblem = !area
    ? 'Choose one block, road or the map view: GEM-15 loads one area at a time.'
    : gemCells > MAX_ROAD_RASTER_CELLS
      ? `This area needs about ${(gemCells / 1e6).toFixed(1)} million ${GEM15_CELL_M} m cells (limit ${(MAX_ROAD_RASTER_CELLS / 1e6).toFixed(2)} million). Pick one road or a smaller buffer.`
      : gemTiles.length > GEM15_MAX_CELLS
        ? `This area crosses ${gemTiles.length} GEM-15 cells (at most ${GEM15_MAX_CELLS}). Pick one road or a smaller buffer.`
        : null

  // What each source holds under the area, checked as soon as the area settles.
  const inBc = area ? touchesBc(area.ring) : false
  const checks = useCoverageChecks(area && !gemProblem ? area.ring : null, area ? area.ring : null)
  const lidar = useLidarBcTiles(area && inBc ? area.ring : null)
  // In PGMaps Desktop the app downloads the tiles itself; a browser can only link them.
  const desktop = !!onFetchLidarBc && !!desktopBridge()
  const fetchPlan = desktop && lidar.status === 'ready' ? lidarBcFetchPlan(lidar.tiles, lidar.evidence) : null
  const found: DemAvailabilities = batch
    ? {
        hrdem: {
          state: 'unchecked',
          reason: 'Each box is checked as it downloads; its coverage report says what it held.',
        },
        lidarbc: { state: 'unavailable', reason: 'LidarBC loads one area at a time.' },
        gem15: { state: 'unavailable', reason: 'GEM-15 loads one area at a time.' },
        cded: cdedAvailability(null),
      }
    : {
        hrdem: checks.hrdem,
        lidarbc: !area
          ? { state: 'none', reason: 'Choose an area.' }
          : inBc
            ? lidarAvailability(lidar)
            : { state: 'none', reason: 'LidarBC publishes in British Columbia only.' },
        gem15: gemProblem && area ? { state: 'too-large', reason: gemProblem } : checks.gem15,
        cded: cdedAvailability(area?.ring ?? null),
      }
  const recommendation = recommendDemSource(found)
  const unusable = (id: DetailSource) => found[id].state === 'unavailable'
  // The reader's choice stands; until they choose, the dialog follows the best source for the area.
  const source: DetailSource | null = batch ? 'hrdem' : picked && !unusable(picked) ? picked : recommendation.id
  const radioName = useId()

  return (
    <PanelDialog
      title="Load 1 m DEM"
      subtitle="Bare-earth terrain for an area. Loading replaces the calculation terrain; Undo restores it."
      size="md"
      portalContainer={portalContainer}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
          {source === 'gem15' ? (
            <Button size="sm" disabled={!loadArea || !!gemProblem} onClick={() => loadArea && onLoadGem15(loadArea)}>
              Load this area
            </Button>
          ) : source === 'cded' ? (
            <>
              <input
                ref={cdedPicker}
                type="file"
                multiple
                accept=".zip,.dem"
                className="hidden"
                aria-label="Downloaded CDED files"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  if (files.length && loadArea) onLoadCded(loadArea, files)
                }}
              />
              <Button size="sm" disabled={!loadArea} onClick={() => cdedPicker.current?.click()}>
                Load downloaded files…
              </Button>
            </>
          ) : source === 'lidarbc' ? (
            <>
              <input
                ref={filePicker}
                type="file"
                multiple
                accept=".tif,.tiff"
                className="hidden"
                aria-label="Downloaded LidarBC DEM files"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  if (files.length && loadArea) onLoadFiles(loadArea, files, cellFactor)
                }}
              />
              <Button
                size="sm"
                variant={fetchPlan ? 'outline' : 'default'}
                disabled={!loadArea || !!lidarProblem}
                onClick={() => filePicker.current?.click()}
              >
                Load downloaded files…
              </Button>
              {fetchPlan && (
                <Button
                  size="sm"
                  disabled={!loadArea || !!lidarProblem}
                  onClick={() => loadArea && onFetchLidarBc?.(loadArea, fetchPlan.tiles, cellFactor)}
                >
                  Download and load
                  {fetchPlan.estimatedBytes ? ` (about ${formatBytes(fetchPlan.estimatedBytes)})` : ''}
                </Button>
              )}
            </>
          ) : source === 'hrdem' ? (
            <>
              {boxes.length === 1 && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!problem}
                  onClick={() => onLoad(boxes[0].window, nearbyFsr)}
                >
                  Load this area
                </Button>
              )}
              <Button
                size="sm"
                disabled={!boxes.length || !!problem}
                onClick={() => onDownload(boxes, nearbyFsr, demFormat)}
              >
                Download 1 m DEMs
              </Button>
            </>
          ) : null}
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
          <label className="grid min-w-0 gap-1">
            Area
            <StyledSelect
              aria-label="Detailed DEM area"
              value={areaId}
              onChange={(e) => {
                setAreaId(e.target.value)
                setOmitted([])
                setBatchIndex(0)
              }}
            >
              {features.length > 0 && (
                <option value="batch">Separate boxes for {features.length} blocks and roads</option>
              )}
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </StyledSelect>
          </label>
          <label className="grid gap-1">
            Buffer (m)
            <StyledSelect
              aria-label="Detailed DEM buffer metres"
              value={String(bufferM)}
              onChange={(e) => setBufferM(Number(e.target.value))}
            >
              {[0, 50, 100, 200, 400, 1000].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </StyledSelect>
          </label>
        </div>

        <div data-testid="dem-recommendation" data-best={recommendation.waiting ? '' : (recommendation.id ?? 'none')}>
          <InlineAlert
            tone={recommendation.waiting || recommendation.id ? 'info' : 'warning'}
            loading={recommendation.waiting}
          >
            {recommendation.id && !recommendation.waiting && (
              <strong>Best here: {demSource(recommendation.id).name}. </strong>
            )}
            {recommendation.reason}
          </InlineAlert>
        </div>

        <div role="radiogroup" aria-label="Detailed DEM source" className="divide-y overflow-hidden rounded-md border">
          {DEM_SOURCES.map((s) => {
            const availability = found[s.id]
            const label = availabilityLabel(availability)
            const disabled = unusable(s.id)
            const best = !recommendation.waiting && recommendation.id === s.id
            return (
              <label
                key={s.id}
                data-dem-source={s.id}
                className={cn(
                  'flex items-start gap-2 px-2.5 py-2',
                  disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-muted/50',
                  source === s.id && 'bg-muted/70',
                )}
              >
                <input
                  type="radio"
                  name={radioName}
                  className="mt-1"
                  checked={source === s.id}
                  disabled={disabled}
                  aria-label={s.name}
                  aria-describedby={`${radioName}-${s.id}`}
                  onChange={() => setPicked(s.id)}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{s.name}</span>
                    {best && <Badge tone="success">Best here</Badge>}
                    <Badge variant="outline">{USE_LABEL[s.use]}</Badge>
                    {s.experimental && <Badge tone="warning">Experimental</Badge>}
                  </span>
                  <span id={`${radioName}-${s.id}`} className="block text-xs text-muted-foreground">
                    {s.cell} · {s.data} ·{' '}
                    {desktop && s.id === 'lidarbc' ? 'Downloads and loads in the desktop app' : ACCESS_LABEL[s.access]}{' '}
                    · {s.datum}
                  </span>
                </span>
                <Badge tone={label.tone} className="mt-0.5 shrink-0" data-testid={`dem-availability-${s.id}`}>
                  {label.text}
                </Badge>
              </label>
            )
          })}
        </div>

        {source && 'reason' in found[source] && found[source].state !== 'unavailable' && (
          <p className="text-xs text-muted-foreground" data-testid="dem-source-note">
            {(found[source] as { reason: string }).reason}
          </p>
        )}

        {source === 'hrdem' && (
          <div className="space-y-2" data-testid="hrdem-source-panel">
            {batch && batches.length > 1 && (
              <label className="grid gap-1">
                Download
                <StyledSelect
                  aria-label="DEM download batch"
                  value={batchIndex === null ? 'own' : String(Math.min(batchIndex, batches.length - 1))}
                  onChange={(e) => {
                    setOmitted([])
                    setBatchIndex(e.target.value === 'own' ? null : Number(e.target.value))
                  }}
                >
                  {batches.map((group, i) => (
                    <option key={group[0].id} value={i}>
                      Batch {i + 1} of {batches.length} · {group.length} boxes ·{' '}
                      {(group.reduce((n, b) => n + b.window.width * b.window.height, 0) / 1e6).toFixed(1)} million cells
                    </option>
                  ))}
                  <option value="own">Boxes I tick</option>
                </StyledSelect>
                <span className="text-xs text-muted-foreground">
                  One download takes at most {HRDEM_MAX_DOWNLOAD_BOXES} boxes and {HRDEM_MAX_DOWNLOAD_CELLS / 1e6}{' '}
                  million cells. Download each batch in turn.
                </span>
              </label>
            )}
            {batch && (
              <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2" aria-label="DEM download boxes">
                {selection.boxes.map((box) => (
                  <label key={box.id} className="flex items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={isChosen(box)}
                      onChange={(e) => {
                        // Ticking a box by hand leaves the batch: the boxes shown ticked are the ones kept.
                        const current = selection.boxes.filter((b) => !isChosen(b)).map((b) => b.id)
                        setBatchIndex(null)
                        setOmitted(e.target.checked ? current.filter((id) => id !== box.id) : [...current, box.id])
                      }}
                    />
                    <span>
                      {box.name} · {box.window.width} × {box.window.height} m
                      {box.window.problem ? ' · box too large' : ''}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <p className="flex items-center gap-1 text-xs">
              {boxes.length} {boxes.length === 1 ? 'box' : 'boxes'} · {cellCount(cells)} native 1 m cells
              <InfoTip label="About NRCan downloads">
                Load this area reads one box straight into the project. Download 1 m DEMs saves one native 1 m GeoTIFF
                per box, the boxes and a coverage report. Uncovered ground stays missing. FSR records are optional
                mapped tenures for review.
              </InfoTip>
            </p>
            {problem && <InlineAlert tone="warning">{problem}</InlineAlert>}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={nearbyFsr} onChange={(e) => setNearbyFsr(e.target.checked)} />
              Show nearby active FSR records (1 km)
            </label>
            <RasterFormatField kind="elevation" label="1 m DEM file format" value={demFormat} onChange={setDemFormat} />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!boxes.length} onClick={() => onPreview(boxes)}>
                Show boxes on map
              </Button>
              <Button size="sm" variant="outline" disabled={!boxes.length} onClick={() => onDownloadBoxes(boxes)}>
                Download boxes GeoJSON
              </Button>
            </div>
          </div>
        )}

        {source === 'lidarbc' && (
          <div className="space-y-2" data-testid="lidarbc-source-guide">
            <label className="grid gap-1">
              Cell size
              <StyledSelect
                aria-label="LidarBC cell size"
                value={String(cellFactor)}
                onChange={(e) => setCellFactor(Number(e.target.value))}
              >
                {Array.from({ length: LOCAL_DEM_MAX_CELL_FACTOR }, (_, i) => i + 1).map((f) => (
                  <option key={f} value={f}>
                    {f === 1 ? '1 m · native cells' : `${f} m · mean of ${f} × ${f} cells`}
                  </option>
                ))}
              </StyledSelect>
            </label>
            <p className="flex flex-wrap items-center gap-x-3 text-xs">
              <span>{area ? `About ${cellCount(lidarCells)} ${cellFactor} m cells in UTM` : 'One area at a time'}</span>
              <a
                href="https://lidar.gov.bc.ca"
                target="_blank"
                rel="noreferrer"
                className="font-medium text-primary underline"
              >
                LidarBC coverage map
              </a>
            </p>
            <p className="text-xs text-muted-foreground" data-testid="lidarbc-purpose">
              The 1 m DEM places the road&apos;s stream crossings and the flow paths under the trees. Drainage measures
              each crossing&apos;s whole catchment on the regional DEM, and a stream&apos;s width comes from crews&apos;
              measurements (Streams → Measured widths nearby).
            </p>
            <LidarBcTileList state={lidar} problem={lidarProblem} plan={desktop ? fetchPlan : undefined} />
          </div>
        )}

        {source === 'gem15' && (
          <div className="space-y-2" data-testid="gem15-source-guide">
            <InlineAlert tone="warning">
              Experimental 15 m terrain: screen routes with it, never build quantities from it.
            </InlineAlert>
            <p className="flex flex-wrap items-center gap-x-3 text-xs">
              <span>
                {area ? `About ${cellCount(gemCells)} native ${GEM15_CELL_M} m cells in UTM` : 'One area at a time'}
              </span>
              <InfoTip label="About GEM-15">
                Google&apos;s bare-earth DTM, estimated by a machine-learning model from sub-metre stereo satellite
                imagery (2022–2024). Its producer marks it experimental: it can sit metres off airborne LiDAR, with
                errors under dense forest and seams where imagery dates meet. Water, snow and ice have no elevations.
                This dataset is produced by Google · CC BY 4.0. Heights are on EGM2008.
              </InfoTip>
              <a href={GEM15_PAGE} target="_blank" rel="noreferrer" className="font-medium text-primary underline">
                About the dataset
              </a>
              <a href={GEM15_VIEWER} target="_blank" rel="noreferrer" className="font-medium text-primary underline">
                Google&apos;s viewer
              </a>
            </p>
            {gemProblem ? (
              <InlineAlert tone="warning">{gemProblem}</InlineAlert>
            ) : (
              gemTiles.length > 0 && (
                <p className="text-xs text-muted-foreground" data-testid="gem15-cells">
                  Reads {gemTiles.length === 1 ? 'cell' : 'cells'} {gemTiles.map((t) => t.id).join(', ')} by byte range
                  from Google Cloud Storage.
                </p>
              )
            )}
          </div>
        )}

        {source === 'cded' && <CdedTileList ring={area?.ring ?? null} />}
      </div>
    </PanelDialog>
  )
}

/** LidarBC's index answer as an availability. */
function lidarAvailability(state: LidarState): DemAvailability {
  switch (state.status) {
    case 'idle':
    case 'loading':
      return { state: 'checking' }
    case 'error':
      return { state: 'failed', reason: state.message }
    case 'ready': {
      if (!state.tiles.length) return { state: 'none', reason: 'LidarBC lists no bare-earth DEM tile here.' }
      const likelyEmpty = state.tiles.filter((t) => state.evidence?.get(t.url)?.verdict === 'likely-empty').length
      return { state: 'listed', files: state.tiles.length, likelyEmpty }
    }
  }
}

/** How long the area must stay put before the coverage checks start. */
const CHECK_DELAY_MS = 350

/**
 * NRCan's and GEM-15's coverage under `ring`, checked a moment after the area settles and cancelled
 * when it changes. `hrdemRing` is the area for NRCan; `gemRing` is null where GEM-15 cannot read it.
 */
function useCoverageChecks(
  gemRing: Coordinate[] | null,
  hrdemRing: Coordinate[] | null,
): { hrdem: DemAvailability; gem15: DemAvailability } {
  const key = hrdemRing ? JSON.stringify([hrdemRing, !!gemRing]) : ''
  const [answer, setAnswer] = useState<{ key: string; hrdem?: DemAvailability; gem15?: DemAvailability } | null>(null)
  useEffect(() => {
    if (!key) return
    const [ring, withGem] = JSON.parse(key) as [Coordinate[], boolean]
    const controller = new AbortController()
    const { signal } = controller
    const settle = (name: 'hrdem' | 'gem15') => (found: DemAvailability) => {
      if (!signal.aborted) setAnswer((previous) => ({ ...(previous?.key === key ? previous : { key }), [name]: found }))
    }
    const failed = (name: 'hrdem' | 'gem15') => (error: unknown) =>
      settle(name)({ state: 'failed', reason: error instanceof Error ? error.message : 'The check failed.' })
    const timer = setTimeout(() => {
      void Promise.all([import('./demAvailability'), import('@/components/raster-data/rasterDeps')]).then(
        ([{ checkHrdemCoverage, checkGem15Coverage }, { rasterDeps }]) => {
          checkHrdemCoverage(ring, fetch, signal).then(settle('hrdem'), failed('hrdem'))
          if (withGem) {
            const open = rasterDeps(signal).openUrl as unknown as (url: string) => Promise<GeoTIFF | null>
            checkGem15Coverage(ring, open, signal).then(settle('gem15'), failed('gem15'))
          }
        },
        failed('hrdem'),
      )
    }, CHECK_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key])
  const current = answer?.key === key ? answer : null
  return {
    hrdem: current?.hrdem ?? { state: 'checking' },
    gem15: current?.gem15 ?? { state: 'checking' },
  }
}

type LidarState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | {
      status: 'ready'
      tiles: LidarBcDemTile[]
      truncated: boolean
      acquisition: LidarBcStatus[] | null
      /** By tile link; `null` while read, or when it could not be read. */
      evidence: Map<string, LidarBcDemEvidence> | null
    }

/** The LidarBC DEM tiles under `ring`, read live from the index whenever the area changes. */
function useLidarBcTiles(ring: Coordinate[] | null): LidarState {
  const key = ring ? JSON.stringify(ring) : ''
  const [answer, setAnswer] = useState<{ key: string; state: LidarState } | null>(null)
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const area = JSON.parse(key) as Coordinate[]
    // Whether each tile can hold elevations here: extra, so the tiles list without it.
    const evidence = import('./lidarBcDemEvidence')
      .then(({ lidarBcDemEvidence }) => lidarBcDemEvidence(area, fetch, controller.signal))
      .catch(() => null)
    findLidarBcDem(area, fetch, controller.signal).then(
      (found) => {
        const ready = {
          status: 'ready' as const,
          tiles: found.tiles,
          truncated: found.truncated,
          acquisition: found.status,
        }
        setAnswer({ key, state: { ...ready, evidence: null } })
        void evidence.then(
          (map) => !controller.signal.aborted && map && setAnswer({ key, state: { ...ready, evidence: map } }),
        )
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setAnswer({
            key,
            state: { status: 'error', message: error instanceof Error ? error.message : 'The LidarBC index failed.' },
          })
      },
    )
    return () => controller.abort()
  }, [key])
  if (!key) return { status: 'idle' }
  return answer?.key === key ? answer.state : { status: 'loading' }
}

/**
 * The tiles to download, each a plain link (the object store sends no CORS headers, so the page can
 * link to a file but never read it), then the step that reads them back.
 */
export function LidarBcTileList({
  state,
  problem,
  plan,
}: {
  state: LidarState
  problem: string | null
  /** PGMaps Desktop's download (`null`: nothing usable); `undefined` in a browser. */
  plan?: LidarBcFetchPlan | null
}) {
  // A cell-limit problem stops the load, not the lookup: the status and tiles still show under it.
  if (problem && state.status === 'idle') return <InlineAlert tone="warning">{problem}</InlineAlert>
  if (problem)
    return (
      <div className="space-y-2">
        <InlineAlert tone="warning">{problem}</InlineAlert>
        <LidarBcTileList state={state} problem={null} plan={plan} />
      </div>
    )
  if (state.status === 'loading' || state.status === 'idle')
    return <p className="text-xs text-muted-foreground">Reading the LidarBC tile index…</p>
  if (state.status === 'error') return <InlineAlert tone="warning">{state.message}</InlineAlert>
  if (!state.tiles.length)
    return (
      <div data-testid="lidarbc-none" className="space-y-2">
        <LidarBcStatusLine acquisition={state.acquisition} />
        <InlineAlert tone="info">
          LidarBC lists no bare-earth DEM under this area. Keep the current terrain and treat the design as preliminary,
          or load the licensee&apos;s own LiDAR with Terrain → Import.
        </InlineAlert>
      </div>
    )
  const likelyEmpty = state.tiles.filter((tile) => state.evidence?.get(tile.url)?.verdict === 'likely-empty').length
  return (
    <div className="space-y-2" data-testid="lidarbc-tiles">
      <LidarBcStatusLine acquisition={state.acquisition} />
      {plan !== undefined ? (
        <p className="text-xs" data-testid="lidarbc-desktop-plan">
          {plan
            ? `Download and load fetches ${plan.tiles.length} ${plan.tiles.length === 1 ? 'tile' : 'tiles'} (${plan.label})${plan.leftOut ? `, not the ${plan.leftOut} likely empty here or from another survey` : ''}, keeps them on this computer and reads only this area's cells. A tile already downloaded is not fetched again.`
            : 'No listed tile can hold elevations here. You can still download one below and load it.'}
        </p>
      ) : (
        <ol className="list-decimal space-y-1 pl-5 text-xs">
          <li>Download the tiles below. They open from the LidarBC object store in a new tab.</li>
          <li>Choose Load downloaded files… and pick them. Only this area&apos;s cells are read from them.</li>
        </ol>
      )}
      {likelyEmpty > 0 && (
        <div data-testid="lidarbc-download-warning">
          <InlineAlert tone="warning">
            <strong>Likely no usable elevation in your selected area.</strong>{' '}
            {likelyEmpty === 1 ? 'One marked tile overlaps' : `${likelyEmpty} marked tiles overlap`} the area, but the
            survey may not. You can still download the files. PGMaps checks the elevations on load and keeps your
            current terrain if none are usable.
          </InlineAlert>
        </div>
      )}
      <ul className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2 text-xs" aria-label="LidarBC DEM tiles">
        {orderedByEvidence(state.tiles, state.evidence).map((tile) => (
          <li key={tile.url} className="flex flex-wrap items-baseline justify-between gap-x-2">
            <a
              href={tile.url}
              target="_blank"
              rel="noreferrer"
              download
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              {tile.filename}
            </a>
            <span className="text-muted-foreground">
              {tile.grid} · {tile.year} · {tile.project} · {tile.spacing}
              {tile.estimatedBytes ? ` · about ${formatBytes(tile.estimatedBytes)}` : ''}
            </span>
            <EvidenceNote evidence={state.evidence?.get(tile.url)} />
          </li>
        ))}
      </ul>
      {state.truncated && (
        <InlineAlert tone="warning">More tiles lie under this area than are listed. Choose a smaller area.</InlineAlert>
      )}
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        A listed tile is its footprint, not its coverage.
        <InfoTip label="About LidarBC tiles">
          A 1:20,000 sheet from a floodplain flight can be empty under the road. Each tile says how much of the area its
          survey&apos;s point clouds reach, at most where it can hold elevations; likely empty ones are listed last.
          Loading reports how much of the area has elevations, and refuses files with none. Sizes are typical for the
          product; the index has none. LidarBC states CGVD2013 heights for its DEMs.
        </InfoTip>
      </p>
    </div>
  )
}

/** Tiles that can hold elevations here first, then those that cannot be checked, likely empty last. */
function orderedByEvidence(tiles: LidarBcDemTile[], evidence: Map<string, LidarBcDemEvidence> | null) {
  if (!evidence) return tiles
  const rank = (tile: LidarBcDemTile) => {
    const verdict = evidence.get(tile.url)?.verdict
    return verdict === 'likely-empty' ? 2 : verdict === 'unknown' || !verdict ? 1 : 0
  }
  return tiles
    .map((tile, i) => ({ tile, i }))
    .sort((a, b) => rank(a.tile) - rank(b.tile) || a.i - b.i)
    .map((x) => x.tile)
}

/** The coverage page's check for one tile: at most how much of the area it holds elevations over. */
function EvidenceNote({ evidence }: { evidence: LidarBcDemEvidence | undefined }) {
  if (!evidence) return null
  const share = (evidence.withPointClouds ?? 0) * 100
  const text =
    evidence.verdict === 'likely-empty'
      ? 'Likely empty here'
      : evidence.verdict === 'partial'
        ? `Elevations over at most ${share < 1 ? share.toFixed(2) : Math.round(share)}% of its part of the area`
        : evidence.verdict === 'unknown'
          ? 'Its survey has no point clouds in the index; cannot be checked'
          : 'Its survey has points throughout its part of the area'
  return (
    <span
      className={cn('w-full', evidence.verdict === 'likely-empty' ? 'text-destructive' : 'text-muted-foreground')}
      data-testid="lidarbc-evidence"
    >
      {text}
    </span>
  )
}

/**
 * What LidarBC's status layer says about the area: the only public sign of LiDAR that is flown but
 * not yet published. A lead to confirm with LidarBC, shown beside the tiles, never instead of them.
 */
function LidarBcStatusLine({ acquisition }: { acquisition: LidarBcStatus[] | null }) {
  const text =
    acquisition === null
      ? 'LidarBC acquisition status: not read.'
      : acquisition.length
        ? `LidarBC acquisition status here: ${acquisition.map((s) => `${s.status}${s.year ? ` (${s.year})` : ''}`).join(', ')}.`
        : 'LidarBC acquisition status: nothing planned, flown or available is recorded here.'
  const flown = acquisition?.some((s) => /actual/i.test(s.status))
  return (
    <p className="text-xs" data-testid="lidarbc-status">
      {text}
      {flown &&
        ' Flown data is published as tiles once approved, which then list here; ask lidar@gov.bc.ca for the release window. The status layer is a planning record, not a promise.'}
    </p>
  )
}

/** The CDED half-sheets under the area, named from the NTS grid, as download links. */
function CdedTileList({ ring }: { ring: Coordinate[] | null }) {
  if (!ring) return <InlineAlert tone="warning">Choose one block, road or the map view.</InlineAlert>
  const tiles = cdedTilesFor(ring)
  return (
    <div className="space-y-2" data-testid="cded-tiles">
      <ol className="list-decimal space-y-1 pl-5 text-xs">
        <li>Download the files below from the BC data catalogue (about 2 MB each).</li>
        <li>Choose Load downloaded files… and pick the zips as they are.</li>
      </ol>
      <ul className="space-y-1 rounded-md border p-2 text-xs" aria-label="BC CDED files">
        {tiles.map((tile) => (
          <li key={tile.name}>
            <a
              href={tile.url}
              target="_blank"
              rel="noreferrer"
              download
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              {tile.name}.dem.zip
            </a>
          </li>
        ))}
      </ul>
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        A second opinion where no LiDAR is published, no finer than the regional terrain.
        <InfoTip label="About BC CDED">
          CDED is BC&apos;s terrain from TRIM air photos: posts about 14 m apart east–west and 23 m north–south here. It
          does not resolve a road bench, but it is an independent survey. File names follow from the map grid; a link is
          dead where BC publishes no file. Heights are CGVD28 by the product specification.
        </InfoTip>
      </p>
    </div>
  )
}
