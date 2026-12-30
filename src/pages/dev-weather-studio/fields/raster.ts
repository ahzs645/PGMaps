import type { CanvasSource, Map as MapLibreMap, MapSourceDataEvent } from 'maplibre-gl'
import type { ForecastField, ForecastFrame, ForecastGrid } from '../forecast'
import { windSpeedKmh } from '../forecast/sample'
import type { MiltonWindFrame } from '../forecast/milton'
import { convergenceLegend, fieldColor, legendColor, type FieldSettings } from './scales'
import { inverseNorthing, mercatorNorthing } from './view'

const forecastId = 'weather-studio-field'
type RasterValues = Float32Array | Pick<ForecastFrame, 'u' | 'v'>
type ScalarFrame = {
  grid: ForecastGrid
  time: number
  values: RasterValues
  field?: ForecastField | 'convergence' | import('../air/cams').CamsField
}
type Color = (value: number) => number

function between(a: number, b: number, weight: number) {
  return weight < 1e-9 ? a : 1 - weight < 1e-9 ? b : a * (1 - weight) + b * weight
}

// MapLibre drapes a canvas in Web Mercator. Forecast rows are uniform in
// latitude, so resample at projected pixel centres before assigning colours.
// The interpolation and missing-data rules are shared with the point probe.
export function paintField(
  grid: ForecastGrid,
  values: RasterValues,
  color: Color,
  width: number,
  height: number,
  pixels: Uint32Array,
) {
  const north = mercatorNorthing(grid.north)
  const south = mercatorNorthing(grid.south)
  // Reuse neighbouring strips. Wind has two channels, so each strip keeps
  // U then V. Take the magnitude only after both axes have been interpolated.
  const first = 'u' in values ? values.u : values
  const second = 'v' in values ? values.v : null
  // Every row and both components share these horizontal weights. Pixel
  // centres are strictly inside the grid, so both indices are in bounds.
  const left = new Uint32Array(width)
  const dx = new Float64Array(width)
  for (let col = 0; col < width; col++) {
    const x = ((col + 0.5) * (grid.width - 1)) / width
    left[col] = Math.floor(x)
    dx[col] = x - left[col]
  }
  function strip(row: number, out: Float64Array) {
    const offset = row * grid.width
    for (let col = 0; col < width; col++) {
      const i = offset + left[col]
      out[col] = between(first[i], first[i + 1], dx[col])
      if (second) out[col + width] = between(second[i], second[i + 1], dx[col])
    }
  }
  let a = new Float64Array(second ? 2 * width : width)
  let b = new Float64Array(a.length)
  let previous = -2
  for (let row = 0; row < height; row++) {
    const lat = inverseNorthing(north + ((south - north) * (row + 0.5)) / height)
    const y = ((grid.north - lat) * (grid.height - 1)) / (grid.north - grid.south)
    const i = Math.floor(y)
    const dy = y - i
    if (i !== previous) {
      const tmp = a
      a = b
      b = tmp
      if (i !== previous + 1) strip(i, a)
      strip(i + 1, b)
      previous = i
    }
    for (let col = 0; col < width; col++) {
      const x = between(a[col], b[col], dy)
      const value = second ? windSpeedKmh(x, between(a[col + width], b[col + width], dy)) : x
      pixels[row * width + col] = Number.isFinite(value) ? color(value) : 0
    }
  }
}

function paintCanvas(canvas: HTMLCanvasElement, frame: ScalarFrame, color: Color, image?: ImageData) {
  // Subdivide for smooth colour transitions, without changing the underlying
  // source grid. Bound the texture's memory regardless of screen resolution.
  const size = (n: number) => Math.min(1536, Math.max(192, (n - 1) * 6))
  const width = size(frame.grid.width)
  const height = size(frame.grid.height)
  const ctx = canvas.getContext('2d')!
  if (!image || image.width !== width || image.height !== height) {
    canvas.width = width
    canvas.height = height
    image = ctx.createImageData(width, height)
  }
  paintField(frame.grid, frame.values, color, image.width, image.height, new Uint32Array(image.data.buffer))
  ctx.putImageData(image, 0, 0)
  if (frame.field) canvas.dataset.weatherField = frame.field
  canvas.dataset.validTime = String(frame.time)
  return image
}

/** Draped regular grid shared by forecast and smoke layers. Supply packed RGBA colours. */
export function mountScalarRaster(map: MapLibreMap, sourceId: string) {
  const canvas = document.createElement('canvas')
  let pixels: ImageData | undefined
  let previous: ScalarFrame | null = null
  let palette: Color | undefined
  let opacity = 0
  let anchor: string | undefined
  let attribution: string | undefined

  function placement(layers: readonly { id: string; type: string }[]) {
    return layers.find(
      (layer) =>
        layer.id !== sourceId &&
        (layer.id === anchor ||
          (sourceId === forecastId && layer.id.startsWith('weather-studio-')) ||
          layer.type === 'symbol'),
    )?.id
  }

  function remove() {
    previous = null
    if (!map.getStyle()) return
    if (map.getLayer(sourceId)) map.removeLayer(sourceId)
    if (map.getSource(sourceId)) map.removeSource(sourceId)
  }

  // A basemap switch may drop both the source and the layer. Re-attach the
  // same canvas without refetching the forecast or waiting for remote tiles.
  function ensureLayer() {
    if (!previous || !map.style || map.getLayer(sourceId)) return
    const style = map.getStyle()
    if (!style) return
    const { west, east, north, south } = previous.grid
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, {
        type: 'canvas',
        canvas,
        animate: false,
        coordinates: [
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ],
      })
      // CanvasSourceSpecification omits attribution, but MapLibre's public
      // Source API supports it. Set it before the layer becomes visible.
      const source = map.getSource(sourceId)
      if (source && attribution) source.attribution = attribution
    }
    map.addLayer(
      {
        type: 'raster',
        id: sourceId,
        source: sourceId,
        paint: { 'raster-fade-duration': 0, 'raster-opacity': opacity, 'raster-opacity-transition': { duration: 0 } },
      },
      placement(style.layers),
    )
  }

  // A canvas changes off-screen too. MapLibre skips texture uploads while
  // there are no visible source tiles and can reuse the last texture on
  // return. Refresh once when the source has a new visible tile.
  function upload() {
    const source = map.getSource<CanvasSource>(sourceId)
    if (!source) return
    source.play()
    source.pause()
  }
  function tileReady(event: MapSourceDataEvent) {
    if (previous && event.sourceId === sourceId && event.sourceDataType === 'idle') upload()
  }

  map.on('styledata', ensureLayer)
  map.on('sourcedata', tileReady)
  return {
    update(frame: ScalarFrame | null, color: Color, alpha: number, beforeId?: string, credit?: string) {
      if (!frame || !alpha) {
        if (previous) remove()
        return
      }
      const old = previous?.grid
      const { west, east, north, south } = frame.grid
      const changedBounds =
        old && (old.west !== west || old.east !== east || old.north !== north || old.south !== south)
      const move = anchor !== beforeId
      if (previous && (changedBounds || credit !== attribution)) remove()
      const repaint =
        !previous ||
        frame.time !== previous.time ||
        frame.grid !== previous.grid ||
        frame.values !== previous.values ||
        color !== palette
      if (!repaint && !move && opacity === alpha) return
      previous = frame
      anchor = beforeId
      attribution = credit
      palette = color
      opacity = alpha
      if (repaint) pixels = paintCanvas(canvas, frame, color, pixels)
      if (!map.style) return
      if (!map.getLayer(sourceId)) {
        ensureLayer()
        return
      }
      if (move) map.moveLayer(sourceId, placement(map.getStyle().layers))
      if (repaint) upload()
      if (opacity !== map.getPaintProperty(sourceId, 'raster-opacity')) {
        map.setPaintProperty(sourceId, 'raster-opacity', opacity)
      }
    },
    dispose() {
      map.off('styledata', ensureLayer)
      map.off('sourcedata', tileReady)
      remove()
    },
  }
}

export function mountFieldRaster(map: MapLibreMap) {
  const raster = mountScalarRaster(map, forecastId)
  return {
    update(frame: ForecastFrame | MiltonWindFrame | null, settings: FieldSettings, light: boolean, beforeId?: string) {
      const { scalar, opacity } = settings
      if (frame && 'convergence' in frame) {
        return raster.update(
          { grid: frame.grid, time: frame.time, values: frame.convergence, field: 'convergence' },
          legendColor(convergenceLegend),
          opacity,
          beforeId,
          'NOAA GFS · 10 m marine wind',
        )
      }
      if (!frame || scalar === 'none') return raster.update(null, () => 0, 0)
      const { grid, time, fields } = frame
      const values = scalar === 'wind' ? frame : fields[scalar]
      raster.update({ grid, time, values, field: scalar }, fieldColor(scalar, light), opacity, beforeId)
    },
    dispose: raster.dispose,
  }
}
