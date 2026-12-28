import type { Map as MapLibreMap } from 'maplibre-gl'
import { downloadText } from '@/lib/download'
import { captureMapImage } from '@/lib/mapImageCapture'
import type { ScoredBoundaryRegion } from '../types'
import { scoredRegionsCsv, regionGeoJson, type RegionExportOptions } from './scoredRows'
export { scoredRegionsCsv, type RegionExportOptions } from './scoredRows'

export type ScoreBuilderExportFormat = 'csv' | 'geojson' | 'png' | 'pdf'

import { mapArtwork, type MapImageOptions } from '@/lib/mapApps/labMapImage'
export type { MapImageLegend, MapImageOptions } from '@/lib/mapApps/labMapImage'

function downloadDataUrl(dataUrl: string, filename: string) {
  const anchor = document.createElement('a')
  anchor.href = dataUrl
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
}

/** Downloads the current map view as a PNG with a title banner, legend, and attribution. */
export async function exportMapImage(map: MapLibreMap, options: MapImageOptions): Promise<void> {
  const image = await captureMapImage(map)
  const scale = image.canvas.width / image.cssWidth
  const artwork = mapArtwork(options, image.cssWidth, image.canvas.height / scale, image.attribution)
  const output = document.createElement('canvas')
  output.width = image.canvas.width
  output.height = Math.round(artwork.height * scale)
  const context = output.getContext('2d')
  if (!context) throw new Error('This browser cannot create a map image.')
  context.scale(scale, scale)
  for (const mark of artwork.marks) {
    if (mark.kind === 'map') {
      context.drawImage(image.canvas, mark.x, mark.y, mark.width, mark.height)
    } else if (mark.kind === 'text') {
      context.font = (mark.bold ? '600 ' : '400 ') + mark.size + 'px system-ui, sans-serif'
      context.textAlign = mark.align
      context.fillStyle = mark.color
      context.fillText(mark.value, mark.x, mark.y, mark.width)
    } else {
      if (mark.kind === 'gradient') {
        const gradient = context.createLinearGradient(mark.x, 0, mark.x + mark.width, 0)
        mark.colors.forEach((color, i) => gradient.addColorStop(i / Math.max(1, mark.colors.length - 1), color))
        context.fillStyle = gradient
      } else context.fillStyle = mark.color
      context.fillRect(mark.x, mark.y, mark.width, mark.height)
    }
  }
  downloadDataUrl(output.toDataURL('image/png'), options.filename)
}

/** Downloads the scored regions as a CSV or GeoJSON file. */
export function exportScoredRegions(
  format: 'csv' | 'geojson',
  scoredRegions: ScoredBoundaryRegion[],
  options: RegionExportOptions,
) {
  if (format === 'csv') {
    downloadText(scoredRegionsCsv(scoredRegions, options), `${options.filenameStem}.csv`, 'text/csv')
    return
  }
  downloadText(
    JSON.stringify(regionGeoJson(scoredRegions, options), null, 2),
    `${options.filenameStem}.geojson`,
    'application/geo+json',
  )
}
