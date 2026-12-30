import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { Map as MapLibre } from 'maplibre-gl'
import { useReplayAssistant } from './dev-weather-studio/assistant'
import { Header, Help, PresentTools, SceneCaption, Sidebar, sourceLines } from './dev-weather-studio/Chrome'
import type { SavedScene } from './dev-weather-studio/saved'
import { sceneCredits } from './dev-weather-studio/credits'
import { ProfilePrompt } from './dev-weather-studio/VolumeDownloads'
import { StudioPanels } from './dev-weather-studio/StudioPanels'
import { StudioMap, flyTo, showArea, visibleBounds } from './dev-weather-studio/StudioMap'
import { Timeline } from './dev-weather-studio/Timeline'
import { type WeatherPoint } from './dev-weather-studio/inspector'
import { MILTON_CLOUD_TIMES } from './dev-weather-studio/imagery/cloudReplay'
import { usePictureLight } from './dev-weather-studio/picture'
import { usePresentation } from './dev-weather-studio/presentation'
import { type RadarSelection } from './dev-weather-studio/radar-volume'
import { StormScene, type StormCamera, type StormCameraHandle } from './dev-weather-studio/storm'
import { DEFAULT_CAMERA } from './dev-weather-studio/storm/projection'
import {
  hasForecast,
  isGoes,
  type VolumeSource,
  cameras,
  pacific,
  preset,
  readScene,
  stormDomain,
  type Camera,
  type Clock,
  type Panel,
  type Scene,
  type StudioState,
  type View,
} from './dev-weather-studio/studio'
import { timeLabel, type TimeZone } from './dev-weather-studio/time'
import { useStudioLayers } from './dev-weather-studio/useStudioLayers'
import './dev-weather-studio/studio.css'

const CityView = lazy(() => import('./dev-weather-studio/city/CityView'))
// Retain the previous map or volume controls without requesting its data during a city session.
const suspended: StudioState = { ...preset('quakes'), hazards: [] }
function radarCamera(radar: RadarSelection) {
  return radar.site === 'MRMS' ? cameras.fraser : radar.site === 'KTBW' ? cameras['milton-radar'] : cameras.storm
}
const compact = () => window.matchMedia('(max-width: 839px)').matches

export default function DevWeatherStudio() {
  const location = useLocation()
  const navigate = useNavigate()
  const city = new URLSearchParams(location.search).get('scene') === 'city'
  const [scene, setScene] = useState(() => readScene(location.search))
  const [state, setState] = useState(() => preset(scene))
  const [camera, setCamera] = useState<Camera>(scene === 'storm' ? pacific : cameras[scene])
  const pendingCamera = useRef<Camera | null>(null)
  const [map, setMap] = useState<MapLibre | null>(null)
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const [playing, setPlaying] = useState(false)
  const [zone, setZone] = useState<TimeZone>('utc')
  const [open, setOpen] = useState(() => !compact())
  const [help, setHelp] = useState(false)
  const [presenting, setPresent] = useState(false)
  const presented = useRef(false)
  useEffect(() => {
    if (!root || presented.current === presenting) return
    presented.current = presenting
    const target = presenting ? '.ws-present-tools button' : '.ws-header-actions [aria-label="Present"]'
    root.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
  }, [presenting, root])
  const previousMapPanel = useRef<Panel>('forecast')
  const stormCanvasRef = useRef<HTMLCanvasElement>(null)
  const [stormStart, setStormStart] = useState<{ domain: string; camera: StormCamera } | null>(null)
  const domain = stormDomain(state)
  // Only reposition on a scene or domain change. The renderer owns the
  // in-progress camera during playback, orbit, flight and tours.
  const initialCamera = useMemo(
    () => ({ ...(stormStart?.domain === domain ? stormStart.camera : DEFAULT_CAMERA) }),
    [domain, stormStart],
  )
  const stormCameraRef = useRef<StormCameraHandle>(null)
  const { view, panel } = state
  const showMap = view === 'map'
  const onSelectEarthquake = useCallback(() => {
    setState((current) => ({ ...current, panel: 'hazards' }))
    setOpen(true)
  }, [])
  const layers = useStudioLayers(city ? suspended : state, city ? null : map, onSelectEarthquake, update)
  const { shownTime, model, clock, times, index, volume, run } = layers
  // The explicit load button unmounts as the requested scene becomes
  // navigable. Keep keyboard users in the scene unless they moved elsewhere.
  const profileReady = layers.singleProfile && !!volume?.atmosphere
  const recentTopsReady = !!layers.recentTops.data
  useEffect(() => {
    if ((profileReady || recentTopsReady) && document.activeElement === document.body)
      stormCanvasRef.current?.focus({ preventScroll: true })
  }, [profileReady, recentTopsReady])
  const sources = city ? [] : sourceLines(state, layers, zone)
  const attribution = city ? '' : sceneCredits(state, layers)
  const replay = { scene, state, layers, playing, seek, setPlaying }
  const light = usePictureLight()
  const presentation = usePresentation({
    light,
    replay,
    map: showMap ? map : null,
    mode: view,
    stormCanvasRef,
    stormCameraRef,
    title: layers.title,
    presenting,
    onPresent: () => setPresent(true),
    volumeTime: volume?.time ?? null,
    legend: layers.legend,
    secondaryLegend: layers.secondaryLegend,
    legendUrl: layers.visibleImage?.legendUrl,
    timeLabel:
      shownTime != null
        ? timeLabel(shownTime, zone, layers.daily)
        : layers.archiveBadge
          ? 'See source dates'
          : 'Latest available',
    attribution,
  })
  useReplayAssistant(
    {
      ...replay,
      changeScene,
      update,
      locked: presenting || help || presentation.exporting || presentation.hasEdits,
    },
    !city,
  )
  useEffect(() => {
    const oldTitle = document.title
    document.title = 'Weather Studio · PGMaps'
    return () => {
      document.title = oldTitle
    }
  }, [])

  function update(patch: Partial<StudioState>) {
    if (view === 'storm' && stormDomain({ ...state, ...patch }) !== domain) presentation.stopTour()
    if (patch.clock || patch.request || patch.radar || patch.volumeSource || patch.view || patch.times)
      setPlaying(false)
    setState((current) => ({ ...current, ...patch }))
  }
  function seek(next: number) {
    if (times[next] == null) return
    setState((current) => ({ ...current, times: { ...current.times, [clock]: times[next] } }))
  }
  // Presets can change while the map is hidden behind the 3D scene. MapLibre
  // fits a hidden canvas as 400 × 300, so consume a pending fit only after
  // the actual viewport is available. A plain round trip preserves manual pans.
  useEffect(() => {
    if (!map || !showMap || city || !pendingCamera.current) return
    map.resize()
    flyTo(map, pendingCamera.current)
    pendingCamera.current = null
  }, [map, showMap, camera, city])
  function aim(target: Camera) {
    pendingCamera.current = target
    setCamera({ ...target })
  }
  function changeScene(next: Scene) {
    presentation.resetScene()
    const nextState = preset(next)
    setStormStart({ domain: stormDomain(nextState), camera: DEFAULT_CAMERA })
    previousMapPanel.current = 'forecast'
    setScene(next)
    setState(nextState)
    setPlaying(false)
    setOpen(!compact())
    aim(next === 'storm' ? pacific : cameras[next])
    navigate({ search: next === 'cyclone' ? '' : '?scene=' + next }, { replace: true })
  }
  function snapshot(): SavedScene {
    const [lng, lat] = map?.getCenter().wrap().toArray() ?? camera.center
    const position: Camera =
      map && !pendingCamera.current
        ? { center: [lng, lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() }
        : camera
    const times = layers.time == null ? state.times : { ...state.times, [clock]: layers.time }
    return {
      name: layers.title,
      scene,
      camera: position,
      stormCamera: stormCameraRef.current?.getCamera(),
      state: { ...state, times },
    }
  }
  function restoreScene(saved: SavedScene) {
    presentation.resetScene()
    previousMapPanel.current = saved.state.view === 'map' ? saved.state.panel : 'forecast'
    setStormStart({ domain: stormDomain(saved.state), camera: saved.stormCamera ?? DEFAULT_CAMERA })
    setScene(saved.scene)
    setState(saved.state)
    setPlaying(false)
    setOpen(!compact())
    aim(saved.camera)
    navigate({ search: saved.scene === 'cyclone' ? '' : '?scene=' + saved.scene }, { replace: true })
  }
  function openPanel(panel: Panel) {
    update({ panel })
    setOpen(true)
  }
  const closePanel = useCallback(() => {
    if (root?.querySelector('.ws-side')?.contains(document.activeElement))
      root.querySelector<HTMLElement>('#studio-tab-' + panel)?.focus()
    setOpen(false)
  }, [panel, root])
  function selectClock(next: Clock) {
    update({
      clock: next,
      ...(next === 'forecast' && !hasForecast(state.fields) ? { fields: preset('cyclone').fields } : {}),
    })
    if (next === 'milton') aim(cameras.hurricane)
    if (next === 'forecast' && model.id === 'hrdps_replay' && clock !== 'forecast') aim(cameras.interior)
    if (next === 'forecast' && model.id === 'replay' && clock !== 'forecast') aim(pacific)
  }
  function switchView(next: View | 'city') {
    if (next === 'city') {
      if (city || presentation.recording || presentation.exporting) return
      presentation.stopTour()
      const saved = snapshot()
      // Cancelling a large grid in progress must not restart it on the way back.
      if (state.request.model === 'hrdps_native' && layers.forecast.loading) {
        update({ request: { ...state.request, downloadGrid: false } })
      }
      setCamera(saved.camera)
      if (saved.stormCamera) setStormStart({ domain, camera: saved.stormCamera })
      setPlaying(false)
      navigate({ search: '?scene=city' }, { replace: true })
      return
    }
    if (city) navigate({ search: scene === 'cyclone' ? '' : '?scene=' + scene }, { replace: true })
    if (next === view) return
    presentation.stopTour()
    if (presentation.recording) presentation.stopRecording()
    if (next === 'storm') previousMapPanel.current = state.panel
    else if (stormCameraRef.current) setStormStart({ domain, camera: stormCameraRef.current.getCamera() })
    const panel = next === 'storm' ? 'storm' : state.clock === 'volume' ? 'scans' : previousMapPanel.current
    if (next === 'storm' && map) {
      const { west, south, east, north } = visibleBounds(map)
      const satelliteBounds: StudioState['satelliteBounds'] = [west, south, Math.min(east, west + 359.9), north]
      update({ view: next, panel, satelliteBounds, ...(isGoes(state.clock) ? { volumeSource: state.clock } : {}) })
    } else update({ view: next, panel })
    setOpen(!compact())
  }
  function setRadar(radar: RadarSelection) {
    update({
      radar,
      velocity: radar.site !== 'MRMS' && state.velocity,
      times: { ...state.times, volume: undefined },
      volumeSource: 'radar',
      ...(showMap ? { clock: 'volume' } : {}),
    })
    if (showMap || state.clock === 'volume') {
      const scan = radar.volumes?.[radar.times.length - 1]
      if (scan) fitScan(scan.bounds)
      else aim(radarCamera(radar))
    }
  }
  function showVolume(volumeSource: VolumeSource) {
    if (showMap) switchView('storm')
    const paired = state.radar.kind === 'replay' && state.radar.site === 'KTBW' && index >= 0
    const syncTops = paired && volumeSource === 'milton-tops' && clock === 'volume'
    const syncRadar = paired && volumeSource === 'radar' && clock === 'milton-tops'
    update({
      volumeSource,
      ...(syncTops ? { times: { ...state.times, 'milton-tops': MILTON_CLOUD_TIMES[index] } } : {}),
      ...(syncRadar ? { times: { ...state.times, volume: Date.parse(state.radar.times[index]) } } : {}),
      panel: 'storm',
      ...(volumeSource === 'forecast' && layers.modelIndex >= 0 && run
        ? {
            times: { ...state.times, forecast: run.times[layers.modelIndex] },
          }
        : {}),
    })
  }

  function fitScan([west, south, east, north]: [number, number, number, number]) {
    const bounds = { west, south, east, north }
    aim({ center: [(west + east) / 2, (south + north) / 2], zoom: 8, bounds })
  }
  function showScan() {
    if (!showMap) switchView('map')
    update({ clock: 'volume', panel: 'scans', volumeSource: 'radar' })
    const scan = layers.radar.volume ?? state.radar.volumes?.[state.radar.times.length - 1]
    if (scan) fitScan(scan.bounds)
    else aim(radarCamera(state.radar))
  }
  function home() {
    if (clock === 'volume' && volume) fitScan(volume.bounds)
    else if (clock === 'milton') aim(cameras.hurricane)
    else if (clock === 'forecast' && model.id === 'replay') aim(pacific)
    else if (clock === 'cams') showArea(map, layers.cams.frame?.grid ?? state.request.bounds)
    else if (clock === 'forecast' && run) showArea(map, run.grid)
    else if (layers.primary?.bounds) {
      const [west, south, east, north] = layers.primary.bounds
      showArea(map, { west, south, east, north })
    } else aim(cameras[scene])
  }
  function setTerrain() {
    const terrain = !state.base.terrain
    update({ base: { ...state.base, terrain } })
    map?.easeTo({ pitch: terrain ? 55 : 0, duration: 600 })
  }
  const inspect = useCallback((point: WeatherPoint) => {
    setState((current) => ({ ...current, point, panel: 'point' }))
    setOpen(true)
  }, [])
  function search(point: WeatherPoint) {
    inspect(point)
    map?.easeTo({ center: [point.lng, point.lat], zoom: Math.max(5, map.getZoom()), duration: 500 })
  }

  useEffect(() => {
    if (city) return
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || help) return
      if (presenting) setPresent(false)
      else if (compact() || root?.querySelector('.ws-side')?.contains(document.activeElement)) closePanel()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [city, help, presenting, closePanel, root])

  if (city)
    return (
      <Suspense
        fallback={
          <div className="weather-studio">
            <span role="status" className="col-span-full self-center text-center">
              Loading 3D city…
            </span>
          </div>
        }
      >
        <CityView onView={switchView} point={state.point} />
      </Suspense>
    )
  const ratio = presenting ? presentation.aspectRatio : undefined
  return (
    <div ref={setRoot} className="weather-studio" data-panel={open} data-present={presenting} data-view={view}>
      {!presenting && (
        <Header
          view={view}
          onView={switchView}
          onOpenScenes={presentation.stopTour}
          onScene={changeScene}
          library={{ current: snapshot, restore: restoreScene }}
          onPresent={() => setPresent(true)}
          presentDisabled={layers.singleProfile && !volume}
          onInfo={() => setHelp(true)}
          onSearch={() => {
            openPanel('point')
            requestAnimationFrame(() =>
              root
                ?.querySelector<HTMLInputElement>(
                  '.ws-side input[type="search"], .ws-side input[data-map-search-input]',
                )
                ?.focus(),
            )
          }}
          recording={presentation.recording}
          container={root}
        />
      )}
      <Sidebar
        state={state}
        open={open}
        hidden={presenting}
        onPanel={(next) => {
          if (open && next === panel) closePanel()
          else openPanel(next)
        }}
        onClose={closePanel}
      >
        <StudioPanels
          active={open && !presenting}
          playing={playing}
          state={state}
          update={update}
          layers={layers}
          map={map}
          openPanel={openPanel}
          selectClock={selectClock}
          onSelect={search}
          showScan={showScan}
          setRadar={setRadar}
          setTerrain={setTerrain}
          showVolume={showVolume}
          home={home}
          presentation={presentation.controls}
        />
      </Sidebar>
      <div
        className="ws-workspace"
        onFocusCapture={(event) => {
          // A keyboard user moving out of the sheet must be able to see the focused control.
          if (open && !presenting && compact() && event.target.matches(':focus-visible')) setOpen(false)
        }}
      >
        <div className="ws-stage-area">
          <div
            className="ws-stage"
            style={
              ratio ? { width: 'min(100cqw, ' + 100 * ratio + 'cqh)', height: 'auto', aspectRatio: ratio } : undefined
            }
          >
            {(showMap || map) && (
              <div className="ws-map" hidden={!showMap}>
                <StudioMap
                  camera={camera}
                  base={state.base}
                  point={state.point}
                  avoidMarkers={!!state.airArchive || state.air || state.hazards.length > 0 || clock === 'volume'}
                  onReady={setMap}
                  onSelect={inspect}
                  onHome={home}
                  onTerrain={setTerrain}
                  onStorm={() =>
                    showVolume(
                      state.request.model === 'hrdps_replay' || state.request.model === 'gfs_native'
                        ? 'forecast'
                        : 'radar',
                    )
                  }
                  presenting={presenting}
                  visible={showMap}
                  legend={layers.legend}
                  imagery={layers.visibleImage}
                  frame={layers.marine.frame ?? layers.frame}
                  volume={layers.radar.volume}
                  velocity={layers.velocity}
                  smoke={state.cams ? layers.cams.frame : null}
                  fields={layers.visibleFields}
                  secondaryLegend={layers.secondaryLegend}
                />
              </div>
            )}
            {!showMap && (
              <StormScene
                playing={playing}
                volume={volume}
                empty={
                  layers.singleProfile && !presenting && layers.gfsProfile.time != null ? (
                    <ProfilePrompt layers={layers} />
                  ) : undefined
                }
                settings={state.storm}
                onChange={(storm) => update({ storm })}
                presentation={presenting}
                canvasRef={stormCanvasRef}
                cameraRef={stormCameraRef}
                initialCamera={initialCamera}
              />
            )}
            {!presenting && (
              <SceneCaption state={state} layers={layers} sources={sources} onInfo={() => setHelp(true)} />
            )}
            <div className="sr-only" aria-live="polite">
              {layers.singleProfile && volume?.atmosphere
                ? '3D humidity profile loaded for ' + timeLabel(Date.parse(volume.time), 'utc')
                : layers.recentTops.data
                  ? 'GOES cloud tops loaded for the radar scan at ' +
                    timeLabel(Date.parse(layers.recentTops.data.time), 'utc')
                  : ''}
            </div>
            {presentation.overlay}
          </div>
          {presenting && (
            <PresentTools
              canPlay={times.length > 1 && !layers.singleProfile}
              playing={playing}
              toggle={() => setPlaying(!playing)}
              onExit={() => setPresent(false)}
            />
          )}
        </div>
        <Timeline
          times={times}
          index={index}
          onSeek={seek}
          clock={clock}
          clocks={layers.clocks}
          onClockChange={(next) => selectClock(next as Clock)}
          daily={layers.daily}
          zone={layers.daily ? 'utc' : zone}
          setZone={setZone}
          busy={layers.busy}
          manualOnly={layers.singleProfile}
          playing={playing}
          setPlaying={setPlaying}
          hidden={presenting}
        />
      </div>
      {help && <Help container={root} sources={sources} onClose={() => setHelp(false)} />}
    </div>
  )
}
