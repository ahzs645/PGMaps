import { loadAtlasDetail } from '../atlasDetail'
import { loadGeography } from '../basemap'
import fraser from '../radar-volume/fraser.json'
import { radarPlaces } from '../radar-volume/replay'
import type { RadarVolume } from '../radar-volume/types'
import { annotate, probeLabel, type AnnotationOptions, type LegendCard, type Place } from './annotations'
import { regionalExtent, regionalGround } from './atlasGround'
import { stormLegend, type StormLegend } from './legend'
import { interiorPlaces, fraserPlaces, tampaPlaces, samePlace } from './places'
import { stormEffects } from './effects'
import { enterFlight, fly } from './flight'
import { clearTerrain, type TerrainSurface } from './terrainSurface'
import { terrainGeometry } from './profile'
import { atmosphericGround, hasRelief, loadRelief, localGround, paleGround } from './ground'
import { bindNavigation } from './navigation'
import { constrainCamera, DEFAULT_CAMERA, domainKm, projection, type Projection } from './projection'
import { drawSoftware } from './software'
import { DEFAULT_STORM_SETTINGS, type StormCameraHandle, type StormSettings } from './types'
import { displaySettings, isEstimated, pickEcho, summarize, verticalScale } from './volume'
import { createRenderer, type RenderInput } from './webgl'
import { drawWind } from './wind'

const IMAGERY = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export'

/** Ask for a geographic image, not a Web Mercator image stretched over geographic data. */
export function imageryUrl([west, south, east, north]: RadarVolume['bounds']) {
  if (east <= west || west < -180 || east > 180) return ''
  const ratio = (east - west) / (north - south)
  const width = Math.round(1024 * Math.min(1, ratio))
  const height = Math.round(1024 * Math.min(1, 1 / ratio))
  const query = new URLSearchParams({
    bbox: [west, south, east, north].join(','),
    bboxSR: '4326',
    imageSR: '4326',
    size: width + ',' + height,
    format: 'jpg',
    f: 'image',
  })
  return IMAGERY + '?' + query
}

function resize(canvas: HTMLCanvasElement, width: number, height: number, scale: number) {
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
}

export function mountScene(
  canvas: HTMLCanvasElement,
  announce: (value: string) => void,
  setFlight?: (active: boolean) => void,
  /** Called when the scale's wording or the room for the credits below it changes. */
  setLegend?: (legend: StormLegend | null, creditSpace: number) => void,
) {
  const context = canvas.getContext('2d', { alpha: false })!
  const abort = new AbortController()
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let buffer = document.createElement('canvas')
  let renderer: ReturnType<typeof createRenderer> | undefined
  let volume: RadarVolume | null = null
  let surface: TerrainSurface | undefined
  function setSurface() {
    surface = volume ? terrainGeometry(volume) : undefined
    camera = clearTerrain(camera, surface)
  }
  let settings: StormSettings = DEFAULT_STORM_SETTINGS
  let camera = DEFAULT_CAMERA
  let orbit = DEFAULT_CAMERA
  let p: Projection | null = null
  let overlay: AnnotationOptions | undefined
  // The picture on screen, which an unsettled export repeats with the scale drawn in.
  let shown: { volume: RadarVolume; settings: StormSettings; time: number } | undefined
  let card: LegendCard | undefined
  let bakeScale = true
  let announced = ''
  let selected: number | null = null
  let missTimer = 0
  let maximum: number | null = null
  let cloudy = false
  let effects: ReturnType<typeof stormEffects> | null = null
  let frame = 0
  let overlayTimer = 0
  let settle = 0
  let lastDraw = 0
  let interactive = true
  let playing = false
  let light = false
  let dirty = true
  let image: HTMLImageElement | null = null
  let relief: HTMLCanvasElement | null | undefined
  let basemap: ReturnType<typeof localGround> | undefined
  let borders: GeoJSON.Feature[] = []
  let atlas: ReturnType<typeof regionalGround> | null | undefined
  let pending: HTMLImageElement | null = null
  let failedImage = false
  let places: Place[] = []
  let oklahoma: Place[] = radarPlaces
  let fraserValley = fraserPlaces
  let interior = interiorPlaces
  let tampa = tampaPlaces
  let speed = 0.7

  /** Coalesce pointer changes. Redraw the settled camera at full quality. */
  function schedule(redraw = true) {
    if (abort.signal.aborted) return
    dirty ||= redraw
    // Cancel readiness immediately, before a capture can read the previous camera.
    if (redraw && canvas.dataset.volumeTime) canvas.dataset.volumeSettled = '0'
    if (!frame) frame = requestAnimationFrame(render)
  }
  function changed() {
    interactive = true
    schedule()
    clearTimeout(settle)
    if (playing || (settings.rotate && !camera.flight)) return
    settle = window.setTimeout(() => {
      interactive = false
      schedule()
    }, 220)
  }

  function imagery() {
    if (volume && hasRelief(volume) && relief === undefined) {
      relief = null
      void loadRelief(volume)
        .then((surface) => {
          relief = surface
          if (volume && hasRelief(volume)) {
            setSurface()
            schedule()
          }
        })
        .catch(() => {
          /* Natural Earth is still available. */
        })
    }
    const url = volume && settings.imagery ? imageryUrl(volume.bounds) : ''
    if (!url) failedImage = !!volume && settings.imagery
    if (url === (pending?.src ?? '')) return
    image = null
    if (pending) pending.removeAttribute('src')
    pending = null
    if (!url) return
    failedImage = false
    const next = new Image()
    pending = next
    next.crossOrigin = 'anonymous'
    next.onload = () => {
      if (pending !== next) return
      image = next
      schedule()
    }
    next.onerror = () => {
      if (pending !== next) return
      failedImage = true
      schedule(false)
    }
    next.src = url
  }

  // Request this optional detail once, after drawing the first regional
  // frame. Neither the initial view nor an export waits for this layer.
  function startAtlas() {
    if (atlas !== undefined || !volume || (settings.imagery && !failedImage) || !regionalExtent(volume)) return
    atlas = null
    void loadAtlasDetail(abort.signal)
      .then((detail) => {
        if (abort.signal.aborted) return
        atlas = regionalGround(detail)
        if (volume && !image && regionalExtent(volume)) schedule()
      })
      .catch(() => {
        /* Continue with the elevation tint or low-resolution map. */
      })
  }

  function renderBuffer(input: RenderInput) {
    const { width, height } = input.projection
    const budget = input.interactive ? 320000 * speed : Math.max(300000, 1200000 * speed)
    resize(buffer, width, height, Math.min(window.devicePixelRatio || 1, Math.sqrt(budget / (width * height))))
    try {
      if (renderer === undefined) renderer = createRenderer(buffer)
      if (renderer) {
        renderer.draw(input)
        canvas.dataset.renderer = 'webgl2'
        return
      }
    } catch {
      // Driver or context loss. Use a fresh 2D surface and retain camera, data and controls.
      renderer?.dispose()
      renderer = null
      buffer = document.createElement('canvas')
    }
    resize(buffer, width, height, Math.min(1, Math.sqrt((input.interactive ? 45000 : 210000) / (width * height))))
    drawSoftware(buffer, input)
    canvas.dataset.renderer = 'software'
  }

  function drawOverlay(
    target: CanvasRenderingContext2D,
    view: Projection,
    source: RadarVolume,
    options: AnnotationOptions,
    time: number,
    look = settings,
  ) {
    const reduce = reducedMotion.matches
    let animating = false
    if (look.rain || look.lightning) {
      const current = source === volume && look === settings
      const draw = (current && effects) || stormEffects(source, look.threshold)
      if (current) effects = draw
      animating = draw(target, view, look, reduce ? 0 : time, !!options.light) && !reduce
    }
    const flowing = look.wind && !reduce && drawWind(target, view, source, look, time, !!options.light)
    const creditSpace = annotate(target, view, source, look, options)
    return { animating: flowing || animating, creditSpace }
  }

  function render(time: number) {
    frame = 0
    clearTimeout(overlayTimer)
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!volume || !width || !height) return
    const rotating = settings.rotate && !camera.flight
    if (rotating) {
      const seconds = Math.min(100, time - lastDraw) / 1000
      camera = constrainCamera({ ...camera, yaw: camera.yaw + seconds * 9 })
      dirty = true
    }
    lastDraw = time
    const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4_000_000 / (width * height)))
    resize(canvas, width, height, scale)
    context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
    p = projection(domainKm(volume, verticalScale(volume, settings.exaggeration)), camera, width, height)
    const spacing = Math.max(p.size[0], p.size[1]) / 11
    const gridKm = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((value) => value >= spacing) ?? 2000
    const quick = interactive || rotating
    const localRelief = hasRelief(volume) ? (relief ?? null) : null
    const detailed = !image && atlas ? atlas(volume, localRelief, borders, light) : null
    const tint = volume.atmosphere || volume.terrain ? atmosphericGround(volume) : localRelief
    const ground = image ?? detailed ?? (tint && light ? paleGround(tint) : tint)
    const start = performance.now()
    if (dirty)
      renderBuffer({
        volume,
        settings,
        projection: p,
        image: ground ?? basemap?.(volume, light) ?? null,
        terrain: surface,
        gridKm,
        interactive: quick,
        light,
      })
    context.drawImage(buffer, 0, 0, width, height)
    if (dirty && quick) {
      // Reduce working resolution on software GL and energy-constrained devices.
      const elapsed = performance.now() - start
      speed = elapsed > 80 ? Math.max(0.14, speed * 0.45) : elapsed < 16 ? Math.min(1, speed * 1.2) : speed
    }
    dirty = false
    const credits = image
      ? '© Esri, Vantor, Earthstar Geographics, GIS User Community'
      : failedImage
        ? 'Imagery unavailable'
        : settings.imagery
          ? 'Loading imagery…'
          : ''
    const missingRates = isEstimated(volume) && volume.estimate.missingRates === volume.width * volume.height
    const message = volume.satellite
      ? maximum == null
        ? 'No cloud-top retrievals in this scan'
        : maximum < settings.minimumTopKm
          ? 'No cloud tops at or above ' + settings.minimumTopKm + ' km'
          : ''
      : volume.atmosphere
        ? maximum === null || maximum < settings.humidityThreshold
          ? 'No humidity values at or above ' + settings.humidityThreshold + '%'
          : ''
        : missingRates && settings.style === 'reflectivity'
          ? 'No precipitation rates in this step'
          : (maximum === null || maximum < settings.threshold) && !(cloudy && settings.style === 'cloud')
            ? 'No echoes at or above ' + settings.threshold + ' dBZ'
            : ''
    const local =
      surface && volume.terrain
        ? 'NOAA ETOPO 2022'
        : surface
          ? volume.atmosphere
            ? volume.site === 'GFS'
              ? 'NOAA GFS terrain'
              : 'ECCC HRDPS terrain'
            : 'USGS 3DEP terrain'
          : ''
    const natural = detailed || (!ground && basemap) ? 'Natural Earth' : ''
    const labels =
      volume.site === 'HRDPS' && volume.atmosphere
        ? interior
        : volume.site === 'MRMS'
          ? fraserValley
          : volume.site === 'KTBW'
            ? tampa
            : volume.site === 'KTLX'
              ? oklahoma
              : places
    const names =
      settings.places &&
      (labels === fraserValley
        ? 'NRCan CGNDB, US Census, USGS'
        : labels === interior
          ? 'NRCan CGNDB'
          : labels === tampa
            ? 'US Census 2024'
            : '')
    const attribution = [local, natural, credits, names, volume.site === 'MRMS' && fraser.credit]
      .filter(Boolean)
      .join(' · ')
    const legend = stormLegend(volume, settings, p, gridKm)
    overlay = { places: labels, selected, gridKm, message, attribution, light, legend }
    shown = { volume, settings, time }
    // Off the page's legend until it has been measured, so the scale never flashes on the picture.
    const covered = bakeScale ? undefined : (card ?? { right: 0, top: height })
    const { animating, creditSpace } = drawOverlay(context, p, volume, { ...overlay, card: covered }, time)
    const key = creditSpace + JSON.stringify(legend)
    if (key !== announced) {
      announced = key
      setLegend?.(legend, creditSpace)
    }
    canvas.dataset.terrain = surface ? 'elevated' : 'flat'
    canvas.dataset.volumeTime = volume.time
    canvas.dataset.volumeSettled = quick ? '0' : '1'
    startAtlas()
    if (rotating) schedule(false)
    else if (animating) overlayTimer = window.setTimeout(() => schedule(false), 42)
  }

  function clear() {
    const hadProbe = selected !== null || missTimer !== 0
    clearTimeout(missTimer)
    missTimer = 0
    selected = null
    announce('')
    if (hadProbe) schedule(false)
    return hadProbe
  }
  const handle: StormCameraHandle = {
    getCamera: () => constrainCamera(camera),
    setCamera: (next) => {
      if (!!next.flight !== !!camera.flight) {
        if (next.flight) orbit = camera
        setFlight?.(!!next.flight)
        clear()
      }
      camera = clearTerrain(constrainCamera(next), surface)
      changed()
    },
  }
  function toggleFlight() {
    if (camera.flight) handle.setCamera(orbit)
    else if (volume) handle.setCamera(enterFlight(volume, settings))
  }
  function moveEye(forward: number, right: number, climb: number) {
    if (camera.flight && volume) handle.setCamera(fly(camera, domainKm(volume, 1), forward, right, climb))
  }
  const unbind = bindNavigation(
    canvas,
    handle,
    (x, y) => {
      if (!volume || !p) return
      selected = pickEcho(volume, settings, p, x, y, surface)
      clearTimeout(missTimer)
      missTimer = selected === null ? window.setTimeout(clear, 1800) : 0
      announce(
        selected === null
          ? volume.satellite
            ? 'No cloud top at this position.'
            : volume.atmosphere
              ? 'No humidity above the selected threshold here.'
              : 'No echo at this position.'
          : probeLabel(volume, selected, settings).join(', '),
      )
      schedule(false)
    },
    clear,
    toggleFlight,
    moveEye,
  )
  const resizeObserver = new ResizeObserver(changed)
  resizeObserver.observe(canvas)
  reducedMotion.addEventListener('change', () => schedule(false), { signal: abort.signal })
  void loadGeography(abort.signal)
    .then(({ land, lines, places: points }) => {
      if (abort.signal.aborted) return
      const towns = [...points]
        .sort((a, b) => a.properties.rank - b.properties.rank)
        .map(({ geometry, properties }) => ({
          longitude: geometry.coordinates[0],
          latitude: geometry.coordinates[1],
          name: properties.name,
        }))
      places = towns
      const regional = (local: Place[]) => [
        ...local,
        ...towns.filter((town) => !local.some((place) => samePlace(place, town))),
      ]
      oklahoma = regional(radarPlaces)
      fraserValley = regional(fraserPlaces)
      tampa = regional(tampaPlaces)
      interior = regional(interiorPlaces)
      borders = lines
      basemap = localGround(land, lines)
      schedule(!image)
    })
    .catch(() => {
      /* Keep the replay labels if the optional base context is unavailable. */
    })

  return {
    ...handle,
    /** Where the page's legend covers the picture. With `bake` the scale is drawn into the picture instead. */
    setCard(next: LegendCard | null, bake: boolean) {
      if (bake === bakeScale && next?.right === card?.right && next?.top === card?.top) return
      card = next ?? undefined
      bakeScale = bake
      schedule(false)
    },
    drawForExport(target: CanvasRenderingContext2D, phaseMs?: number) {
      if (abort.signal.aborted || !p || !overlay || !shown) return false
      // Reuse the retained ray march. Drawing directly into the compositor
      // leaves the on-screen wind, camera, animation clock and timers alone.
      const live = phaseMs === undefined
      if (
        !live &&
        (dirty ||
          !volume ||
          canvas.dataset.volumeSettled !== '1' ||
          canvas.dataset.volumeTime !== volume.time ||
          !Number.isFinite(phaseMs) ||
          phaseMs < 0)
      )
        return false
      target.save()
      try {
        // A portrait or wide export can leave bars outside the viewport.
        target.beginPath()
        target.rect(0, 0, p.width, p.height)
        target.clip()
        target.drawImage(buffer, 0, 0, p.width, p.height)
        drawOverlay(target, p, shown.volume, overlay, phaseMs ?? shown.time, shown.settings)
        return true
      } finally {
        target.restore()
      }
    },
    clearProbe: clear,
    toggleFlight,
    moveEye,
    update(next: RadarVolume | null, rawSettings: StormSettings, playback = false, lightPage = false) {
      playing = playback
      light = lightPage
      const options = displaySettings(next, rawSettings)
      if (
        volume !== next ||
        settings.threshold !== options.threshold ||
        settings.minimumTopKm !== options.minimumTopKm ||
        settings.section !== options.section ||
        settings.cut !== options.cut
      ) {
        clear()
        effects = null
      }
      if (volume !== next) {
        delete canvas.dataset.volumeTime
        delete canvas.dataset.volumeSettled
        const summary = next ? summarize(next) : null
        maximum = summary?.tops?.maximum ?? summary?.maximum ?? null
        cloudy = !!next && isEstimated(next) && next.estimate.cloud.some((value) => value > 5)
      }
      volume = next
      setSurface()
      settings = options
      if (!volume) {
        shown = undefined
        announced = ''
        setLegend?.(null, 0)
        context.resetTransform()
        context.fillStyle = light ? '#dfe9f1' : '#0a111b'
        context.fillRect(0, 0, canvas.width, canvas.height)
        return
      }
      imagery()
      changed()
    },
    dispose() {
      abort.abort()
      resizeObserver.disconnect()
      unbind()
      clearTimeout(settle)
      clearTimeout(missTimer)
      clearTimeout(overlayTimer)
      cancelAnimationFrame(frame)
      if (pending) pending.removeAttribute('src')
      pending = null
      renderer?.dispose()
    },
  }
}
