/**
 * The Terrain rasters layer's card on the plan: one of the person's own terrain rasters (a bare
 * earth, a hillshade or a slope GeoTIFF, picked from the computer or linked), and how a bare earth is
 * drawn: shaded relief, hillshade or slope classes, from its own cells. It says which cells are drawn,
 * since zoomed out they are the file's averaged overviews. Display only: never the project's terrain,
 * a constraint or a search input. Closing the card keeps the layer: the legend opens it again.
 */
import { useState } from 'react'
import { ChevronDown, ChevronUp, Loader2, SunDim, X } from 'lucide-react'
import { RasterSourcePicker } from '@/components/raster-data/RasterSourcePicker'
import type { RasterView } from '@/components/raster-data/RasterViewLayer'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { InlineAlert } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import {
  BARE_EARTH_LOOKS,
  TERRAIN_LOOK_LABELS,
  terrainKind,
  windowCellM,
  type TerrainLook,
} from '@/lib/rasterSources/terrain'
import type { RasterSource } from '@/lib/rasterSources/types'
import type { LonLatBounds } from '@/lib/rasterSources/window'
import { TERRAIN_DATA_THEMES } from './useTerrainDataSource'

/** What the drawn cells are, from the view's first window. */
function cellsDrawn(view: RasterView): string | null {
  const window = view.windows?.[0]
  if (!window) return null
  const metres = windowCellM(window)
  const size = metres >= 10 ? Math.round(metres) : Math.round(metres * 10) / 10
  return window.overview > 0
    ? `Drawn from ${size} m cells, the file's overview at this zoom.`
    : `Drawn from the file's own ${size} m cells.`
}

export function TerrainDataPanel({
  id,
  source,
  look,
  view,
  onSource,
  onLook,
  onClose,
  onFit,
}: {
  id: string
  source: RasterSource | null
  look: TerrainLook
  view: RasterView
  onSource: (id: string) => void
  onLook: (look: TerrainLook) => void
  onClose: () => void
  onFit: (bounds: LonLatBounds) => void
}) {
  const [folded, setFolded] = useState(false)
  const bareEarth = terrainKind(source) === 'elevation'
  const drawn = cellsDrawn(view)
  return (
    <section
      className="w-64 max-w-full overflow-y-auto overscroll-none rounded-md border bg-background/95 p-2 text-xs shadow-sm"
      style={{ maxHeight: 'inherit' }}
      aria-label="Terrain rasters"
      data-testid="road-terrain-data-panel"
      data-map-export-ignore
    >
      <div className="flex items-center gap-1">
        {view.loading ? (
          <Loader2
            className="size-3.5 shrink-0 animate-spin"
            aria-hidden="true"
            data-testid="road-terrain-data-loading"
          />
        ) : (
          <SunDim className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="sr-only" role="status">
          {view.loading ? 'Reading terrain' : ''}
        </span>
        <h3 className="min-w-0 flex-1 truncate font-semibold">Terrain rasters</h3>
        <InfoTip label="About terrain rasters" bubbleClassName="max-w-72">
          A bare earth, hillshade or slope GeoTIFF of your own, read for the view from your computer or a link, at about
          the view&apos;s own cell size: zoomed out, from the file&apos;s overviews. A bare earth can be drawn as shaded
          relief, a hillshade or the block sheet&apos;s slope classes, measured on the cells drawn. For display only: it
          never changes the project&apos;s terrain, a section, a quantity or a route search. To design on it, load it
          with Load 1 m DEM.
        </InfoTip>
        <Button
          size="icon-2xs"
          variant="ghost"
          aria-label={folded ? 'Show terrain raster details' : 'Fold terrain raster details'}
          aria-expanded={!folded}
          onClick={() => setFolded(!folded)}
        >
          {folded ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
        </Button>
        <Button size="icon-2xs" variant="ghost" aria-label="Close terrain rasters card" onClick={onClose}>
          <X className="size-3" />
        </Button>
      </div>
      {!folded && (
        <div className="mt-2 space-y-2">
          <RasterSourcePicker
            themes={TERRAIN_DATA_THEMES}
            value={id}
            onChange={onSource}
            onFit={onFit}
            startAdding={!source}
            placeholder="Add a GeoTIFF of your own"
          />
          {bareEarth && (
            <label className="flex items-center gap-2">
              <span className="shrink-0 text-muted-foreground">Draw as</span>
              <StyledSelect
                className="min-w-0 flex-1"
                value={look}
                onValueChange={(v) => onLook(v as TerrainLook)}
                aria-label="Draw as"
              >
                {BARE_EARTH_LOOKS.map((l) => (
                  <option key={l} value={l}>
                    {TERRAIN_LOOK_LABELS[l]}
                  </option>
                ))}
              </StyledSelect>
            </label>
          )}
          {source && view.belowMinZoom && (
            <InlineAlert>Zoom in to level {view.minZoom} to read this raster for the view.</InlineAlert>
          )}
          {source && !view.belowMinZoom && view.error && <InlineAlert tone="error">{view.error}</InlineAlert>}
          {source && !view.belowMinZoom && !view.error && view.windows?.length === 0 && (
            <p className="text-muted-foreground">This raster holds nothing under the view.</p>
          )}
          {source && drawn && (
            <p className="text-2xs text-muted-foreground" data-testid="road-terrain-data-cells">
              {drawn}
              {bareEarth && look === 'slope' && view.windows?.[0]?.overview
                ? ' Averaged cells read gentler slopes than the ground: zoom in until its own cells are drawn, or add its slope file.'
                : ''}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
