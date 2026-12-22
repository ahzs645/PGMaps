import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { Download, Layers3, Map as MapIcon } from 'lucide-react'
import { formatPosterCoordinates, LAYER_STACK_MODES, type PosterRouteStyle } from '@pgmaps/geo-toolkit/poster'
import type { PosterCity } from '@pgmaps/poster-studio/cities'
import { renderClip } from '@pgmaps/poster-studio/clip'
import type { ClipRequest } from '@pgmaps/poster-studio/JourneyPanel'
import { loadJourneys, MAX_VISIBLE_JOURNEYS, type Journey } from '@pgmaps/poster-studio/journeys'
import { LayerStage, STACK_DEFAULTS, type StackView } from '@pgmaps/poster-studio/LayerStage'
import type { MarkSettings, PinSettings } from '@pgmaps/poster-studio/marks'
import { renderHdPack, renderLayersPack } from '@pgmaps/poster-studio/packs'
import {
  canvasBlob,
  centreSquare,
  renderPoster,
  renderSlice,
  renderStackPoster,
  type StackPosterSettings,
} from '@pgmaps/poster-studio/posterExport'
import { PosterPreview } from '@pgmaps/poster-studio/PosterPreview'
import { buildPosterStyle, POSTER_SLICES, type PosterSlice } from '@pgmaps/poster-studio/posterStyle'
import { loadSavedMaps, sharedState, shareUrl, storeSavedMaps, type SavedMap } from '@pgmaps/poster-studio/savedMaps'
import { defaultSky, resolveSky, type SkySettings } from '@pgmaps/poster-studio/SkyPanel'
import { posterTheme } from '@pgmaps/poster-studio/themes'
import '@pgmaps/poster-studio/poster.css'
import { DevLibraryBackLink } from '@/components/dev/PageBackLink'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { Notification } from '@/components/ui/notification'
import { TabBar } from '@/components/ui/tab-bar'
import { ToolSection } from '@/components/ui/tool-section'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { downloadBlob } from '@/lib/download'
import { keepStoragePersistent } from '@/lib/offline/persistentStorage'
import { ExportPanel } from './dev-poster/ExportPanel'
import { JourneyControls, type Replay } from './dev-poster/JourneyControls'
import {
  BUILDINGS_ZOOM,
  DEFAULT_SETTINGS,
  PLACES,
  posterCredit,
  posterPaint,
  posterPreset,
  posterWords,
  slug,
  startingSettings,
  surpriseCity,
  type PosterSettings,
  type SharedPoster,
} from './dev-poster/settings'
import { LayersPanel, LayoutPanel, TitlePanel } from './dev-poster/SheetPanels'
import { SkyControls } from './dev-poster/SkyControls'
import { StylePanel } from './dev-poster/StylePanel'
import './dev-poster/poster-page.css'

type View = 'poster' | 'layers'
type Status = { tone: 'loading' | 'success' | 'warning' | 'error'; title: string }

const VIEWS = [
  { value: 'poster' as const, label: 'Poster', icon: MapIcon },
  { value: 'layers' as const, label: 'Six layers', icon: Layers3 },
]
const STYLE_WAIT_MS = 15_000
const LAYER_IMAGE_WIDTH = 1400
const THUMBNAIL_WIDTH = 240
// Under this the sheet's smallest print meets the words above it on screen; files are always wider.
const SMALL_SHEET_WIDTH = 420

/** Every tile in view drawn, or as many as came in time. */
async function mapSettled(map: MapLibreMap) {
  if (map.isStyleLoaded() && map.areTilesLoaded()) return
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, STYLE_WAIT_MS)
    void map.once('idle', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

const cityOf = (id: string, custom: PosterCity | null) =>
  (custom?.id === id ? custom : null) ?? PLACES.find((entry) => entry.id === id) ?? PLACES[0]

/** The place at its own framing, for this street detail. */
const framingOf = (city: PosterCity, detail: number) => ({ center: city.center, zoom: city.zoom + detail })

export default function DevPoster() {
  useDocumentTitle('City poster · PGMaps')
  const [shared] = useState(() => sharedState<SharedPoster>())
  const [settings, setSettings] = useState(() => startingSettings(window.location.search, shared))
  const update = useCallback(
    (patch: Partial<PosterSettings>) => setSettings((current) => ({ ...current, ...patch })),
    [],
  )
  const [customCity, setCustomCity] = useState<PosterCity | null>(shared?.city ?? null)
  const city = cityOf(settings.cityId, customCity)
  const theme = posterTheme(settings.themeId)
  const preset = posterPreset(settings)

  const [shown, setShown] = useState<View>('poster')
  const layers = shown === 'layers'
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 })
  const [view, setView] = useState(() => shared?.view ?? framingOf(city, settings.detail))
  const [startView] = useState(view)
  const onMoveEnd = useCallback((center: [number, number], zoom: number) => setView({ center, zoom }), [])

  const [pin, setPin] = useState<PinSettings | null>(shared?.pin ?? null)
  const [journeys, setJourneys] = useState<Journey[]>([])
  const [routeStyle, setRouteStyle] = useState<PosterRouteStyle>('solid')
  const [routeWidth, setRouteWidth] = useState(3)
  const [replay, setReplay] = useState<Replay | null>(null)
  const [sky, setSky] = useState<SkySettings>(() => shared?.sky ?? defaultSky(city.timeZone))
  const updateSky = useCallback((patch: Partial<SkySettings>) => setSky((current) => ({ ...current, ...patch })), [])
  useEffect(() => {
    loadJourneys().then(
      (saved) => {
        let count = 0
        setJourneys(
          saved.map((journey) => ({ ...journey, visible: journey.visible && count++ < MAX_VISIBLE_JOURNEYS })),
        )
      },
      // No storage in this browser (a private window): routes last for the visit.
      () => undefined,
    )
  }, [])

  const { placeLabels, roadLabels, poiLabels, relief, buildings3d } = settings
  const style = useMemo(
    () => buildPosterStyle({ source: city.source, theme, placeLabels, roadLabels, poiLabels, relief, buildings3d }),
    [city.source, theme, placeLabels, roadLabels, poiLabels, relief, buildings3d],
  )
  const coordinates = formatPosterCoordinates(view.center[1], view.center[0])
  const paint = useMemo(() => posterPaint(settings, theme, city, coordinates), [settings, theme, city, coordinates])
  // The caption under a small sheet already carries the credit, so only the reader's own signature stays on it.
  const smallSheet = mapSize.width / 2 ** settings.detail < SMALL_SHEET_WIDTH
  const previewPaint = useMemo(
    () => (smallSheet ? { ...paint, content: { ...paint.content, signature: settings.signature.trim() } } : paint),
    [smallSheet, paint, settings.signature],
  )
  const resolved = useMemo(() => resolveSky(sky, view.center, city.timeZone), [sky, view.center, city.timeZone])
  const visibleJourneys = useMemo(() => journeys.filter((journey) => journey.visible), [journeys])
  const marks = useMemo<MarkSettings>(
    () => ({
      pin,
      journeys: visibleJourneys,
      routeStyle,
      routeWidth,
      replay,
      sun: sky.light ? resolved.sun : null,
      lightStrength: sky.lightStrength,
      weather: resolved.weather,
      weatherStrength: sky.weatherStrength,
      paper: theme.paper,
    }),
    [pin, visibleJourneys, routeStyle, routeWidth, replay, sky, resolved, theme.paper],
  )

  // Tilt and rotation follow the sliders, and the sliders follow the map's own gestures.
  useEffect(() => {
    if (!map) return
    if (Math.abs(map.getPitch() - settings.pitch) > 0.5 || Math.abs(map.getBearing() - settings.bearing) > 0.5)
      map.jumpTo({ pitch: settings.pitch, bearing: settings.bearing })
  }, [map, settings.pitch, settings.bearing])
  useEffect(() => {
    if (!map) return
    const sync = () => update({ pitch: Math.round(map.getPitch()), bearing: Math.round(map.getBearing()) })
    map.on('pitchend', sync)
    map.on('rotateend', sync)
    return () => {
      map.off('pitchend', sync)
      map.off('rotateend', sync)
    }
  }, [map, update])

  const goToCity = (next: PosterCity, bounds?: [number, number, number, number]) => {
    if (!PLACES.some((entry) => entry.id === next.id)) setCustomCity(next)
    // The words belong to the place they were typed for.
    update({ cityId: next.id, title: '', subtitle: '' })
    setSky((current) => ({ ...current, ...defaultSky(next.timeZone), light: current.light, weather: current.weather }))
    if (!map) return
    if (bounds)
      map.fitBounds(bounds, {
        duration: 0,
        maxZoom: 13 + settings.detail,
        padding: map.getContainer().clientWidth * 0.04,
      })
    else map.jumpTo(framingOf(next, settings.detail))
  }

  // The six layers: each drawn alone from the same map, whenever the view opens or what it shows changes.
  const [stack, setStack] = useState<StackView>(STACK_DEFAULTS)
  const [visible, setVisible] = useState(() => new Set(POSTER_SLICES.map((slice) => slice.id)))
  const [highlight, setHighlight] = useState<PosterSlice['id'] | null>(null)
  const [stackLabels, setStackLabels] = useState(true)
  const [images, setImages] = useState<Partial<Record<PosterSlice['id'], string>>>({})
  const [layerStatus, setLayerStatus] = useState<string | null>(null)
  useEffect(() => {
    if (!layers || !map || mapSize.width < 2) return
    const controller = new AbortController()
    const draw = async () => {
      setLayerStatus('Preparing the layers…')
      await mapSettled(map)
      const scale = Math.min(2, LAYER_IMAGE_WIDTH / mapSize.width)
      for (const [index, slice] of POSTER_SLICES.entries()) {
        if (controller.signal.aborted) return
        setLayerStatus(`Drawing layer ${index + 1} of ${POSTER_SLICES.length}: ${slice.title}`)
        const canvas = await renderSlice(
          map,
          slice.id,
          Math.round(mapSize.width * scale),
          Math.round(mapSize.height * scale),
          mapSize.width,
          controller.signal,
        )
        const blob = await canvasBlob(stack.shape === 'circle' ? centreSquare(canvas) : canvas)
        if (controller.signal.aborted) return
        const url = URL.createObjectURL(blob)
        // The old picture stays until this one takes its place.
        setImages((current) => ({ ...current, [slice.id]: url }))
      }
      setLayerStatus(null)
    }
    draw().catch((error: unknown) => {
      if (!controller.signal.aborted)
        setLayerStatus(error instanceof Error ? error.message : 'The layers could not be drawn.')
    })
    return () => controller.abort()
  }, [layers, map, style, view, mapSize, stack.shape])
  // A replaced picture is let go once the page no longer shows it.
  const held = useRef(images)
  useEffect(() => {
    for (const [id, url] of Object.entries(held.current))
      if (images[id as PosterSlice['id']] !== url) URL.revokeObjectURL(url)
    held.current = images
  }, [images])
  useEffect(() => () => Object.values(held.current).forEach((url) => URL.revokeObjectURL(url)), [])

  // One export at a time; its progress and its end are one notice.
  const [status, setStatus] = useState<Status | null>(null)
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [])
  const busy = status?.tone === 'loading'
  const ready = !!map && mapSize.width >= 2 && !busy
  const progress = (title: string) => setStatus({ tone: 'loading', title })
  const run = async (job: (map: MapLibreMap, signal: AbortSignal) => Promise<Status>) => {
    if (!map || running.current) return
    const controller = new AbortController()
    running.current = controller
    progress('Preparing…')
    try {
      const done = await job(map, controller.signal)
      if (!controller.signal.aborted) setStatus(done)
    } catch (error) {
      if (!controller.signal.aborted)
        setStatus({ tone: 'error', title: error instanceof Error ? error.message : 'The export failed.' })
    } finally {
      running.current = null
    }
  }

  const baseName = `${slug(city.name)}-${theme.id}`
  const slices = POSTER_SLICES.filter((slice) => visible.has(slice.id))
  const stackPoster: StackPosterSettings = {
    ...stack,
    ...posterWords(settings, city),
    coordinates: settings.showCoordinates ? coordinates : '',
    slices,
    theme,
    font: settings.font,
    labels: stackLabels,
  }
  const renderOptions = {
    grain: theme.grain ?? 0,
    previewMapWidth: mapSize.width,
    previewFrameWidth: mapSize.width / 2 ** settings.detail,
    marks,
    bearing: settings.bearing,
  }
  const needLayers = () => {
    if (!slices.length) throw new Error('Choose at least one layer.')
  }

  const exportPng = () =>
    run(async (map, signal) => {
      let complete = true
      let canvas: HTMLCanvasElement
      if (layers) {
        needLayers()
        canvas = await renderStackPoster(
          map,
          preset,
          stackPoster,
          mapSize.width,
          mapSize.height,
          (done, total) => progress(done < total ? `Drawing layer ${done + 1} of ${total}…` : 'Putting them together…'),
          signal,
        )
      } else {
        progress(`Drawing ${preset.width} × ${preset.height} px…`)
        const drawn = await renderPoster(map, preset, paint, { ...renderOptions, signal })
        canvas = drawn.canvas
        complete = drawn.complete
      }
      const filename = `${baseName}-${layers ? `layers-${stack.mode}-` : ''}${preset.id}.png`
      const blob = await canvasBlob(canvas)
      signal.throwIfAborted()
      downloadBlob(blob, filename)
      return complete
        ? { tone: 'success', title: `Saved ${filename}` }
        : { tone: 'warning', title: `Saved ${filename}, but some map tiles did not arrive in time. Export it again.` }
    })

  const exportZip = () =>
    run(async (map, signal) => {
      const options = { baseName, credit: posterCredit(city), onProgress: progress, signal }
      let blob: Blob
      if (layers) {
        needLayers()
        blob = await renderLayersPack(map, preset, stackPoster, mapSize.width, mapSize.height, options)
      } else blob = await renderHdPack(map, preset.width / preset.height, paint, { ...renderOptions, ...options })
      signal.throwIfAborted()
      const filename = `${baseName}-${layers ? 'layers' : 'every-size'}.zip`
      downloadBlob(blob, filename)
      return { tone: 'success', title: `Saved ${filename}` }
    })

  const exportClip = (request: ClipRequest) =>
    run(async (map, signal) => {
      const { blob } = await renderClip(map, {
        ...renderOptions,
        ...request,
        posterRatio: preset.width / preset.height,
        paint,
        onProgress: (fraction) => progress(`Recording the clip: ${Math.round(fraction * 100)}%`),
        signal,
      })
      const route = journeys.find((journey) => journey.id === request.journeyId)?.name ?? 'route'
      const filename = `${baseName}-${slug(route)}-${request.shape}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`
      downloadBlob(blob, filename)
      return { tone: 'success', title: `Saved ${filename}` }
    })

  const design = (): SharedPoster => ({
    settings,
    view: map ? { center: map.getCenter().toArray() as [number, number], zoom: map.getZoom() } : view,
    ...(customCity?.id === settings.cityId ? { city: customCity } : {}),
    pin,
    sky,
  })

  const [saved, setSaved] = useState(() => loadSavedMaps<SharedPoster>())
  const savePoster = () =>
    run(async (map, signal) => {
      const size = { width: THUMBNAIL_WIDTH, height: Math.round((THUMBNAIL_WIDTH * preset.height) / preset.width) }
      const { canvas } = await renderPoster(map, size, paint, { ...renderOptions, grain: 0, signal })
      const entry: SavedMap<SharedPoster> = {
        id: `m-${Date.now().toString(36)}`,
        name: `${posterWords(settings, city).title || city.name} · ${theme.label}`,
        savedAt: Date.now(),
        thumbnail: canvas.toDataURL('image/jpeg', 0.85),
        state: design(),
      }
      const next = [entry, ...saved]
      setSaved(next)
      if (!storeSavedMaps(next))
        return { tone: 'warning', title: 'This browser is out of room: the poster is kept for this visit only.' }
      keepStoragePersistent()
      return { tone: 'success', title: 'Saved in this browser, under Size and export.' }
    })
  const openPoster = ({ state }: SavedMap<SharedPoster>) => {
    if (state.city) setCustomCity(state.city)
    setSettings({ ...DEFAULT_SETTINGS, ...state.settings })
    setPin(state.pin ?? null)
    if (state.sky) setSky(state.sky)
    if (state.view) map?.jumpTo(state.view)
  }
  const deletePoster = (id: string) => {
    const next = saved.filter((entry) => entry.id !== id)
    setSaved(next)
    storeSavedMaps(next)
  }

  const onScreen = [
    pin && 'Pin',
    journeys.length > 0 && `${visibleJourneys.length} of ${journeys.length} routes`,
  ].filter(Boolean)
  const weather = sky.weather === 'off' ? null : resolved.weather
  const sidebar = (
    <MapSidebarShell
      title="City poster"
      subtitle="Style a map and print it"
      back={<DevLibraryBackLink />}
      density="compact"
    >
      <ToolSection title="City and theme" summary={`${city.name} · ${theme.label}`} defaultOpen>
        <StylePanel
          settings={settings}
          update={update}
          city={city}
          customCity={customCity}
          onCity={goToCity}
          map={map}
          zoom={view.zoom}
        />
      </ToolSection>
      <ToolSection title="Words" summary={posterWords(settings, city).title || 'No title'}>
        <TitlePanel settings={settings} update={update} city={city} />
      </ToolSection>
      {layers ? (
        // Keyed: each opens or closes on its own, not as the other was left.
        <ToolSection
          key="layers"
          title="Layers"
          summary={`${LAYER_STACK_MODES.find((mode) => mode.id === stack.mode)?.label} · ${slices.length} of 6`}
          defaultOpen
        >
          <LayersPanel
            stack={stack}
            onStack={setStack}
            visible={visible}
            onVisible={setVisible}
            onHighlight={setHighlight}
            labels={stackLabels}
            onLabels={setStackLabels}
            onZoomToBuildings={
              map && city.source === 'openfreemap' && view.zoom < BUILDINGS_ZOOM
                ? () => map.jumpTo({ zoom: BUILDINGS_ZOOM + 0.5 })
                : undefined
            }
          />
        </ToolSection>
      ) : (
        <ToolSection key="layout" title="Layout and frame" summary={settings.layout.replace('-', ' ')}>
          <LayoutPanel settings={settings} update={update} onSurprise={() => goToCity(surpriseCity(city.id))} />
        </ToolSection>
      )}
      {/* Kept mounted in the layers view, so a recording goes on. */}
      <div className={layers ? 'hidden' : undefined}>
        <ToolSection title="Pin and routes" summary={onScreen.join(' · ') || 'None'}>
          <JourneyControls
            map={map}
            detail={settings.detail}
            center={view.center}
            pinColour={theme.dark ? theme.text : '#c8323c'}
            pin={pin}
            onPin={setPin}
            journeys={journeys}
            onJourneys={setJourneys}
            routeStyle={routeStyle}
            onRouteStyle={setRouteStyle}
            routeWidth={routeWidth}
            onRouteWidth={setRouteWidth}
            replay={replay}
            onReplay={setReplay}
            onClip={(request) => void exportClip(request)}
            busy={!ready}
          />
        </ToolSection>
        <ToolSection
          title="Sun, moon and weather"
          summary={[sky.light && 'Light', weather].filter(Boolean).join(' · ') || 'Off'}
        >
          <SkyControls
            sky={sky}
            onSky={updateSky}
            center={view.center}
            timeZone={city.timeZone}
            approximateZone={city.approximateZone}
            resolved={resolved}
          />
        </ToolSection>
      </div>
      <ToolSection title="Size and export" summary={`${preset.label} · ${preset.width} × ${preset.height}`}>
        <ExportPanel
          layers={layers}
          settings={settings}
          preset={preset}
          update={update}
          ready={ready}
          onZip={() => void exportZip()}
          shareLink={() => shareUrl(design())}
          onSave={() => void savePoster()}
          saved={saved}
          onOpen={openPoster}
          onDelete={deletePoster}
        />
      </ToolSection>
    </MapSidebarShell>
  )

  const attribution =
    city.source === 'openfreemap' ? (
      <>
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{' '}
        ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>
        {settings.relief ? ' · Terrain: Mapzen, AWS Open Data' : ''}
      </>
    ) : (
      'Willow Bay is made up, drawn in the browser'
    )

  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={340}
      mobileInitialSheetState="collapsed"
      mobilePeekTitle={`${city.name} · ${theme.label}`}
      mobilePeekSubtitle={`${preset.label} · ${preset.width} × ${preset.height}`}
    >
      <div className="poster-page absolute inset-0 flex flex-col bg-background">
        {/* On phones the navbar's floating title and search sit over the top of the pane. */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-background px-2 pb-1.5 pt-[4.25rem] md:pt-1.5">
          <TabBar<View> value={shown} onChange={setShown} idPrefix="poster" label="Poster views" options={VIEWS} />
          <Button type="button" size="field" disabled={!ready} onClick={() => void exportPng()}>
            <Download aria-hidden /> Download PNG
          </Button>
        </div>
        <div
          role="tabpanel"
          id={`poster-panel-${shown}`}
          aria-labelledby={`poster-tab-${shown}`}
          // The phone's collapsed sheet covers the foot of the pane.
          className="relative mb-24 min-h-0 flex-1 overflow-hidden md:mb-0"
        >
          <PosterPreview
            preset={preset}
            settings={previewPaint}
            grain={theme.grain ?? 0}
            mockup={layers ? 'unframed' : settings.mockup}
            style={style}
            center={startView.center}
            zoom={startView.zoom}
            detail={settings.detail}
            marks={marks}
            attribution={attribution}
            showWallpaperGuides={settings.category === 'wallpaper' && preset.width / preset.height < 0.6}
            hidden={layers}
            onMap={setMap}
            onMapSize={setMapSize}
            onMoveEnd={onMoveEnd}
          />
          {layers && (
            <>
              <LayerStage
                slices={slices}
                images={images}
                plateWidth={mapSize.width}
                plateHeight={mapSize.height}
                theme={theme}
                view={stack}
                onView={setStack}
                highlight={highlight}
                status={layerStatus}
              />
              <p className="poster-caption" style={{ color: theme.muted }}>
                <span className="poster-attribution">{attribution}</span>
              </p>
            </>
          )}
        </div>
      </div>
      {status && <Notification {...status} onDismiss={busy ? undefined : () => setStatus(null)} />}
    </MapSectionLayout>
  )
}
