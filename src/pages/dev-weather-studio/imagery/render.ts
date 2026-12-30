import type { ErrorEvent, ExpressionSpecification, Map as MapLibreMap, MapSourceDataEvent } from 'maplibre-gl'
import { flushSync } from 'react-dom'
import { HMS_DENSITY_COLORS } from '@/maps/aqmap/lib/smokeLayers'
import { imageryCredit, tileTemplate, type ImageryLayer } from './catalogue'
import type { Frames, ImageryStatus } from './frames'
import { CELL_COLORS, type CellSet } from './cells'

export const imageryLayerId = (id: string) => `weather-studio-imagery-${id}`
export const imageryLayerIds = (id: string) => [imageryLayerId(id), imageryLayerId(id) + '-handoff']
let sourceSerial = 0
const instant = { duration: 0, delay: 0 }

const phaseColor: ExpressionSpecification = [
  'match',
  ['get', 'phase'],
  'Growing',
  CELL_COLORS.Growing,
  'Mature',
  CELL_COLORS.Mature,
  'Decaying',
  CELL_COLORS.Decaying,
  'New',
  CELL_COLORS.New,
  CELL_COLORS.Other,
]

interface Draw {
  id: string
  key: string
  source: string
  state: 'loading' | 'ready'
  frame: NonNullable<ImageryStatus['shown']>
  cells?: ImageryStatus['cells']
  opacity: number
  hadTile: boolean
  timeout?: ReturnType<typeof setTimeout>
}

// Unlike a fixed raster, each clock step needs a distinct source identity.
// Late errors and data events must only affect the frame they belong to.
export function createRenderer(map: MapLibreMap, product: ImageryLayer, onChange: () => void) {
  const [firstId, secondId] = imageryLayerIds(product.id)
  // A time change keeps one complete scan until its replacement is loaded.
  // Only the requested source and, during a hand-off, the held source exist.
  let draw: Draw | null = null
  let held: Draw | null = null
  // A failed source is removed, not merely covered by an older transparent
  // image. Remember its key so a status update cannot start a retry loop.
  let failedKey: string | null = null
  const outside = () => product.bounds && !map.getBounds().intersects(product.bounds)

  function remove(item: Draw | null) {
    if (!item) return
    clearTimeout(item.timeout)
    if (!map.getStyle()) return
    const { id, source } = item
    if (map.getLayer(id + '-labels')) map.removeLayer(id + '-labels')
    if (map.getLayer(id + '-outlines')) map.removeLayer(id + '-outlines')
    if (map.getLayer(id)) map.removeLayer(id)
    if (map.getSource(source)) map.removeSource(source)
  }

  function clear() {
    const current = draw
    draw = null
    failedKey = null
    remove(current)
    remove(held)
    held = null
  }

  function setOpacity(item: Draw, opacity: number) {
    if (item.opacity === opacity) return
    item.opacity = opacity
    if (item.cells) {
      map.setPaintProperty(item.id, 'fill-opacity', opacity * 0.14)
      map.setPaintProperty(item.id + '-outlines', 'line-opacity', opacity)
      map.setPaintProperty(item.id + '-labels', 'text-opacity', opacity)
    } else map.setPaintProperty(item.id, product.source.service === 'hms' ? 'fill-opacity' : 'raster-opacity', opacity)
  }

  // Drop a superseded read. Reversing a seek should restore the shown scan
  // directly, without asking the host for the same tiles again.
  function hold(opacity: number) {
    if (draw && draw.state !== 'ready') {
      const old = draw
      draw = held
      held = null
      remove(old)
    }
    if (draw && !map.getLayer(draw.id)) clear()
    if (draw) setOpacity(draw, opacity)
  }

  function settle(state: 'ready' | 'error') {
    if (!draw || draw.state === state) return
    clearTimeout(draw.timeout)
    if (state === 'error') {
      // A pan can also invalidate a previously completed frame. Keep the
      // failed request key if it is the retained fallback that just failed.
      const failed = draw
      failedKey ??= failed.key
      draw = held
      held = null
      remove(failed)
      flushSync(onChange)
      return
    }
    draw.state = state
    if (held) {
      // Tile events run outside React. Commit the displayed UTC time in
      // the same turn as the opacity swap so the first new frame and any
      // capture of it cannot still carry the old timestamp.
      remove(held)
      held = null
      flushSync(onChange)
    } else onChange()
  }

  function loaded(event: MapSourceDataEvent) {
    if (!draw || draw.source !== event.sourceId) return
    if (event.tile) draw.hadTile = true
    if (event.isSourceLoaded && draw.hadTile && draw.state === 'loading') settle('ready')
  }
  function failed(event: ErrorEvent & { sourceId?: string }) {
    if (draw?.source && draw.source === event.sourceId) settle('error')
    else if (held && held.source === event.sourceId) {
      // The older scan needs new tiles after a pan too. If any fail, the
      // pending scan must finish on its own before we show it.
      const old = held
      held = null
      remove(old)
      flushSync(onChange)
    }
  }
  function idle() {
    if (draw?.state === 'loading' && !outside() && map.getSource(draw.source) && map.isSourceLoaded(draw.source)) {
      // MapLibre silently skips raster 404s. A loaded source with no delivered
      // tiles should not get a success badge.
      settle(draw.hadTile || product.source.service === 'hms' || product.id === 'convective-cells' ? 'ready' : 'error')
    }
  }

  function mount(frames: Frames, time: number, key: string, anchors: string[], detections?: CellSet) {
    const id = held?.id === firstId ? secondId : firstId
    const source = `${id}-src-${++sourceSerial}`
    draw = {
      id,
      key,
      source,
      opacity: 0,
      state: 'loading',
      hadTile: false,
      frame: { time, run: frames.run },
      cells: detections?.cells,
    }

    const before = map
      .getStyle()
      .layers.find(
        (layer) =>
          layer.id === held?.id ||
          anchors.includes(layer.id) ||
          layer.type === 'symbol' ||
          /^weather-studio-(nino|air|hazard)/.test(layer.id),
      )?.id
    const plumes = frames.plumes?.get(time)
    if (detections) {
      map.addSource(source, { type: 'geojson', data: detections.data, attribution: imageryCredit(product, time) })
      map.addLayer(
        {
          id,
          source,
          type: 'fill',
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: { 'fill-color': phaseColor, 'fill-opacity': 0, 'fill-opacity-transition': instant },
        },
        before,
      )
      map.addLayer(
        {
          id: id + '-outlines',
          source,
          type: 'line',
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: {
            'line-color': phaseColor,
            'line-opacity': 0,
            'line-opacity-transition': instant,
            'line-width': ['interpolate', ['linear'], ['zoom'], 2, 1.2, 7, 2.8],
          },
        },
        before,
      )
      map.addLayer(
        {
          id: id + '-labels',
          source,
          type: 'symbol',
          filter: ['all', ['==', ['geometry-type'], 'Point'], ['!=', ['get', 'minimum'], null]],
          layout: {
            'text-field': ['concat', ['to-string', ['round', ['get', 'minimum']]], '°C'],
            'text-font': ['Arial Bold', 'sans-serif'],
            'text-size': 12,
            'symbol-sort-key': ['get', 'minimum'],
            'text-padding': 12,
          },
          paint: {
            'text-color': phaseColor,
            'text-opacity': 0,
            'text-opacity-transition': instant,
            'text-halo-color': '#07101d',
            'text-halo-width': 1.8,
          },
        },
        before,
      )
    } else if (plumes) {
      map.addSource(source, { type: 'geojson', data: plumes, attribution: product.attribution })
      map.addLayer(
        {
          type: 'fill',
          id,
          source,
          paint: {
            'fill-color': [
              'match',
              ['get', 'Density'],
              'Light',
              HMS_DENSITY_COLORS.Light,
              'Medium',
              HMS_DENSITY_COLORS.Medium,
              'Heavy',
              HMS_DENSITY_COLORS.Heavy,
              '#9ca3af',
            ],
            'fill-opacity': 0,
            'fill-opacity-transition': instant,
            'fill-outline-color': '#e7ffe7',
          },
        },
        before,
      )
    } else {
      map.addSource(source, {
        type: 'raster',
        tiles: [tileTemplate(product, time, frames.run)],
        tileSize: product.source.service === 'gibs' ? 256 : 512,
        ...(product.bounds && { bounds: product.bounds }),
        maxzoom: product.maxZoom,
        attribution: imageryCredit(product, time),
      })
      map.addLayer(
        {
          type: 'raster',
          source,
          id,
          paint: {
            'raster-opacity': 0,
            'raster-opacity-transition': instant,
            'raster-fade-duration': 0,
            'raster-resampling':
              product.group === 'Radar' || product.id === 'pm25' || product.id === 'aerosol-type'
                ? 'nearest'
                : 'linear',
          },
        },
        before,
      )
    }
  }

  map.on('sourcedata', loaded)
  map.on('error', failed)
  map.on('idle', idle)
  map.on('style.load', onChange)
  if (product.bounds) map.on('moveend', onChange)

  return {
    clear,
    hold,
    visible() {
      const visible = held ?? draw
      return visible?.state === 'ready' ? visible : null
    },
    render(frames: Frames, time: number, generation: number, opacity: number, anchors: string[], detections?: CellSet) {
      if (!map.getStyle()) return 'loading'
      const key = `${time}|${frames.run}|${generation}`
      if ((draw && !map.getLayer(draw.id)) || (held && !map.getLayer(held.id))) clear()
      if (failedKey === key) {
        if (draw) setOpacity(draw, opacity)
        return outside() ? 'outside' : 'error'
      }
      failedKey = null
      if (draw?.key !== key) {
        hold(opacity)
        if (draw?.key !== key) {
          held = draw
          draw = null
          mount(frames, time, key, anchors, detections)
        }
      }
      const shown = held ?? draw
      if (shown?.state === 'ready') setOpacity(shown, opacity)
      // MapLibre clips requests to the source bounds. Keeping it mounted
      // lets the entering edge load during a pan back into coverage.
      if (outside()) {
        if (draw) {
          clearTimeout(draw.timeout)
          draw.timeout = undefined
        }
        return 'outside'
      }
      if (draw?.state === 'loading' && !draw.timeout) {
        const { source } = draw
        draw.timeout = setTimeout(() => {
          if (draw?.source === source && !outside()) settle('error')
        }, 45_000)
      }
      return draw?.state ?? 'loading'
    },
    dispose() {
      map.off('sourcedata', loaded)
      map.off('error', failed)
      map.off('idle', idle)
      map.off('style.load', onChange)
      if (product.bounds) map.off('moveend', onChange)
      clear()
    },
  }
}
