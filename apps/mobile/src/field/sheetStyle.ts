import type { MapFrame } from '@/lib/geoPdf/georeference'

/** One local image, kept by the native renderer at the same corners through every gesture. */
export function sheetStyle(url: string, coordinates: MapFrame['corners']) {
  return {
    version: 8,
    sources: { sheet: { type: 'image', url, coordinates } },
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': '#ece8df' } },
      { id: 'field-sheet', type: 'raster', source: 'sheet', paint: { 'raster-fade-duration': 0 } },
    ],
  }
}
