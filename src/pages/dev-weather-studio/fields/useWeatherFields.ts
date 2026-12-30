import { useLayoutEffect, useRef } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { ForecastFrame } from '../forecast'
import type { MiltonWindFrame } from '../forecast/milton'
import { mountFieldRaster } from './raster'
import { weatherAnnotations } from './annotations'
import { windTrails } from './particles'
import { readFieldView, softenOverCities, type FieldView } from './view'
import type { FieldSettings } from './scales'
import { usePictureLight } from '@/lib/theme/picture'

type MapFrame = ForecastFrame | MiltonWindFrame

interface WeatherFields {
  map: MapLibreMap | null
  frame: MapFrame | null
  settings: FieldSettings
  beforeId?: string
}

function overlay(name: string) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.dataset.weatherCapture = ''
  canvas.dataset.weatherOverlay = name
  return canvas.getContext('2d')!
}

function size(ctx: CanvasRenderingContext2D, view: FieldView, time: number) {
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  const { canvas } = ctx
  canvas.dataset.validTime = String(time)
  const width = Math.round(view.width * ratio)
  const height = Math.round(view.height * ratio)
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
}

function mount(map: MapLibreMap) {
  const raster = mountFieldRaster(map)
  const wind = overlay('wind')
  const annotations = overlay('annotations')
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let frame: MapFrame | null = null
  let options: FieldSettings
  let light = false
  let annotationLayer: ReturnType<typeof weatherAnnotations> | null = null
  let trails: ReturnType<typeof windTrails> | null = null
  let view: FieldView | null = null
  let animation = 0
  let cameraUpdate = false
  let previousTick = 0
  let disposed = false

  const cloudOpacity = () => (options.scalar === 'cloud' ? options.opacity : 0)

  function animate(now: number) {
    if (!trails || cameraUpdate || disposed) return
    const elapsed = (now - previousTick) / 1000
    if (elapsed >= 0.03) {
      trails(wind, Math.min(0.04, elapsed), cloudOpacity())
      previousTick = now
    }
    animation = requestAnimationFrame(animate)
  }

  function redraw(camera = false) {
    cameraUpdate = false
    cancelAnimationFrame(animation)
    if (!camera) trails = null
    if (!frame || disposed) return
    view = readFieldView(map, frame.grid, light)
    if (!view.width || !view.height) return
    if (annotationLayer) {
      size(annotations, view, frame.time)
      annotationLayer.draw(annotations, view)
    }
    if (options.wind === 'particles') {
      size(wind, view, frame.time)
      trails ??= windTrails(view, frame, options.density, options.speed)
      const visible = trails(wind, 0, cloudOpacity(), camera ? view : undefined)
      if (visible && !map.isMoving() && !reducedMotion.matches) {
        previousTick = performance.now()
        animation = requestAnimationFrame(animate)
      }
    }
  }
  function schedule() {
    if (!frame || cameraUpdate || disposed) return
    cameraUpdate = true
    map.triggerRepaint()
  }
  // MapLibre can update its transform inside its own animation callback.
  // Reproject at render, before the browser composites that exact camera.
  function rendered() {
    if (cameraUpdate) redraw(true)
  }
  function labelsReady() {
    // Some glyphs appear after their source data. Refresh collision boxes
    // without restarting the wind animation every time the map goes idle.
    if (!frame || !view || cameraUpdate) return
    const latest = readFieldView(map, frame.grid, light)
    view.cities = latest.cities
    view.controls = latest.controls
    if (reducedMotion.matches && trails) softenOverCities(wind, view.cities)
    annotationLayer?.draw(annotations, view)
  }

  map.on('render', rendered)
  map.on('move', schedule)
  map.on('moveend', schedule)
  map.on('resize', schedule)
  map.on('idle', labelsReady)
  map.on('remove', dispose)
  reducedMotion.addEventListener('change', schedule)
  function dispose() {
    if (disposed) return
    disposed = true
    map.off('render', rendered)
    map.off('move', schedule)
    map.off('moveend', schedule)
    map.off('resize', schedule)
    map.off('idle', labelsReady)
    map.off('remove', dispose)
    reducedMotion.removeEventListener('change', schedule)
    cancelAnimationFrame(animation)
    wind.canvas.remove()
    annotations.canvas.remove()
    raster.dispose()
  }

  function update(next: MapFrame | null, settings: FieldSettings, lightMap: boolean, beforeId?: string) {
    if (disposed) return
    raster.update(next, settings, lightMap, beforeId)
    const { wind: mode, density, speed, interval, centers, isobars } = settings
    const extremes = settings.extremes && settings.scalar !== 'none'
    const rivers = settings.rivers && settings.scalar === 'ivt'
    if (mode === 'off' && !isobars && !centers && !extremes && !rivers) next = null
    if (
      frame === next &&
      (!frame ||
        (lightMap === light &&
          mode === options.wind &&
          density === options.density &&
          speed === options.speed &&
          interval === options.interval &&
          centers === options.centers &&
          settings.extremes === options.extremes &&
          settings.rivers === options.rivers &&
          settings.scalar === options.scalar &&
          isobars === options.isobars))
    ) {
      if (
        frame &&
        reducedMotion.matches &&
        mode === 'particles' &&
        settings.scalar === 'cloud' &&
        settings.opacity !== options.opacity
      )
        schedule()
      options = settings
      return
    }
    frame = next
    options = settings
    light = lightMap
    annotationLayer =
      frame && 'fields' in frame && (isobars || centers || extremes || rivers || mode === 'arrows' || mode === 'barbs')
        ? weatherAnnotations(frame, settings, annotationLayer)
        : null
    const layers = []
    if (frame && mode === 'particles') layers.push(wind.canvas)
    else wind.canvas.remove()
    if (annotationLayer) layers.push(annotations.canvas)
    else annotations.canvas.remove()
    if (layers.some((canvas) => !canvas.isConnected)) map.getCanvas().after(...layers)
    redraw()
  }
  return { update, dispose }
}

/** One owner per map. Keep the canvas sources mounted across timeline ticks. */
export function useWeatherFields({ map, frame, settings, beforeId }: WeatherFields) {
  const controller = useRef<ReturnType<typeof mount> | null>(null)
  const light = usePictureLight()
  useLayoutEffect(() => {
    if (!map) return
    const active = mount(map)
    controller.current = active
    return () => {
      active.dispose()
      controller.current = null
    }
  }, [map])
  useLayoutEffect(() => {
    controller.current?.update(frame, settings, light, beforeId)
  }, [map, frame, settings, light, beforeId])
}
