import { dateLabel } from './time'
import { type ReactNode } from 'react'
import type { Map as MapLibre } from 'maplibre-gl'
import {
  Box,
  CloudFog,
  ExternalLink as Launch,
  Grid3X3,
  History,
  LocateFixed,
  Map as MapIcon,
  MapPinned,
  Mountain,
  RadioTower,
  RefreshCw,
  ScanLine,
  Waves,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { CloudChangePanel } from './satellite'
import { ModelledSmokePanel } from './air/modelled'
import { AirArchivePanel } from './air/archive'
import { CAMS_FIELDS, type CamsField } from './air/cams'
import { CamsCredit } from './air/CamsCredit'
import { CLOUD_REPLAY_BOUNDS, MILTON_CLOUD_BOUNDS } from './imagery/cloudReplay'
import { HazardsPanel } from './hazards/HazardsPanel'
import { DEFAULT_FIELD_SETTINGS, FieldControls, WindLevelControl } from './fields'
import {
  FORECAST_MODELS,
  INTERIOR_BOUNDS,
  REPLAY_BOUNDS,
  isReplayModel,
  isDirectModel,
  supportsField,
  type ForecastModel,
} from './forecast'
import { ImageryControls, type ImagerySelection } from './imagery'
import { PlaceSearch, PointInspector, type WeatherPoint } from './inspector'
import { CanadaPointPanel } from './canada/CanadaPointPanel'
import { MarinePanel } from './ocean/MarinePanel'
import { OceanPanel } from './ocean'
import { RadarSitePanel } from './sites/RadarSitePanel'
import { RadarSource, type RadarSelection } from './radar-volume'
import { ForecastRange } from './ForecastRange'
import { ProfileDownload, RecentTopsDownload } from './VolumeDownloads'
import { StormControls } from './storm'
import {
  britishColumbia,
  cameras,
  isCloudCase,
  hasForecast,
  isImagery,
  pacific,
  type Clock,
  type Panel,
  type StudioState,
  type VolumeSource,
  isGoes,
} from './studio'
import { flyTo, visibleBounds } from './StudioMap'
import type { StudioLayers } from './useStudioLayers'

interface PanelProps {
  active: boolean
  playing: boolean
  state: StudioState
  update: (patch: Partial<StudioState>) => void
  layers: StudioLayers
  map: MapLibre | null
  openPanel: (panel: Panel) => void
  selectClock: (clock: Clock) => void
  onSelect: (point: WeatherPoint) => void
  showScan: () => void
  setRadar: (radar: RadarSelection) => void
  setTerrain: () => void
  showVolume: (source: VolumeSource) => void
  home: () => void
  presentation: ReactNode
}
const note = 'text-[11px] leading-4 text-muted-foreground'
const section = 'border-b-0 border-t bg-transparent px-0 pb-0 pt-3'
const button = 'h-8 gap-1.5 px-2 text-xs'
function ModelPicker({
  state,
  update,
  layers,
  map,
  home,
  selectClock,
}: Pick<PanelProps, 'state' | 'update' | 'layers' | 'map' | 'home' | 'selectClock'>) {
  const { forecast, run, model } = layers
  const { bcReplay } = layers
  const replay = isReplayModel(model.id) || bcReplay
  const gfs = model.id === 'gfs_native'
  const hrdps = model.id === 'hrdps_native'
  const missingReplayFields =
    run?.model === 'replay'
      ? [
          !run.availableFields.includes('pressureAnomaly') && 'pressure anomaly',
          !run.availableFields.includes('ivt') && 'vapour transport',
        ].filter(Boolean)
      : []
  type ModelChoice = ForecastModel | 'bc-replay'
  const choice: ModelChoice = bcReplay ? 'bc-replay' : model.id
  function load(selection: ModelChoice, force = false) {
    const bc = selection === 'bc-replay'
    const id = bc ? 'gem_seamless' : selection
    if (id === 'replay') flyTo(map, pacific)
    if (bc) flyTo(map, cameras.smoke)
    if (id === 'hrdps_replay') flyTo(map, cameras.interior)
    const fields = hasForecast(state.fields) ? state.fields : DEFAULT_FIELD_SETTINGS
    const unsupported = fields.scalar !== 'none' && !supportsField(null, fields.scalar, id)
    update({
      request: {
        model: id,
        bounds: bc
          ? britishColumbia
          : id === 'hrdps_replay'
            ? INTERIOR_BOUNDS
            : id === 'replay' || !map
              ? REPLAY_BOUNDS
              : visibleBounds(map),
        force,
        bcReplay: bc,
        ...(id === 'hrdps_native' && { downloadGrid: force }),
      },
      clock: 'forecast',
      times: { ...state.times, forecast: undefined, cams: undefined },
      ...(bc && { camsField: 'pm25' }),
      fields: unsupported ? { ...fields, scalar: 'wind' } : fields,
      accumulation: id === 'replay' ? Math.max(3, state.accumulation) : state.accumulation,
      ...(id === 'hrdps_native' && { level: 'surface' }),
      ...(id === 'hrdps_replay' && {
        level: 700,
        fields: { ...fields, scalar: 'humidity', isobars: false, centers: false },
        volumeSource: 'forecast',
        accumulation: 3,
      }),
      ...(id === 'gfs_native' && { volumeSource: 'forecast' }),
      ...(id === 'hrdps_native' && state.volumeSource === 'forecast' ? { volumeSource: 'radar' } : {}),
    })
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="ws-subheading" htmlFor="ws-model">
          Forecast model
        </label>
        <TextButton
          tone="accent"
          onClick={() => {
            if (layers.clock !== 'forecast') selectClock('forecast')
            else home()
          }}
          title="Recenter on forecast"
        >
          <LocateFixed size={13} /> Fit area
        </TextButton>
      </div>
      <div className="flex items-center gap-1">
        <StyledSelect
          id="ws-model"
          value={choice}
          className="ws-select"
          onChange={(event) => load(event.target.value as ModelChoice)}
        >
          <optgroup label="Recorded forecasts">
            <option value="replay">GFS · Pacific cyclone replay</option>
            <option value="hrdps_replay">HRDPS · Prince George replay</option>
            <option value="bc-replay">GEM · British Columbia replay</option>
          </optgroup>
          <optgroup label="Current forecast for this area">
            {FORECAST_MODELS.filter((item) => !isReplayModel(item.id)).map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </optgroup>
        </StyledSelect>
        {!replay && !hrdps && (
          <Button
            variant="secondary"
            size="icon-sm"
            title="Reload for current map area"
            aria-label="Reload for current map area"
            className="shrink-0"
            onClick={() => load(choice, true)}
          >
            <RefreshCw />
          </Button>
        )}
      </div>
      <p className={note}>{model.description}</p>
      {hrdps && (
        <>
          <p className={note}>
            Three steps over 6 hours, typically 13–14 MB. Zoom in first for more detail. The 2.5 km grid is resampled to
            your map area.
          </p>
          {!forecast.error && (
            <Button
              size="sm"
              className="w-full"
              variant={run || forecast.loading ? 'secondary' : 'default'}
              onClick={() => load(choice, !forecast.loading)}
            >
              {forecast.loading ? 'Cancel download' : run ? 'Reload for current map area' : 'Load HRDPS for this area'}
            </Button>
          )}
          <div className={note}>
            {run && <p>{run.attribution}</p>}
            Mirror updates can lag by 10 h.{' '}
            <ExternalLink href="https://eccc-msc.github.io/open-data/en/licence/">ECCC licence</ExternalLink>
          </div>
        </>
      )}
      {gfs && (
        <p className={note}>
          NOAA wind and sea-level pressure use about 10 MB per level. Temperature or humidity loads on demand at 2 m or
          the selected pressure level, about 2.5 MB more.
          {run?.issuedAt != null && (
            <span className="mt-1 block">
              Issued {dateLabel(run.issuedAt, 'utc')}. Reload to check for a newer run.
            </span>
          )}
        </p>
      )}
      {!replay && !gfs && !hrdps && (
        <>
          <p className={note}>
            9 × 7 samples in this view. Pan and reload to change the area.{' '}
            <ExternalLink href="https://open-meteo.com/en/terms">Open-Meteo · Non-commercial</ExternalLink>
          </p>
          <ForecastRange
            key={choice + (state.request.horizon ?? '48h')}
            model={model.id}
            current={state.request.horizon ?? '48h'}
            loading={forecast.loading}
            end={run?.times[run.times.length - 1]}
            onLoad={(horizon) =>
              update({ request: { model: model.id, bounds: state.request.bounds, horizon }, clock: 'forecast' })
            }
          />
        </>
      )}
      {missingReplayFields.length > 0 && (
        <InlineAlert tone="warning">
          Could not load {missingReplayFields.join(' or ')}.{' '}
          <TextButton onClick={() => update({ request: { ...state.request, force: true } })}>
            Retry replay fields
          </TextButton>
        </InlineAlert>
      )}
      {forecast.loading && <InlineAlert loading>Loading {model.label}…</InlineAlert>}
      {forecast.error && (
        <InlineAlert tone="error">
          <span>{forecast.error} </span>
          <TextButton
            onClick={() =>
              state.request.horizon ? update({ request: { ...state.request, force: true } }) : load(choice, true)
            }
          >
            Retry
          </TextButton>
        </InlineAlert>
      )}
      {run && (
        <p className="flex gap-2 items-center text-[11px] text-muted-foreground">
          <a className="ws-link" href={run.sourceUrl} target="_blank" rel="noreferrer">
            {hrdps || model.id === 'hrdps_replay'
              ? 'ECCC HRDPS'
              : gfs || model.id === 'replay'
                ? 'NOAA GFS'
                : 'Open-Meteo'}{' '}
            <Launch size={11} />
          </a>
          {run.times.length} frames · {run.stepHours} h steps
        </p>
      )}
      {layers.clock !== 'forecast' && (
        <Button className="w-full" variant="secondary" size="sm" onClick={() => selectClock('forecast')}>
          <History size={14} /> Use forecast timeline
        </Button>
      )}
    </div>
  )
}

function ForecastPanel(props: PanelProps) {
  const { state, update, layers, showVolume } = props
  const { run } = layers
  const show = !layers.frame
  return (
    <div className="space-y-3">
      <ModelPicker {...props} />
      {layers.forecastWarning && state.fields.scalar !== 'none' && supportsField(run, state.fields.scalar) && (
        <InlineAlert tone="warning">{layers.forecastWarning}</InlineAlert>
      )}
      <FieldControls
        model={state.request.model}
        run={run}
        settings={state.fields}
        onChange={(fields) => {
          if (show && hasForecast(fields) && layers.clock !== 'forecast') props.selectClock('forecast')
          update({ fields })
        }}
        level={state.level}
        onLevelChange={(level) => update({ level, ...(show ? { clock: 'forecast' } : {}) })}
        accumulationHours={state.accumulation}
        onAccumulationChange={(accumulation) => update({ accumulation })}
      />
      {state.request.model === 'gfs_native' && layers.clock === 'forecast' && (
        <ProfileDownload layers={layers} onOpen={() => showVolume('forecast')} />
      )}
      {!isDirectModel(state.request.model) && (
        <Button
          size="sm"
          variant="secondary"
          className="w-full"
          disabled={
            !run ||
            (!run.atmosphere &&
              (!run.availableFields.includes('cloud') || !run.availableFields.includes('precipitation')))
          }
          onClick={() => showVolume('forecast')}
        >
          <Box size={15} />{' '}
          {state.request.model === 'hrdps_replay' ? 'Explore humidity in 3D' : 'View forecast clouds in 3D'}
        </Button>
      )}
    </div>
  )
}

function BasePanel({ map, state: { base }, update, setTerrain, home }: PanelProps) {
  const set = (patch: Partial<typeof base>) => update({ base: { ...base, ...patch } })
  return (
    <div className="space-y-4">
      <SegmentedControl
        label="Basemap"
        value={base.style}
        onChange={(style) => set({ style })}
        options={[
          { label: 'Atlas', value: 'atlas' },
          { label: 'Streets', value: 'streets' },
          { label: 'Satellite', value: 'satellite' },
        ]}
      />
      <p className={note}>
        {base.style === 'atlas'
          ? 'Natural Earth · Zoom in for finer coastlines and waterways.'
          : 'Requires an internet connection. Switch to Atlas for local storage.'}
      </p>
      <div className="space-y-2">
        <ToggleRow
          tone="cyan"
          label="Place names"
          icon={MapPinned}
          active={base.labels}
          onClick={() => set({ labels: !base.labels })}
        />
        <ToggleRow
          tone="cyan"
          label="Borders and coastlines"
          icon={MapIcon}
          active={base.borders}
          onClick={() => set({ borders: !base.borders })}
        />
        {base.style === 'atlas' && (
          <ToggleRow
            tone="cyan"
            label="Lakes and rivers"
            description="Atlas · Regional zoom"
            icon={Waves}
            active={base.water}
            onClick={() => set({ water: !base.water })}
          />
        )}
        <ToggleRow
          tone="cyan"
          label="10° reference grid"
          icon={Grid3X3}
          active={base.grid}
          onClick={() => set({ grid: !base.grid })}
        />
        <ToggleRow tone="cyan" label="3D terrain" icon={Mountain} active={base.terrain} onClick={setTerrain} />
        {base.terrain && (
          <NumericRangeField
            label="Elevation exaggeration"
            min={1}
            max={6}
            step={0.2}
            unit="×"
            value={base.exaggeration}
            onChange={(exaggeration) => set({ exaggeration })}
          />
        )}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" className={button} onClick={home}>
          <LocateFixed /> Fit layer
        </Button>
        <Button variant="secondary" size="sm" className={button} onClick={() => map?.easeTo({ bearing: 0, pitch: 0 })}>
          North up
        </Button>
      </div>
      <p className={note}>
        Right-drag or use two fingers to tilt and rotate. On the map, select any point for a forecast.
      </p>
      <SidebarSection title="Jump to" className={section}>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['Prince George', -122.75, 53.92, 9],
              ['BC', -125, 54, 5],
              ['Canada', -98, 59, 3],
              ['US', -97, 38, 3.7],
              ['Pacific', -155, 34, 2.3],
              ['Atlantic', -51, 23, 3.1],
              ['Europe', 11, 50, 3.6],
              ['World', 0, 20, 1.35],
            ] as const
          ).map(([name, lng, lat, zoom]) => (
            <Button
              key={name}
              variant="outline"
              size="sm"
              className={button}
              onClick={() => flyTo(map, { center: [lng, lat], zoom })}
            >
              {name}
            </Button>
          ))}
        </div>
      </SidebarSection>
    </div>
  )
}

function ScanPanel({ state, layers, setRadar, showScan, showVolume, update, map }: PanelProps) {
  const { radar, view } = state
  const cores = layers.volume?.cores ?? []
  return (
    <div className="space-y-4">
      {view === 'map' && layers.clock === 'volume' && (
        <SegmentedControl
          label="Radar product"
          size="sm"
          value={layers.velocity ? 'velocity' : 'max'}
          options={[
            { value: 'max', label: 'Column max' },
            { value: 'velocity', label: 'Velocity', disabled: radar.site === 'MRMS' },
          ]}
          onChange={(product) => update({ velocity: product === 'velocity' })}
        />
      )}
      <RadarSource
        velocity={layers.velocity}
        palette={view === 'map' && layers.clock === 'volume' && !layers.velocity ? layers.radarPalette : undefined}
        map={view === 'map' ? map : null}
        volume={layers.radar.volume}
        selection={radar}
        onSelect={setRadar}
      />
      {layers.radar.error && (
        <InlineAlert tone="error">
          {layers.radar.error} <TextButton onClick={() => setRadar({ ...radar })}>Retry</TextButton>
        </InlineAlert>
      )}
      <Button
        className="w-full"
        variant="secondary"
        size="sm"
        onClick={view === 'storm' ? showScan : () => showVolume('radar')}
      >
        {view === 'storm' ? (
          <>
            <MapIcon /> Show scan on map
          </>
        ) : (
          <>
            <Box /> Open 3D storm
          </>
        )}
      </Button>
      {view === 'map' && layers.clock !== 'volume' && (
        <Button variant="outline" className="w-full" size="sm" onClick={showScan}>
          <MapIcon /> Show scan on map
        </Button>
      )}
      {view === 'map' && layers.clock === 'volume' && !layers.velocity && (
        <NumericRangeField
          label="Minimum reflectivity"
          value={state.storm.threshold}
          unit="dBZ"
          min={-10}
          max={70}
          step={1}
          onChange={(threshold) => update({ storm: { ...state.storm, threshold } })}
        />
      )}
      {!layers.velocity && cores.length > 0 && (
        <SidebarSection title="Strong echo cores" className={section}>
          <div className="space-y-2 text-xs">
            {cores.map((c, i) => (
              <div key={i} className="flex justify-between tabular-nums">
                <span>
                  {c.latitude.toFixed(2)}°, {c.longitude.toFixed(2)}°
                </span>
                <strong>{c.peak} dBZ</strong>
              </div>
            ))}
            <p className={note}>
              Derived from the gridded radar scans. Tracks connect nearby cores between scans. They do not predict where
              a storm will move.
            </p>
          </div>
        </SidebarSection>
      )}
    </div>
  )
}

function SatelliteOptions({ state, layers, update }: Pick<PanelProps, 'state' | 'layers' | 'update'>) {
  const { satellite, satelliteSource, cloudCase } = layers
  if (!satelliteSource && !cloudCase) return null
  const bounds =
    cloudCase === 'pacific-tops'
      ? CLOUD_REPLAY_BOUNDS
      : cloudCase === 'milton-tops'
        ? MILTON_CLOUD_BOUNDS
        : state.satelliteBounds
  const [w, s, e, n] = satellite.grid?.bounds ?? bounds
  const error = satellite.error ?? layers.satelliteTimes?.error
  return (
    <div className="space-y-2">
      <StyledSelect
        aria-label="Cloud-top source"
        className="ws-select"
        value={state.volumeSource}
        onChange={(e) => update({ volumeSource: e.target.value as VolumeSource })}
      >
        <optgroup label="Recorded scans">
          <option value="pacific-tops">Pacific cyclone · 20 Nov 2024</option>
          <option value="milton-tops">Hurricane Milton · 9 Oct 2024</option>
        </optgroup>
        <optgroup label="Live scans for the map area">
          <option value="goes">GOES-West</option>
          <option value="goes-east">GOES-East</option>
        </optgroup>
      </StyledSelect>
      <p className={note}>
        {cloudCase
          ? 'Recorded cloud-top heights above sea level.'
          : 'Cloud-top height above sea level over the last map area.'}{' '}
        Gaps can mean clear sky or an unreliable measurement. Cloud bases are unknown.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <span className={note}>
          {s.toFixed(1)}° to {n.toFixed(1)}° lat · {w.toFixed(1)}° to {e.toFixed(1)}° lon
        </span>
        {layers.satelliteTimes?.times.length ? <span className={note}>Scan times from NOAA</span> : null}
        {satellite.grid && <ExternalLink href={satellite.grid.sourceUrl}>NOAA scan</ExternalLink>}
      </div>
      {!cloudCase && (
        <div className="flex justify-between gap-1">
          <TextButton
            tone="accent"
            onClick={() => update({ volumeSource: 'goes', satelliteBounds: [-137, 39, -115, 56] })}
          >
            Pacific Northwest
          </TextButton>
          <TextButton
            tone="accent"
            onClick={() => update({ volumeSource: 'goes-east', satelliteBounds: [-94, 15, -74, 32] })}
          >
            Gulf Coast
          </TextButton>
        </div>
      )}
      {error && (
        <InlineAlert tone="warning">
          {error} <TextButton onClick={layers.refreshImagery}>{cloudCase ? 'Retry' : 'Refresh times'}</TextButton>
        </InlineAlert>
      )}
      {cloudCase && satellite.grid?.upperWind === null && (
        <TextButton onClick={layers.refreshImagery}>Retry GFS wind profile</TextButton>
      )}
      <CloudChangePanel current={satellite.grid} previous={layers.previousCloud} live={!!satelliteSource} />
    </div>
  )
}

function StormPanel({ state, layers, playing, openPanel, showScan, showVolume, update }: PanelProps) {
  return (
    <div className="space-y-3">
      <SegmentedControl
        label="Volume source"
        value={isGoes(state.volumeSource) || isCloudCase(state.volumeSource) ? 'satellite' : state.volumeSource}
        size="sm"
        options={[
          { value: 'radar', label: 'Radar scans' },
          { value: 'forecast', label: 'Forecast', disabled: state.request.model === 'hrdps_native' },
          { value: 'satellite', label: 'Satellite' },
        ]}
        onChange={(value) =>
          showVolume(
            value === 'satellite'
              ? isGoes(state.clock)
                ? state.clock
                : state.clock === 'milton' || (state.radar.kind === 'replay' && state.radar.site === 'KTBW')
                  ? 'milton-tops'
                  : state.request.model === 'replay'
                    ? 'pacific-tops'
                    : 'goes'
              : value,
          )
        }
      />
      {isGoes(state.volumeSource) || isCloudCase(state.volumeSource) ? (
        <SatelliteOptions state={state} layers={layers} update={update} />
      ) : state.volumeSource === 'forecast' ? (
        <p className={note}>
          {layers.singleProfile ? (
            <>
              NOAA GFS 0.5° ·{' '}
              {layers.volume?.atmosphere
                ? 'Issued ' + dateLabel(layers.volume.atmosphere.issuedAt, 'utc')
                : 'Choose a time to load its humidity profile.'}
            </>
          ) : state.request.model === 'hrdps_replay' ? (
            <>
              Data Source: Environment and Climate Change Canada ·{' '}
              <ExternalLink href="https://eccc-msc.github.io/open-data/en/licence/">HRDPS licence</ExternalLink>
            </>
          ) : (
            <>
              {layers.model.label} · Height and reflectivity are illustrative. Map accumulation settings do not change
              these echoes.
            </>
          )}
        </p>
      ) : (
        <div className="flex items-center justify-between gap-1">
          <TextButton onClick={() => openPanel('scans')} tone="accent">
            <RadioTower size={14} />
            {state.radar.site} · Change scans
          </TextButton>
          <TextButton onClick={showScan}>
            <MapIcon size={13} /> Show on map
          </TextButton>
        </div>
      )}
      {state.volumeSource === 'forecast' && layers.forecast.error && (
        <InlineAlert tone="error">
          {layers.forecast.error}{' '}
          <TextButton onClick={() => update({ request: { ...state.request, force: true } })}>Retry</TextButton>
        </InlineAlert>
      )}
      {state.volumeSource === 'radar' && state.radar.kind === 'recent' && (
        <RecentTopsDownload
          layers={layers}
          playing={playing}
          onShow={() => update({ storm: { ...state.storm, cloudTops: true } })}
        />
      )}
      {(!layers.singleProfile || layers.volume) && (
        <StormControls settings={state.storm} volume={layers.volume} onChange={(storm) => update({ storm })} />
      )}
      {state.volumeSource === 'forecast' &&
        !layers.singleProfile &&
        state.request.model !== 'hrdps_replay' &&
        state.storm.wind && (
          <WindLevelControl run={layers.run} level={state.level} onLevelChange={(level) => update({ level })} />
        )}
      <p className={note}>
        Drag to orbit. Scroll or pinch to zoom. Select the plane or press F to fly. Look around by dragging, move with
        WASD and change altitude with E or Q.
      </p>
    </div>
  )
}

export function StudioPanels(props: PanelProps) {
  const { state, update, layers, map, openPanel, selectClock, onSelect, presentation } = props
  const aerosol = CAMS_FIELDS[layers.cams.field]
  function changeImages(imagery: ImagerySelection) {
    const first = Object.keys(imagery)[0] as Clock | undefined
    const old = state.clock
    const removed = isImagery(old) && imagery[old] === undefined
    const newlyAdded = first && !layers.images.length && old !== 'volume' && old !== 'milton'
    update({ imagery })
    if (removed || newlyAdded)
      selectClock(
        first ??
          (state.cams != null
            ? 'cams'
            : state.modelledSmoke || state.airArchive || state.air || state.hazards.length || state.ocean.enabled
              ? 'latest'
              : 'forecast'),
      )
  }
  function changeAir(enabled: boolean) {
    update({
      air: enabled,
      ...(enabled && isReplayModel(state.request.model) && layers.clock === 'forecast' ? { clock: 'latest' } : {}),
    })
    if (enabled) flyTo(map, cameras.smoke)
  }
  switch (state.panel) {
    case 'present':
      return presentation
    case 'forecast':
      return <ForecastPanel {...props} />
    case 'base':
      return <BasePanel {...props} />
    case 'storm':
      return <StormPanel {...props} />
    case 'scans':
      return <ScanPanel {...props} />
    case 'point':
      return (
        <div className="space-y-4">
          <PlaceSearch active={props.active} onSelect={onSelect} />
          {state.point ? (
            <PointInspector
              active={props.active}
              point={state.point}
              marine={layers.marine.frame}
              run={layers.frame ? layers.run : null}
              frameIndex={layers.modelIndex}
              atmosphere={layers.gfsProfile.data}
              level={state.level}
              accumulationHours={state.accumulation}
              field={state.fields.scalar}
              onClose={() => update({ point: null })}
              onLevelChange={(level) => update({ level })}
              onFrameChange={(index) =>
                update({ clock: 'forecast', times: { ...state.times, forecast: layers.run?.times[index] } })
              }
            />
          ) : (
            <p className="leading-5 text-muted-foreground">
              Click anywhere on the map or search for a place. Compare a sample from the map with independent point
              forecasts.
            </p>
          )}
          {props.active && state.point && <CanadaPointPanel point={state.point} />}
          {!layers.frame && !layers.marine.enabled && (
            <TextButton tone="accent" onClick={() => openPanel('forecast')}>
              Choose a forecast for the map
            </TextButton>
          )}
        </div>
      )
    case 'air':
      return (
        <div className="space-y-3">
          <ToggleRow
            active={state.air}
            icon={RadioTower}
            label="BC monitoring stations"
            description="PM2.5, air quality and wind"
            tone="cyan"
            onClick={() => changeAir(!state.air)}
          />
          <ToggleRow
            active={state.cams != null}
            label={layers.bcReplay ? 'Modelled PM2.5' : 'CAMS air forecast'}
            description={layers.bcReplay ? 'CAMS global · 9 × 7 samples' : 'PM2.5, dust and aerosol optical depth'}
            icon={CloudFog}
            tone="cyan"
            onClick={() =>
              update(
                state.cams == null
                  ? { cams: 0.82, clock: 'cams' }
                  : {
                      cams: null,
                      ...(state.clock === 'cams'
                        ? { clock: isReplayModel(state.request.model) ? 'latest' : 'forecast' }
                        : {}),
                    },
              )
            }
          />
          {state.cams != null && (
            <div className="space-y-1.5">
              {!layers.bcReplay && (
                <>
                  <SegmentedControl
                    label="CAMS forecast field"
                    size="sm"
                    value={layers.cams.field}
                    options={(['pm25', 'dust', 'aod'] as CamsField[]).map((value) => ({
                      value,
                      label: value === 'aod' ? 'AOD' : CAMS_FIELDS[value].label,
                      disabled: !layers.cams.available.includes(value),
                    }))}
                    onChange={(camsField) => update({ camsField })}
                  />
                  <p className={note + ' whitespace-pre-line'}>{aerosol.description}</p>
                </>
              )}
              <div className="flex items-center justify-between gap-1">
                <span className={note}>{layers.cams.status.message}</span>
                <TextButton
                  title={'Reload ' + aerosol.title}
                  disabled={layers.bcReplay && layers.clock === 'latest'}
                  onClick={layers.cams.refresh}
                >
                  <RefreshCw size={14} /> Reload
                </TextButton>
              </div>
              <NumericRangeField
                label={aerosol.label + ' opacity'}
                min={0}
                max={100}
                step={5}
                display={Math.round(state.cams * 100) + '%'}
                value={Math.round(state.cams * 100)}
                onChange={(opacity) => update({ cams: opacity / 100 })}
              />
              <p className={note}>
                9 × 7 samples in the selected forecast area.{' '}
                <ExternalLink href={layers.cams.sourceUrl}>
                  {layers.bcReplay ? 'Open-Meteo · CC BY 4.0' : 'Open-Meteo · Non-commercial'}
                </ExternalLink>
              </p>
              <CamsCredit time={layers.cams.time} replay={layers.bcReplay} field={layers.cams.field} />
              {state.clock !== 'cams' && (
                <TextButton tone="accent" onClick={() => selectClock('cams')}>
                  Use {aerosol.label} timeline
                </TextButton>
              )}
            </div>
          )}
          {state.air && layers.air.controls}
          <ModelledSmokePanel
            smoke={layers.modelledSmoke}
            onChange={(modelledSmoke) => update({ modelledSmoke })}
            onSourceChange={(smokeSource) => update({ smokeSource })}
          />
          <AirArchivePanel archive={layers.airArchive} onChange={(airArchive) => update({ airArchive })} />
          <SidebarSection title="Smoke layers" className={section}>
            <div className="space-y-2">
              {(
                [
                  ['pm25', 'Surface PM2.5 (FireWork)', 'ECCC FireWork forecast'],
                  ['smoke', 'Visible smoke', 'NOAA satellite analysis'],
                  ['aerosol', 'Aerosol optical depth', 'NASA MODIS'],
                  ['aerosol-type', 'Smoke and dust types', 'NASA VIIRS · daily'],
                  ['dust', 'Dust score', 'NASA AIRS'],
                ] as const
              ).map(([id, label, description]) => {
                const active = state.imagery[id] !== undefined
                return (
                  <ToggleRow
                    key={id}
                    label={label}
                    description={description}
                    icon={CloudFog}
                    active={active}
                    tone="cyan"
                    onClick={() => {
                      const next = { ...state.imagery }
                      if (active) delete next[id]
                      else next[id] = 0.8
                      changeImages(next)
                    }}
                  />
                )
              })}
              <TextButton tone="accent" onClick={() => openPanel('imagery')}>
                Adjust opacity and observation times
              </TextButton>
              <p className={note}>
                PM2.5 can come from sources other than fires. Wind alone cannot predict a plume’s path.
              </p>
            </div>
          </SidebarSection>
        </div>
      )
    case 'hazards':
      return (
        <HazardsPanel
          replay={layers.hazards.replay}
          earthquakes={layers.hazards.earthquakes}
          enabled={state.hazards}
          statuses={layers.hazards.statuses}
          onChange={(hazards) => {
            const latest =
              hazards.length > state.hazards.length && state.clock === 'forecast' && isReplayModel(state.request.model)
            update({ hazards, ...(latest ? { clock: 'latest' } : {}) })
          }}
          quakeHours={state.quakeHours}
          onQuakeHoursChange={(quakeHours) => update({ quakeHours })}
          minMagnitude={state.minMagnitude}
          onMinMagnitudeChange={(minMagnitude) => update({ minMagnitude })}
          tornadoOnly={state.tornadoOnly}
          onTornadoOnlyChange={(tornadoOnly) => update({ tornadoOnly })}
          onRefresh={layers.hazards.refresh}
          tropicalReplay={state.clock === 'milton'}
          onTropicalReplayChange={(active) => selectClock(active ? 'milton' : 'latest')}
        />
      )
    case 'imagery':
      return (
        <div className="space-y-3">
          <Button variant="secondary" size="sm" className="w-full" onClick={() => openPanel('scans')}>
            <ScanLine /> Level II scans and 3D radar
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            onClick={() => props.showVolume(isGoes(layers.clock) ? layers.clock : 'goes')}
          >
            <Box /> GOES cloud tops in 3D
          </Button>
          <CollapsibleSection
            label="Canadian radar sites"
            summary="32 sites"
            className="rounded-md border"
            contentClassName="px-2 pb-2"
          >
            <RadarSitePanel map={map} time={layers.time} />
          </CollapsibleSection>
          <ImageryControls
            map={map}
            selection={state.imagery}
            onChange={changeImages}
            statuses={layers.imagery}
            onRefresh={layers.refreshImagery}
            clock={isImagery(state.clock) ? state.clock : null}
            onClockChange={(id) => selectClock(id ?? 'forecast')}
          />
        </div>
      )
    case 'ocean':
      return (
        <div className="space-y-4">
          <OceanPanel
            map={map}
            value={state.ocean}
            onChange={(ocean) => update({ ocean })}
            selection={state.imagery}
            onSelectionChange={changeImages}
          />
          <MarinePanel map={map} time={layers.time} />
        </div>
      )
  }
}
