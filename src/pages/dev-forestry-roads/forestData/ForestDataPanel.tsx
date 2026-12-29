/**
 * The Forest data layer's card on the plan: one raster at a time from the shared catalogue
 * (`src/lib/rasterSources`), biomass, forest loss and land cover with the sources that cannot be read
 * here listed beside them, or one of the person's own; its year; and Save for GIS. Its classes are
 * keyed in the plan's legend. Evidence for review only: nothing here feeds a route, a constraint or
 * a quantity. Closing the card keeps the layer: the legend opens it again.
 */
import { useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, Sprout, X } from 'lucide-react'
import { RasterSaveSection, type RasterAreaGroup } from '@/components/raster-data/RasterSaveSection'
import { RasterSourcePicker } from '@/components/raster-data/RasterSourcePicker'
import type { RasterView } from '@/components/raster-data/RasterViewLayer'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import type { RasterSource } from '@/lib/rasterSources/types'
import type { LonLatBounds } from '@/lib/rasterSources/window'
import type { AreaDrawing, PlanArea } from '../usePlanAreaDrawing'
import { FOREST_DATA_THEMES } from './useForestDataSource'

export function ForestDataPanel({
  id,
  source,
  year,
  files,
  view,
  onSource,
  onYear,
  onClose,
  exportAreas,
  viewBounds,
  drawing,
  drawnArea,
  onFit,
}: {
  id: string
  source: RasterSource | null
  year?: number
  files?: readonly (Blob & { name: string })[]
  view: RasterView
  onSource: (id: string) => void
  onYear: (year: number) => void
  onClose: () => void
  exportAreas: readonly RasterAreaGroup[]
  viewBounds: () => LonLatBounds | null
  drawing: AreaDrawing
  drawnArea: PlanArea | null
  onFit: (bounds: LonLatBounds) => void
}) {
  const [folded, setFolded] = useState(false)
  return (
    <section
      className="w-64 max-w-full overflow-y-auto overscroll-none rounded-md border bg-background/95 p-2 text-xs shadow-sm"
      style={{ maxHeight: 'inherit' }}
      aria-label="Forest data"
      data-testid="road-forest-data-panel"
      data-map-export-ignore
    >
      <div className="flex items-center gap-1">
        {view.loading ? (
          <Loader2
            className="size-3.5 shrink-0 animate-spin"
            aria-hidden="true"
            data-testid="road-forest-data-loading"
          />
        ) : (
          <Sprout className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="sr-only" role="status">
          {view.loading ? 'Reading forest data' : ''}
        </span>
        <h3 className="min-w-0 flex-1 truncate font-semibold">Forest data</h3>
        <InfoTip label="About forest data" bubbleClassName="max-w-72">
          Global and national rasters read straight from their hosts for the view, at about the view&apos;s own cell
          size: biomass (ESA CCI), the year forest was lost (Hansen/UMD), land cover (ESA WorldCover, Impact
          Observatory), or one of your own. Each is a satellite or model product, not an inventory: check it against BC
          LiDAR and VRI before an operational decision. Evidence for review only: it is never a constraint, never feeds
          a route search and never changes a quantity. Its classes are in the plan&apos;s legend.
        </InfoTip>
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={folded ? 'Show forest data details' : 'Fold forest data details'}
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
        </Button>
        <Button size="icon-2xs" variant="ghost" aria-label="Close forest data card" onClick={onClose}>
          <X className="size-3" />
        </Button>
      </div>
      {!folded && (
        <div className="mt-2 space-y-2">
          <RasterSourcePicker
            themes={FOREST_DATA_THEMES}
            value={id}
            onChange={onSource}
            year={year}
            onYear={onYear}
            onFit={onFit}
          />
          {view.belowMinZoom && (
            <InlineAlert>Zoom in to level {view.minZoom} to read this source for the view.</InlineAlert>
          )}
          {!view.belowMinZoom && view.error && <InlineAlert tone="error">{view.error}</InlineAlert>}
          {!view.belowMinZoom && !view.error && view.windows?.length === 0 && (
            <p className="text-muted-foreground">This source holds nothing under the view.</p>
          )}
          {source && source.style && source.access.kind !== 'none' && (
            <RasterSaveSection
              key={`${source.id}|${year ?? ''}`}
              source={source}
              style={source.style}
              classesNote="The source's own classes, as the plan draws them."
              groups={exportAreas}
              viewBounds={viewBounds}
              drawing={drawing}
              drawnArea={drawnArea}
              year={year}
              files={files}
            />
          )}
        </div>
      )}
    </section>
  )
}
