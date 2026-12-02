import { useState } from 'react'
import { ChevronDown, ChevronUp, FileUp, Loader2, LocateFixed, Pentagon, TreePine, X } from 'lucide-react'
import { COLOR_RAMPS, COLOR_RAMP_KIND_LABELS } from '@pgmaps/geo-toolkit/scales/colorRamps'
import { isCustomRampId } from '@pgmaps/geo-toolkit/scales/customRamps'
import { useCustomRamps } from '@pgmaps/geo-toolkit/ui/custom-ramps'
import { Button } from '@/components/ui/button'
import { FileButton } from '@/components/ui/file-button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { RampField } from '@/components/ui/ramp-field'
import { StyledSelect } from '@/components/ui/styled-select'
import { TextButton } from '@/components/ui/text-button'
import { customRampStore } from '@/lib/customRamps'
import { CANOPY_SHEET_COLORS, CANOPY_SHEET_RAMP } from '@/lib/forestry/canopy/canopyColouring'
import {
  CANOPY_SOURCES,
  canopySource,
  isDrawnSource,
  type DrawnCanopySourceId,
} from '@/lib/forestry/canopy/canopySources'
import { cellText, chmFileStem, CHM_EXPORT_ROAD_BUFFER_M, type ChmExportArea } from '@/lib/forestry/canopy/chmExport'
import { CHM_MIN_ZOOM } from '@/lib/forestry/canopy/chmView'
import type { LonLatBounds } from '@/lib/forestry/canopy/metaChm'
import { labelStation } from '../roadStationing'
import type { AreaDrawing, PlanArea } from '../usePlanAreaDrawing'
import { boxArea, type CanopyExportGroup } from './canopyExportAreas'
import { canopyYears, saveCanopyForGis } from './saveCanopyForGis'
import type { CanopyColours } from './useCanopyColouring'
import { ownChmBounds, type OwnCanopy } from './useCanopySource'
import type { CanopyHeightState } from './useCanopyHeight'

const percent = (share: number) => `${Math.round(share * 100)}%`

/** The ramps offered for the canopy: the block sheet's colours first, then the toolkit's. */
const CANOPY_RAMP_OPTIONS = [
  { id: CANOPY_SHEET_RAMP, label: 'Block sheet classes', colors: CANOPY_SHEET_COLORS, group: 'Block sheet' },
  ...COLOR_RAMPS.map((ramp) => ({
    id: ramp.id,
    label: ramp.label,
    colors: ramp.colors,
    group: COLOR_RAMP_KIND_LABELS[ramp.kind],
  })),
]

/** The sources the plan draws, in the picker. */
const DRAWN_SOURCES = CANOPY_SOURCES.filter((s) => isDrawnSource(s.id))
/** The rest, listed with why they are not drawn and how to use them. */
const OTHER_SOURCES = CANOPY_SOURCES.filter((s) => !isDrawnSource(s.id))

/** The header's note on each drawn source. */
const SOURCE_ABOUT: Record<DrawnCanopySourceId, string> = {
  'meta-chm-v2':
    "Meta and WRI's global canopy height map v2 (2026), a model's prediction from satellite imagery, read from Source Cooperative. It shows where the forest and the openings are well (canopy cover matched airborne LiDAR at r 0.93 near Prince George), but its heights read low by an amount that changes from site to site (7.9 m low at Prince George, 0.5 m on a licensee's LiDAR sheet), so no height here is corrected. The imagery is several years old: cuts since then still show as forest.",
  'eth-2020':
    "ETH Zürich's global canopy height map for 2020 (Lang et al. 2023): Sentinel-2 imagery trained on GEDI laser footprints, 10 m cells, read from Esri's Living Atlas. Coarser than Meta CHM v2 and not yet measured against LiDAR here; cuts since 2020 still show as forest.",
  'own-chm':
    'A canopy height model from your own files, drawn as the file holds it. From airborne LiDAR it is a measurement, not a model: the one source here to trust for heights.',
}

const VIEW_ID = 'view'
const DRAWN_ID = 'drawn'
const ALL_BLOCKS_ID = 'all-blocks'

type SaveState =
  | { status: 'idle' }
  | { status: 'saving'; done: number; total: number }
  | { status: 'done'; text: string }
  | { status: 'failed'; message: string }

/**
 * The canopy height layer's card on the plan: the imagery under the view, its colours, saving it for
 * GIS and, on request, what the active road's corridor reads. Its classes are keyed in the plan's
 * legend with everything else. Values here; explanations behind the InfoTips. Tiles load as the map
 * moves, so their progress is the header's icon, never a line that comes and goes, and the view's
 * figures follow the view at rest. Closing the card keeps the layer: the legend opens it again.
 */
export function CanopyHeightPanel({
  state,
  paused,
  roadName,
  onClose,
  colours,
  exportAreas,
  viewBounds,
  drawing,
  drawnArea,
  source,
  onSource,
  own,
  onFit,
}: {
  state: CanopyHeightState
  paused: boolean
  roadName: string
  onClose: () => void
  colours: CanopyColours
  /** The project's blocks, polygons and road corridors. */
  exportAreas: readonly CanopyExportGroup[]
  /** The plan's view now, for saving what it shows. */
  viewBounds: () => LonLatBounds | null
  drawing: AreaDrawing
  /** The area last drawn for the canopy, offered first once drawn. */
  drawnArea: PlanArea | null
  source: DrawnCanopySourceId
  onSource: (source: DrawnCanopySourceId) => void
  /** Canopy height models loaded from the person's files, for this session. */
  own: OwnCanopy
  /** Fits the plan to a lon/lat box. */
  onFit: (bounds: [number, number, number, number]) => void
}) {
  const [othersOpen, setOthersOpen] = useState(false)
  const [folded, setFolded] = useState(false)
  const corridor = state.corridor?.summary
  const customRamps = useCustomRamps(customRampStore)
  const blocks = exportAreas.find((group) => group.label === 'Blocks')?.areas ?? []
  const [picked, setPicked] = useState<string>('')
  const [save, setSave] = useState<SaveState>({ status: 'idle' })
  const choice = picked || (drawnArea ? DRAWN_ID : (exportAreas[0]?.areas[0]?.id ?? VIEW_ID))
  // A drawn area is chosen as soon as it is drawn.
  const [lastDrawn, setLastDrawn] = useState(drawnArea)
  if (drawnArea !== lastDrawn) {
    setLastDrawn(drawnArea)
    if (drawnArea) setPicked(DRAWN_ID)
  }
  /** The areas a choice saves, read when Save is clicked (the view as it is then). */
  const areasFor = (id: string): { areas: ChmExportArea[]; zip: string } | null => {
    if (id === VIEW_ID) {
      const bounds = viewBounds()
      return bounds ? { areas: [boxArea(VIEW_ID, 'Plan view', bounds)], zip: 'chm-v2_plan-view' } : null
    }
    if (id === DRAWN_ID)
      return drawnArea
        ? { areas: [{ id: drawnArea.id, name: drawnArea.name, shape: drawnArea.geometry }], zip: 'chm-v2_drawn-area' }
        : null
    if (id === ALL_BLOCKS_ID) return blocks.length ? { areas: blocks, zip: 'chm-v2_blocks' } : null
    const area = exportAreas.flatMap((group) => group.areas).find((a) => a.id === id)
    return area ? { areas: [area], zip: chmFileStem(area.name) } : null
  }
  const saveForGis = () => {
    const chosen = areasFor(choice)
    if (!chosen) return setSave({ status: 'failed', message: 'Choose an area to save.' })
    const sheet = colours.colouring.ramp === CANOPY_SHEET_RAMP && !colours.colouring.reverse
    const label = CANOPY_RAMP_OPTIONS.find((r) => r.id === colours.colouring.ramp)?.label ?? 'your own ramp'
    if (source === 'own-chm') return
    setSave({ status: 'saving', done: 0, total: chosen.areas.length })
    // No await before this: the save dialog opens inside the click.
    saveCanopyForGis({
      source,
      areas: chosen.areas,
      classes: colours.classes,
      classesNote: sheet
        ? 'The block sheet canopy height classes, as the plan draws them.'
        : `The block sheet canopy height classes in the colours chosen on the plan (${label}${colours.colouring.reverse ? ', reversed' : ''}).`,
      zipName: source === 'eth-2020' ? chosen.zip.replace(/^chm-v2_/, 'eth-2020_') : chosen.zip,
      onProgress: (done, total) => setSave({ status: 'saving', done, total }),
    }).then(
      ({ save: result, files }) => {
        if (result.outcome === 'cancelled') return setSave({ status: 'idle' })
        const cell = files[0] ? `${cellText(files[0].cellSizeM)} cells` : ''
        setSave({
          status: 'done',
          text: `${result.outcome === 'saved' ? 'Saved' : 'Downloaded'} ${result.fileName}: ${files.length} GeoTIFF${files.length === 1 ? '' : 's'}${cell ? `, ${cell}` : ''}.`,
        })
      },
      (error) =>
        setSave(
          (error as { name?: string })?.name === 'AbortError'
            ? { status: 'idle' }
            : { status: 'failed', message: error instanceof Error ? error.message : 'The canopy could not be saved.' },
        ),
    )
  }
  // The cells drawn and the imagery under the view are Meta CHM v2's; the source line says ETH's and a file's.
  const viewInfo =
    source === 'meta-chm-v2'
      ? [
          !paused && state.cellM !== null ? `${state.cellM.toFixed(1)} m cells` : null,
          state.dates ? `imagery ${canopyYears(state.dates)}` : null,
        ].filter(Boolean)
      : []
  return (
    <section
      className="w-64 max-w-full overflow-y-auto overscroll-none rounded-md border bg-background/95 p-2 text-xs shadow-sm"
      style={{ maxHeight: 'inherit' }}
      aria-label="Canopy height"
      data-testid="road-canopy-panel"
      data-map-export-ignore
    >
      <div className="flex items-center gap-1">
        {state.loading && !paused ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" data-testid="road-canopy-loading" />
        ) : (
          <TreePine className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="sr-only" role="status">
          {state.loading && !paused ? 'Reading canopy height tiles' : ''}
        </span>
        <h3 className="min-w-0 flex-1 truncate font-semibold">Canopy height</h3>
        <InfoTip label="About the canopy height map" bubbleClassName="max-w-72">
          {SOURCE_ABOUT[source]} Evidence for review only: it is never a constraint, never feeds a route search and
          never changes a quantity. Its classes are in the plan&apos;s legend.
        </InfoTip>
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={folded ? 'Show canopy height details' : 'Fold canopy height details'}
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
        </Button>
        <Button size="icon-2xs" variant="ghost" aria-label="Close canopy height card" onClick={onClose}>
          <X className="size-3" />
        </Button>
      </div>
      {!folded && (
        <div className="mt-2 space-y-2">
          <div className="space-y-1" data-testid="road-canopy-source">
            <StyledSelect
              className="w-full"
              value={source}
              onValueChange={(value) => {
                onSource(value as DrawnCanopySourceId)
                setSave({ status: 'idle' })
              }}
              aria-label="Canopy height source"
            >
              {DRAWN_SOURCES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </StyledSelect>
            <p className="text-2xs text-muted-foreground">{canopySource(source).detail}</p>
            <div data-testid="road-canopy-other-sources">
              <button
                type="button"
                className="flex items-center gap-1 text-left text-2xs text-muted-foreground hover:text-foreground"
                aria-expanded={othersOpen}
                onClick={() => setOthersOpen(!othersOpen)}
              >
                {othersOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                Other canopy sources ({OTHER_SOURCES.length})
              </button>
              {othersOpen && (
                <ul className="mt-1 space-y-2 rounded-md border p-2">
                  {OTHER_SOURCES.map((other) => (
                    <li key={other.id} className="space-y-0.5">
                      <a
                        className="font-medium underline-offset-2 hover:underline"
                        href={other.page}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {other.label}
                      </a>
                      <p className="text-2xs text-muted-foreground">{other.detail}</p>
                      <p className="text-2xs">
                        <span className="text-muted-foreground">Not drawn here: </span>
                        {other.unavailable}
                      </p>
                      <p className="text-2xs">{other.instead}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          {source === 'own-chm' && (
            <div className="space-y-1" data-testid="road-canopy-own">
              <div className="flex gap-1">
                <FileButton
                  label="Load canopy height model"
                  className="flex-1"
                  size="2xs"
                  accept=".tif,.tiff,image/tiff"
                  multiple
                  disabled={own.loading}
                  onFiles={(files) =>
                    void own.load(files).then((read) => {
                      const bounds = ownChmBounds(read)
                      if (bounds) onFit(bounds)
                    })
                  }
                >
                  <FileUp className="size-3" aria-hidden="true" />
                  {own.loading ? 'Reading…' : 'Load CHM GeoTIFF…'}
                </FileButton>
                {own.rasters.length > 0 && (
                  <Button
                    size="2xs"
                    variant="outline"
                    onClick={() => {
                      const bounds = ownChmBounds(own.rasters)
                      if (bounds) onFit(bounds)
                    }}
                  >
                    <LocateFixed className="size-3" aria-hidden="true" />
                    Fit
                  </Button>
                )}
              </div>
              {own.rasters.length === 0 && !own.loading && (
                <p className="text-2xs text-muted-foreground">
                  A canopy height model in metres, as a single-band GeoTIFF with an EPSG code: a LidarBC CHM tile, a
                  licensee&apos;s, or one you made from a point cloud. Read in this browser and kept for this session
                  only.
                </p>
              )}
              {own.rasters.map((raster) => (
                <div key={raster.id} className="flex min-w-0 items-center gap-1">
                  <span className="min-w-0 flex-1 truncate" title={raster.name}>
                    {raster.name}
                  </span>
                  <span className="shrink-0 text-2xs text-muted-foreground">
                    {Math.abs(raster.cell[0]).toFixed(1)} m{raster.sourceCell ? ' (thinned to draw)' : ''}
                  </span>
                  <Button
                    size="icon-2xs"
                    variant="ghost"
                    aria-label={`Remove ${raster.name}`}
                    onClick={() => own.remove(raster.id)}
                  >
                    <X className="size-3" />
                  </Button>
                </div>
              ))}
              {own.errors.map((error) => (
                <InlineAlert key={error} tone="error">
                  {error}
                </InlineAlert>
              ))}
            </div>
          )}
          {paused && source !== 'own-chm' && (
            <InlineAlert>Zoom in to level {CHM_MIN_ZOOM} to load canopy height for this view.</InlineAlert>
          )}
          {!paused && state.error && <InlineAlert tone="error">{state.error}</InlineAlert>}
          {viewInfo.length > 0 && <div className="text-muted-foreground">{viewInfo.join(' · ')}</div>}
          <div className="flex items-center gap-1" data-testid="road-canopy-colours">
            <span className="shrink-0 text-muted-foreground">Colours</span>
            <RampField
              className="min-w-0 flex-1"
              label="Canopy height colours"
              value={colours.colouring.ramp}
              ramps={CANOPY_RAMP_OPTIONS}
              reverse={!!colours.colouring.reverse}
              onReverseChange={(reverse) => colours.setColouring({ ...colours.colouring, reverse })}
              custom={{ ramps: customRamps, onSave: customRampStore.save, onDelete: customRampStore.remove }}
              onChange={(ramp, rampColors) =>
                colours.setColouring({
                  ramp,
                  ...(colours.colouring.reverse ? { reverse: true } : {}),
                  // A ramp of the person's own travels with the choice as its colours.
                  ...(isCustomRampId(ramp) ? { rampColors: [...rampColors] } : {}),
                })
              }
            />
            {(colours.colouring.ramp !== CANOPY_SHEET_RAMP || colours.colouring.reverse) && (
              <TextButton onClick={() => colours.setColouring({ ramp: CANOPY_SHEET_RAMP })}>Reset</TextButton>
            )}
          </div>
          {source !== 'own-chm' && (
            <div className="border-t pt-2" data-testid="road-canopy-save">
              <div className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate font-medium">Save for GIS</span>
                <InfoTip label="About saving the canopy" bubbleClassName="max-w-72">
                  The source&apos;s own cells inside the area, as a GeoTIFF for ArcGIS Pro or QGIS: heights in whole
                  metres, never corrected, on the source&apos;s Web Mercator grid (EPSG:3857), with 255 outside the
                  area. Each GeoTIFF has a colour map (.clr) for ArcGIS and a style (.qml) for QGIS in the colours
                  above, and a README with the source&apos;s credit. A block is read at full resolution (about 0.7 m);
                  an area too large for that is read at half or less, and the README says so. A road corridor keeps{' '}
                  {CHM_EXPORT_ROAD_BUFFER_M} m each side of the centreline.
                </InfoTip>
              </div>
              <StyledSelect
                className="mt-1 w-full"
                value={choice}
                onValueChange={(value) => {
                  setPicked(value)
                  setSave({ status: 'idle' })
                }}
                aria-label="Area to save"
              >
                {drawnArea && (
                  <option value={DRAWN_ID}>
                    {drawnArea.name} · {drawnArea.areaHa.toFixed(2)} ha
                  </option>
                )}
                <option value={VIEW_ID}>The plan&apos;s view</option>
                {blocks.length > 1 && <option value={ALL_BLOCKS_ID}>Every block ({blocks.length} files)</option>}
                {exportAreas.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.areas.map((area) => (
                      <option key={area.id} value={area.id}>
                        {area.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </StyledSelect>
              {drawing.active ? (
                <InlineAlert className="mt-1">
                  <span>
                    {drawing.points < 3
                      ? 'Click points on the plan.'
                      : 'Click the first point or double-click to close.'}
                  </span>
                  <Button size="2xs" variant="outline" className="mt-1 w-full" onClick={drawing.cancel}>
                    Cancel
                  </Button>
                </InlineAlert>
              ) : (
                <div className="mt-1 flex gap-1">
                  <Button
                    size="2xs"
                    variant="outline"
                    className="flex-1"
                    disabled={!drawing.canStart}
                    onClick={drawing.start}
                  >
                    <Pentagon className="size-3" aria-hidden="true" />
                    Draw area
                  </Button>
                  <Button
                    size="2xs"
                    variant="outline"
                    className="flex-1"
                    disabled={save.status === 'saving'}
                    onClick={saveForGis}
                  >
                    {save.status === 'saving' ? 'Saving…' : 'Save GeoTIFF…'}
                  </Button>
                </div>
              )}
              <div role="status" className="mt-1 text-2xs text-muted-foreground empty:hidden">
                {save.status === 'saving' &&
                  save.total > 1 &&
                  `Reading ${Math.min(save.done + 1, save.total)} of ${save.total}…`}
                {save.status === 'done' && save.text}
              </div>
              {save.status === 'failed' && <InlineAlert tone="error">{save.message}</InlineAlert>}
            </div>
          )}
          <div className="border-t pt-2">
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate font-medium">
                Corridor of {roadName}
                {source !== 'meta-chm-v2' && <span className="font-normal text-muted-foreground"> · Meta CHM v2</span>}
              </span>
              <InfoTip label="About the corridor read" bubbleClassName="max-w-72">
                Read at full resolution (about 0.7 m) across the road at every calculated station. Timber is canopy of 5
                m or more inside the clearing (the design&apos;s slope stakes and clearing, else 10 m a side). A
                reaching tree stands outside the clearing and is as tall as its distance to the running surface. A gap
                is open centreline between timber on both sides for 25 m or more: an old trail, a seismic line, or only
                a mapping artefact. The model fills gaps between crowns, so its timber share runs above a company canopy
                sheet&apos;s (15–40 points on the reference block).
              </InfoTip>
            </div>
            {corridor ? (
              <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5" data-testid="road-canopy-corridor">
                <dt className="text-muted-foreground">Timber in clearing</dt>
                <dd>
                  {corridor.clearingTimberShare === null ? 'not read' : percent(corridor.clearingTimberShare)} of{' '}
                  {(corridor.clearingAreaM2 / 10_000).toFixed(2)} ha
                </dd>
                <dt className="text-muted-foreground">Reaching trees</dt>
                <dd>
                  {corridor.reachingStations} of {corridor.stations} stations
                  {corridor.tallestReaching &&
                    ` · tallest ${corridor.tallestReaching.heightM} m at ${labelStation(corridor.tallestReaching.chainage)}`}
                </dd>
                <dt className="text-muted-foreground">Gaps</dt>
                <dd>
                  {corridor.gaps.length
                    ? corridor.gaps.map((g) => `${labelStation(g.fromM)}–${labelStation(g.toM)}`).join(', ')
                    : 'none'}
                </dd>
                {state.corridor?.dates && (
                  <>
                    <dt className="text-muted-foreground">Imagery</dt>
                    <dd>{canopyYears(state.corridor.dates)}</dd>
                  </>
                )}
              </dl>
            ) : null}
            {state.corridorStatus === 'error' && state.corridorError && (
              <InlineAlert tone="error">{state.corridorError}</InlineAlert>
            )}
            <Button
              size="2xs"
              variant="outline"
              className="mt-1 w-full"
              disabled={state.corridorStatus === 'loading'}
              onClick={state.readCorridor}
            >
              {state.corridorStatus === 'loading'
                ? 'Reading the corridor…'
                : corridor
                  ? 'Read again'
                  : 'Read the corridor'}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
