import { useEffect, useMemo } from 'react'
import type { MapMouseEvent } from 'maplibre-gl'
import { Crosshair } from 'lucide-react'
import { useMap } from '@/components/ui/map'
import { MapImageLayer } from '@/components/ui/map-layers'
import { RasterViewLayer, useRasterView } from '@/components/raster-data/RasterViewLayer'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { windowCellOf, type RasterWindow } from '@/lib/rasterSources/window'
import { bounds, localStyle } from './loss/grid'
import type { Loss } from './loss/Overview'
import type { Point } from './model'

const source = rasterSource('hansen-loss')
function at(windows: RasterWindow[], point: Point, year: number) {
  for (const window of windows) {
    const [x, y] = windowCellOf(window)(...point)
    if (x < 0 || y < 0 || x >= window.width || y >= window.height) continue
    const raw = window.data[Math.floor(y) * window.width + Math.floor(x)]
    if (raw === 0 || raw === window.nodata || raw > 25 || 2000 + raw > year)
      return 'No loss recorded through ' + year + ' or no data'
    return 'Loss in ' + (2000 + raw) + (window.overview ? ' · overview pixel' : '')
  }
  return 'Outside the loaded image'
}

function cell(loss: Loss, year: number) {
  if (loss.failed) return 'BC overview unavailable'
  if (!loss.grid) return 'Loading BC overview…'
  const record = loss.reading
  if (!record) return 'No mapped land in this cell'
  const size = record.km.toFixed(1) + ' km cell · '
  if (year === 2000) return size + record.cover + '% above 30% canopy'
  return size + record.loss + '% lost' + (record.peak ? ' · Peak ' + record.peak : ' through ' + year)
}

/** The overview is a dated 2000 canopy mask. Close up, the loss-year
 * source exposes individual pixels from all canopy classes at zoom 11+. */
export default function SatelliteLoss({ loss, year, interactive }: { loss: Loss; year: number; interactive: boolean }) {
  const { map, isLoaded } = useMap()
  const { grid, image, centre } = loss
  const view = useRasterView(map, { source, enabled: isLoaded && year > 2000 })
  const overview = year === 2000 || view.belowMinZoom
  // Keep the provincial picture until the native pixels arrive. If a
  // service read fails, the status identifies which picture is still here.
  const fallback = !overview && !view.windows?.length && !!image
  const style = useMemo(() => localStyle(year), [year])
  useEffect(() => {
    if (!map || !isLoaded || !interactive) return
    const tap = (e: MapMouseEvent) => {
      queueMicrotask(() => {
        if (!e.defaultPrevented && !e.originalEvent.defaultPrevented) map.easeTo({ center: e.lngLat, duration: 300 })
      })
    }
    map.on('click', tap)
    return () => {
      map.off('click', tap)
    }
  }, [map, isLoaded, interactive])
  const message = overview
    ? cell(loss, year)
    : view.error
      ? fallback
        ? 'Local image unavailable · ' + cell(loss, year)
        : 'Loss image unavailable. Move to retry.'
      : view.loading
        ? fallback
          ? 'Loading local pixels · ' + cell(loss, year)
          : 'Loading loss years…'
        : centre && view.windows
          ? at(view.windows, centre, year)
          : 'No loss image available'
  return (
    <>
      {overview || fallback ? (
        image &&
        grid && (
          <MapImageLayer
            id="resource-loss-overview"
            image={image}
            coordinates={bounds(grid)}
            attribution={source?.credit}
            resampling="nearest"
            opacity={0.92}
            layerOrder={2.5}
          />
        )
      ) : (
        <RasterViewLayer idPrefix="resource-loss" source={source} windows={view.windows} style={style} opacity={0.85} />
      )}
      {interactive && (
        <div className="rc-crosshair">
          <Crosshair aria-hidden="true" size={24} />
          <span role="status" className="cv-tag">
            {message}
          </span>
        </div>
      )}
    </>
  )
}
