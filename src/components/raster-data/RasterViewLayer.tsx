/**
 * Any raster source drawn on a map: its cells read for the view (`useViewWindowRead`: 1.5 × the
 * view, the next window asked for while the map moves, the last picture kept until the next is
 * ready), at about the view's own cell size, and each window drawn as one picture at its four
 * corners in the source's colours. The same for a COG link, a degree-tiled set, a STAC collection,
 * Meta's quadkey COGs, an ArcGIS tiled image service or files from the computer.
 */
import { useMemo } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { useMap } from '@/components/ui/map'
import { MapImageLayer } from '@/components/ui/map-layers'
import { useViewWindowRead } from '@/components/ui/map-view-read'
import { readSourceWindows } from '@/lib/rasterSources/read'
import { colourCells } from '@/lib/rasterSources/style'
import type { RasterSource, RasterStyle } from '@/lib/rasterSources/types'
import { windowCorners, type LonLatBounds, type RasterWindow } from '@/lib/rasterSources/window'
import { rasterDeps } from './rasterDeps'

/** Cells read for one view at most, where the source sets no budget of its own. */
export const RASTER_VIEW_MAX_CELLS = 6_000_000
/** The view is read below this zoom only where the source says. */
export const RASTER_VIEW_MIN_ZOOM = 10
/** Cells across a view window, roughly: a window 1.5 × a wide plan. */
const WINDOW_CELLS_ACROSS = 2400

/** About the ground size a window's picture needs per cell, metres. */
function windowCellM([w, s, e, n]: LonLatBounds) {
  const lat = (s + n) / 2
  return ((e - w) * 111_320 * Math.cos((lat * Math.PI) / 180)) / WINDOW_CELLS_ACROSS
}

export interface RasterView {
  windows: RasterWindow[] | null
  loading: boolean
  error: string | null
  /** Below the source's least zoom: nothing is read or drawn. */
  belowMinZoom: boolean
  minZoom: number
}

/** A source read for the map's view, kept while the next view is read. */
export function useRasterView(
  map: MapLibreMap | null,
  {
    source,
    year,
    files,
    enabled,
  }: { source: RasterSource | null; year?: number; files?: readonly (Blob & { name: string })[]; enabled: boolean },
): RasterView {
  const minZoom = source?.minZoom ?? RASTER_VIEW_MIN_ZOOM
  const filesKey = files?.map((f) => `${f.name}:${f.size}`).join('|') ?? ''
  const state = useViewWindowRead<RasterWindow[]>(map, {
    enabled: enabled && !!source && source.access.kind !== 'none',
    minZoom,
    readKey: `${source?.id}|${year ?? ''}|${filesKey}`,
    read: (window, signal) =>
      readSourceWindows(
        source!,
        window.bounds,
        {
          maxCells: source!.maxViewCells ?? RASTER_VIEW_MAX_CELLS,
          targetCellM: windowCellM(window.bounds),
          year,
          files,
        },
        rasterDeps(signal),
      ),
  })
  return { windows: state.data, loading: state.loading, error: state.error, belowMinZoom: state.belowMinZoom, minZoom }
}

/** A window's RGBA in place of the style's colour lookup (a bare earth's shaded relief, `terrainRgba`). */
export type WindowColouring = (window: RasterWindow, style: RasterStyle) => Uint8ClampedArray<ArrayBuffer>

function WindowPicture({
  id,
  window,
  source,
  style,
  colour,
  opacity,
  beforeId,
}: {
  id: string
  window: RasterWindow
  source: RasterSource
  style: RasterStyle
  colour?: WindowColouring
  opacity: number
  beforeId?: string | ((map: MapLibreMap) => string | undefined)
}) {
  const picture = useMemo(() => {
    const size = source.values?.type === 'uint8' ? 256 : 65_536
    const rgba = colour
      ? colour(window, style)
      : colourCells(window.data, style, source.values, { size, nodata: window.nodata })
    return { image: new ImageData(rgba, window.width, window.height), corners: windowCorners(window) }
  }, [window, source.values, style, colour])
  return (
    <MapImageLayer
      id={id}
      image={picture.image}
      coordinates={picture.corners}
      opacity={opacity}
      resampling="nearest"
      attribution={source.credit}
      beforeId={beforeId}
    />
  )
}

/**
 * The windows of a source on the map, each one picture, in `style` (else the source's own), or
 * coloured by `colour` where given: keep it the same function while the look is unchanged, or every
 * window is coloured again.
 */
export function RasterViewLayer({
  idPrefix,
  windows,
  source,
  style,
  colour,
  opacity = 0.7,
  beforeId,
}: {
  idPrefix: string
  windows: readonly RasterWindow[] | null
  source: RasterSource | null
  style?: RasterStyle
  colour?: WindowColouring
  opacity?: number
  beforeId?: string | ((map: MapLibreMap) => string | undefined)
}) {
  const { map, isLoaded } = useMap()
  const drawn = style ?? source?.style
  if (!map || !isLoaded || !windows || !source || !drawn) return null
  return (
    <>
      {windows.map((window, i) => (
        <WindowPicture
          key={i}
          id={`${idPrefix}-${i}`}
          window={window}
          source={source}
          style={drawn}
          colour={colour}
          opacity={opacity}
          beforeId={beforeId}
        />
      ))}
    </>
  )
}
