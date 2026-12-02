import { useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, TreePine, X } from 'lucide-react'
import { COLOR_RAMPS, COLOR_RAMP_KIND_LABELS } from '@pgmaps/geo-toolkit/scales/colorRamps'
import { isCustomRampId } from '@pgmaps/geo-toolkit/scales/customRamps'
import { useCustomRamps } from '@pgmaps/geo-toolkit/ui/custom-ramps'
import { RasterSaveSection, type RasterAreaGroup } from '@/components/raster-data/RasterSaveSection'
import { RasterSourcePicker } from '@/components/raster-data/RasterSourcePicker'
import type { RasterView } from '@/components/raster-data/RasterViewLayer'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { RampField } from '@/components/ui/ramp-field'
import { TextButton } from '@/components/ui/text-button'
import { customRampStore } from '@/lib/customRamps'
import { CANOPY_SHEET_COLORS, CANOPY_SHEET_RAMP } from '@/lib/forestry/canopy/canopyColouring'
import { CHM_MIN_ZOOM } from '@/lib/forestry/canopy/chmView'
import type { RasterSource } from '@/lib/rasterSources/types'
import type { LonLatBounds } from '@/lib/rasterSources/window'
import { labelStation } from '../roadStationing'
import type { AreaDrawing, PlanArea } from '../usePlanAreaDrawing'
import { CANOPY_TILE_SOURCES } from './canopyLegend'
import type { CanopyColours } from './useCanopyColouring'
import { canopyYears, type CanopyHeightState } from './useCanopyHeight'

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

/** The header's note on each source; `mine` for one the person brought. */
const SOURCE_ABOUT: Record<string, string> = {
  'meta-chm-v2':
    "Meta and WRI's global canopy height map v2 (2026), a model's prediction from satellite imagery, read from Source Cooperative. It shows where the forest and the openings are well (canopy cover matched airborne LiDAR at r 0.93 near Prince George), but its heights read low by an amount that changes from site to site (7.9 m low at Prince George, 0.5 m on a licensee's LiDAR sheet), so no height here is corrected. The imagery is several years old: cuts since then still show as forest.",
  'eth-2020':
    "ETH Zürich's global canopy height map for 2020 (Lang et al. 2023): Sentinel-2 imagery trained on GEDI laser footprints, 10 m cells, read from Esri's Living Atlas. Coarser than Meta CHM v2 and not yet measured against LiDAR here; cuts since 2020 still show as forest.",
  mine: 'A canopy height model you brought (a link or files), drawn as it holds it. From airborne LiDAR it is a measurement, not a model: the one source here to trust for heights.',
}

/**
 * The canopy height layer's card on the plan: the source (the shared picker over the raster
 * catalogue, with the person's own), the view's cells and imagery, the colours, Save for GIS (the
 * shared section) and, on request, what the active road's corridor reads off Meta CHM v2. Its classes
 * are keyed in the plan's legend with everything else. Tiles load as the map moves, so their progress
 * is the header's icon, never a line that comes and goes. Closing the card keeps the layer: the
 * legend opens it again.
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
  sourceInfo,
  onSource,
  files,
  view,
  onFit,
}: {
  state: CanopyHeightState
  paused: boolean
  roadName: string
  onClose: () => void
  colours: CanopyColours
  /** The project's blocks, polygons and road corridors. */
  exportAreas: readonly RasterAreaGroup[]
  /** The plan's view now, for saving what it shows. */
  viewBounds: () => LonLatBounds | null
  drawing: AreaDrawing
  /** The area last drawn for the canopy, offered first once drawn. */
  drawnArea: PlanArea | null
  /** The source drawn: a catalogue id or one of the person's (`my:`). */
  source: string
  sourceInfo: RasterSource | null
  onSource: (id: string) => void
  /** The files behind a source of the person's files. */
  files?: readonly (Blob & { name: string })[]
  /** The view read of a source drawn by view window (all but Meta CHM v2's and ETH's tiles). */
  view: RasterView | null
  onFit: (bounds: LonLatBounds) => void
}) {
  const [folded, setFolded] = useState(false)
  const corridor = state.corridor?.summary
  const customRamps = useCustomRamps(customRampStore)
  const tiled = CANOPY_TILE_SOURCES.includes(source)
  const loading = tiled ? state.loading && !paused : !!view?.loading
  const belowMinZoom = tiled ? paused : !!view?.belowMinZoom
  // The cells drawn and the imagery under the view are Meta CHM v2's; the source line says the others'.
  const viewInfo =
    source === 'meta-chm-v2'
      ? [
          !paused && state.cellM !== null ? `${state.cellM.toFixed(1)} m cells` : null,
          state.dates ? `imagery ${canopyYears(state.dates)}` : null,
        ].filter(Boolean)
      : []
  const sheet = colours.colouring.ramp === CANOPY_SHEET_RAMP && !colours.colouring.reverse
  const rampLabel = CANOPY_RAMP_OPTIONS.find((r) => r.id === colours.colouring.ramp)?.label ?? 'your own ramp'
  return (
    <section
      className="w-64 max-w-full overflow-y-auto overscroll-none rounded-md border bg-background/95 p-2 text-xs shadow-sm"
      style={{ maxHeight: 'inherit' }}
      aria-label="Canopy height"
      data-testid="road-canopy-panel"
      data-map-export-ignore
    >
      <div className="flex items-center gap-1">
        {loading ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" data-testid="road-canopy-loading" />
        ) : (
          <TreePine className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="sr-only" role="status">
          {loading ? 'Reading canopy height' : ''}
        </span>
        <h3 className="min-w-0 flex-1 truncate font-semibold">Canopy height</h3>
        <InfoTip label="About the canopy height map" bubbleClassName="max-w-72">
          {SOURCE_ABOUT[source] ?? SOURCE_ABOUT.mine} Evidence for review only: it is never a constraint, never feeds a
          route search and never changes a quantity. Its classes are in the plan&apos;s legend.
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
          <RasterSourcePicker themes={['canopy-height']} value={source} onChange={onSource} onFit={onFit} />
          {belowMinZoom && (
            <InlineAlert>
              Zoom in to level {tiled ? CHM_MIN_ZOOM : (view?.minZoom ?? CHM_MIN_ZOOM)} to load canopy height for this
              view.
            </InlineAlert>
          )}
          {!belowMinZoom && tiled && state.error && <InlineAlert tone="error">{state.error}</InlineAlert>}
          {!belowMinZoom && !tiled && view?.error && <InlineAlert tone="error">{view.error}</InlineAlert>}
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
          {sourceInfo && sourceInfo.access.kind !== 'none' && (
            <RasterSaveSection
              key={sourceInfo.id}
              source={sourceInfo}
              style={{ kind: 'classes', classes: [...colours.classes] }}
              classesNote={
                sheet
                  ? 'The block sheet canopy height classes, as the plan draws them.'
                  : `The block sheet canopy height classes in the colours chosen on the plan (${rampLabel}${colours.colouring.reverse ? ', reversed' : ''}).`
              }
              groups={exportAreas}
              viewBounds={viewBounds}
              drawing={drawing}
              drawnArea={drawnArea}
              files={files}
            />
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
