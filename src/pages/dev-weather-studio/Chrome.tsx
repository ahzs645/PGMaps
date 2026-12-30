import { type ReactNode, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CAMS_FIELDS } from './air/cams'
import { withBase } from '@/lib/dataUrl'
import {
  Activity,
  ArrowUpRight,
  AudioLines,
  Box,
  Building2,
  ChevronDown,
  CircleHelp,
  CloudFog,
  CloudLightning,
  Crosshair,
  Database,
  Earth,
  History,
  Layers3,
  LayoutGrid,
  Map as MapIcon,
  Maximize,
  Minimize,
  Orbit,
  PanelLeftClose,
  Pause,
  Play,
  Presentation,
  Radar,
  Satellite,
  Search,
  TriangleAlert,
  Video,
  Waves,
  Wind,
  X,
  type LucideIcon,
} from 'lucide-react'
import { ThemeModeButton } from '@/components/interfaces/ThemeModeButton'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TabBar } from '@/components/ui/tab-bar'
import fraser from './radar-volume/fraser.json'
import { ToolRail } from './ToolRail'
import { SceneChooser, type SceneActions } from './SceneChooser'
import { HAZARDS } from './hazards'
import { MILTON_GFS_SOURCE } from './forecast/milton'
import { GFS_SOURCE } from './forecast/types'
import { riverCandidates } from './fields/riverOutline'
import h5licenseUrl from './imagery/h5wasm-LICENSE.txt?url'
import { dateLabel, type TimeZone } from './time'
import type { Panel, Scene, StudioState, View } from './studio'
import type { StudioLayers } from './useStudioLayers'

const panels: Record<Panel, [string, string, LucideIcon]> = {
  forecast: ['Forecast', 'Forecast layers', Wind],
  imagery: ['Imagery', 'Radar & satellite', Satellite],
  air: ['Air', 'Air quality', CloudFog],
  hazards: ['Hazards', 'Hazards & alerts', TriangleAlert],
  ocean: ['Ocean', 'Pacific Ocean', Waves],
  point: ['Inspect', 'Inspect a point', Crosshair],
  base: ['Map', 'Map settings', Layers3],
  storm: ['Volume', 'Storm volume', Box],
  scans: ['Radar', 'Radar scans', Radar],
  present: ['Export', 'Presentation & export', Video],
}
const scenes: [Scene, string, string, LucideIcon][] = [
  ['cyclone', 'Pacific cyclone', 'GFS forecast · Nov 2024', Wind],
  ['storm', 'El Reno supercell', '3D radar · May 2013', CloudLightning],
  ['fraser', 'Fraser Valley rain', 'Merged radar · Nov 2021', Radar],
  ['interior', 'Prince George air profile', '3D humidity · Dec 2026', CloudFog],
  ['milton-radar', 'Milton radar and cloud tops', 'Tampa Bay · Oct 2024', Satellite],
  ['jet', 'Pacific jet stream', '250 hPa · Nov 2024', AudioLines],
  ['hurricane', 'Hurricane Milton', 'NHC advisory · Oct 2024', Orbit],
  ['clouds', '3D cloud tops', 'GOES-West · Nov 2024', Satellite],
  ['smoke-replay', 'BC air replay', 'GEM and CAMS · Dec 2026', CloudFog],
  ['smoke', 'BC smoke and wind', 'CAMS, GEM and stations', CloudFog],
  ['satellite', 'GOES-West infrared', 'Brightness temperature · °C', Satellite],
  ['ocean', 'Sea temperatures', 'Pacific anomalies and Niño 3.4', Waves],
  ['quakes', 'Seismic activity', 'USGS · Last 7 days', Activity],
]

type StudioView = View | 'city'
type SwitchProps = {
  view: StudioView
  onView: (view: StudioView) => void
  busy?: boolean
}
export function ViewSwitch({ view, onView, busy }: SwitchProps) {
  return (
    <>
      <div className="ws-brand">
        <Link to="/dev" aria-label="PGMaps dev library" title="Back to PGMaps dev library">
          <Radar aria-hidden="true" />
          <span>PGMaps</span>
        </Link>
        <strong>Weather Studio</strong>
      </div>
      <SegmentedControl<StudioView>
        className="ws-views"
        label="View"
        value={view}
        onChange={onView}
        fullWidth={false}
        options={[
          {
            label: 'Weather map',
            value: 'map',
            icon: MapIcon,
            title: 'Weather map',
            disabled: busy && view === 'city',
          },
          { label: '3D storm', value: 'storm', icon: Box, title: '3D storm', disabled: busy && view === 'city' },
          { label: '3D city', title: '3D city', value: 'city', icon: Building2, disabled: busy },
        ]}
      />
    </>
  )
}

type HeaderProps = SwitchProps & {
  onOpenScenes: () => void
  onScene: (scene: Scene) => void
  library: SceneActions
  onPresent: () => void
  presentDisabled?: boolean
  onInfo: () => void
  onSearch: () => void
  recording: boolean
  container: HTMLElement | null
}
export function ViewActions({
  onInfo,
  onPresent,
  container,
  presentDisabled,
}: Pick<HeaderProps, 'onInfo' | 'onPresent' | 'container' | 'presentDisabled'>) {
  const [full, setFull] = useState(() => !!document.fullscreenElement)
  useEffect(() => {
    const changed = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', changed)
    return () => document.removeEventListener('fullscreenchange', changed)
  }, [])
  return (
    <>
      <Button variant="ghost" size="icon" title="Sources and help" aria-label="Sources and help" onClick={onInfo}>
        <CircleHelp />
      </Button>
      <ThemeModeButton />
      {document.fullscreenEnabled && (
        <Button
          className="ws-fullscreen"
          variant="ghost"
          size="icon"
          title={full ? 'Exit fullscreen' : 'Fullscreen'}
          aria-label={full ? 'Exit fullscreen' : 'Fullscreen'}
          onClick={() => {
            const request = document.fullscreenElement ? document.exitFullscreen() : container?.requestFullscreen()
            void request?.catch(() => setFull(!!document.fullscreenElement))
          }}
        >
          {full ? <Minimize /> : <Maximize />}
        </Button>
      )}
      <Button
        size="sm"
        title={presentDisabled ? 'Load a 3D profile before presenting' : 'Present'}
        aria-label="Present"
        disabled={presentDisabled}
        onClick={onPresent}
      >
        <Presentation />
        <span>Present</span>
      </Button>
    </>
  )
}

export function Header({
  view,
  onView,
  library,
  onOpenScenes,
  onScene,
  onPresent,
  presentDisabled,
  onInfo,
  onSearch,
  recording,
  container,
}: HeaderProps) {
  const [showScenes, setShowScenes] = useState(false)
  return (
    <header className="ws-header">
      <ViewSwitch view={view} onView={onView} busy={recording} />
      <div className="ws-header-actions">
        {view === 'map' && (
          <Button
            variant="ghost"
            size="icon"
            title="Search locations"
            aria-label="Search locations"
            onClick={onSearch}
            className="ws-search"
          >
            <Search />
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          title="Scenes"
          aria-label="Scenes"
          disabled={recording}
          onClick={() => {
            onOpenScenes()
            setShowScenes(true)
          }}
        >
          <LayoutGrid />
          <span>Scenes</span>
          <ChevronDown className="ws-chevron" />
        </Button>
        <ViewActions onInfo={onInfo} onPresent={onPresent} presentDisabled={presentDisabled} container={container} />
      </div>
      {showScenes && (
        <DialogShell
          title="Weather scenes"
          subtitle="Choose a scene to replace the current layers and camera."
          portalContainer={container}
          onClose={() => setShowScenes(false)}
        >
          <SceneChooser actions={library} onClose={() => setShowScenes(false)}>
            <div className="ws-scenes">
              {scenes.map(([id, name, detail, Icon]) => (
                <button
                  key={id}
                  type="button"
                  className="ws-scene"
                  onClick={() => {
                    setShowScenes(false)
                    onScene(id)
                  }}
                >
                  <Icon size={23} />
                  <span>
                    <strong>{name}</strong>
                    <small>{detail}</small>
                  </span>
                  {!['smoke', 'satellite', 'ocean', 'quakes'].includes(id) ? (
                    <History aria-label="Archive" size={15} />
                  ) : (
                    <ArrowUpRight aria-label="Remote source" size={15} />
                  )}
                </button>
              ))}
            </div>
          </SceneChooser>
        </DialogShell>
      )}
    </header>
  )
}

type SidebarProps = {
  state: StudioState
  open: boolean
  onPanel: (panel: Panel) => void
  onClose: () => void
  children: ReactNode
  hidden: boolean
}

export function Sidebar({ state, open, onPanel, onClose, children, hidden }: SidebarProps) {
  const { view, panel } = state
  const mapPanels: Panel[] = ['forecast', 'imagery', 'air', 'hazards', 'ocean', 'point', 'base', 'present']
  if (panel === 'scans' || state.clock === 'volume') mapPanels.splice(2, 0, 'scans')
  const choices: Panel[] = view === 'map' ? mapPanels : ['storm', 'scans', 'present']
  const dots: Partial<Record<Panel, boolean>> = {
    hazards: state.hazards.length > 0,
    imagery: Object.keys(state.imagery).length > 0,
    air: state.modelledSmoke || !!state.airArchive || state.air || state.cams != null,
    ocean: state.ocean.enabled,
  }
  const options = choices.map((value) => ({
    value,
    label: panels[value][0],
    icon: panels[value][2],
    ariaLabel: panels[value][0],
  }))
  return (
    <>
      <ToolRail label="Studio tools" hidden={hidden} expanded={open} selected={panel}>
        <TabBar
          label="Studio panels"
          options={options}
          value={panel}
          onChange={onPanel}
          stacked
          orientation="responsive"
          idPrefix="studio"
          getTabProps={(item) => ({
            'data-enabled': dots[item.value] ? 'yes' : undefined,
            title: panels[item.value][1],
          })}
        />
      </ToolRail>
      <aside className="ws-side" hidden={hidden || !open} aria-label="Weather options">
        <MapSidebarShell
          key={panel}
          title={panels[panel][1]}
          className="ws-shell"
          headerClassName="ws-shell-head"
          scrollClassName="ws-scroll"
          actions={
            <Button aria-label="Collapse panel" variant="ghost" size="icon" onClick={onClose} title="Collapse panel">
              <PanelLeftClose className="ws-wide-icon" />
              <X className="ws-phone-icon" />
            </Button>
          }
        >
          <div role="tabpanel" id={'studio-panel-' + panel} aria-labelledby={'studio-tab-' + panel}>
            {children}
          </div>
        </MapSidebarShell>
      </aside>
    </>
  )
}

export function sourceLines(state: StudioState, layers: StudioLayers, zone: TimeZone) {
  const { frame, forecast, model, clock, images, hazards, air, radar, volume } = layers
  const result: { label: string; description: string; panel: Panel; warn?: boolean; url?: string; credit?: boolean }[] =
    []
  const short = (value: number) => dateLabel(value, zone, 'short') + (zone === 'utc' ? ' UTC' : ' local')
  const replay = model.id === 'replay' || model.id === 'hrdps_replay'
  if (clock === 'volume') {
    result.push({
      label:
        state.radar.site === 'MRMS'
          ? 'NOAA MRMS · 26 heights'
          : state.radar.site + (layers.velocity ? ' · Doppler' : ' · Level II'),
      panel: 'scans',
      url: state.radar.source,
      description:
        radar.error ??
        (volume && layers.velocity && !volume.velocity
          ? 'No low-elevation Doppler pass in this scan.'
          : volume
            ? (state.radar.site === 'MRMS'
                ? 'Merged radar'
                : state.radar.kind === 'file'
                  ? 'Local file'
                  : 'NOAA via Unidata') +
              ' · ' +
              short(Date.parse(layers.velocity && volume.velocity ? volume.velocity.time : volume.time))
            : 'Loading scan…'),
      warn: !!radar.error || !!(volume && layers.velocity && !volume.velocity),
    })
  }
  if (clock === 'volume' && state.radar.site === 'MRMS' && volume)
    result.push({
      label: 'Radar credits',
      credit: true,
      panel: 'scans',
      description: fraser.credit,
      url: state.radar.source,
    })
  if (layers.marine.enabled) {
    result.push({
      label: 'NOAA GFS · 10 m marine wind',
      panel: 'hazards',
      url: MILTON_GFS_SOURCE,
      description: layers.marine.error
        ? 'No data for this frame. Toggle wind convergence off and on to retry.'
        : layers.marine.frame
          ? short(layers.marine.frame.time)
          : 'Loading wind convergence…',
      warn: layers.marine.error,
    })
  }
  if (layers.mapFields || clock === 'forecast') {
    const outside = !frame && clock !== 'forecast' && layers.run != null
    const validTime = frame?.time ?? (clock === 'forecast' ? layers.time : null)
    const warning = layers.forecastWarning
    const needsGrid = model.id === 'hrdps_native' && !state.request.downloadGrid
    result.push({
      label: model.id === 'replay' ? 'NOAA GFS' : model.id === 'hrdps_replay' ? 'ECCC HRDPS' : model.label,
      panel: 'forecast',
      url: layers.run?.sourceUrl,
      description:
        forecast.error ??
        (needsGrid
          ? 'Open Forecast and load HRDPS for this area.'
          : outside
            ? clock === 'latest' && (replay || layers.bcReplay)
              ? 'Replay hidden on Latest. Choose the forecast timeline.'
              : 'Outside the forecast period'
            : validTime != null
              ? short(validTime) + (warning ? ' · ' + warning : '')
              : 'Loading forecast…'),
      warn: needsGrid || !!forecast.error || outside || !!warning,
    })
  }
  if (frame && layers.visibleFields.scalar === 'ivt') {
    result.push({
      label: 'Integrated water vapour transport',
      panel: 'forecast',
      description: 'PGMaps estimate · GFS 300–1,000 hPa, clipped at ground level',
      url: GFS_SOURCE,
    })
    if (layers.visibleFields.rivers) {
      const candidates = riverCandidates(frame)
      const largest = candidates[0]
      result.push({
        label: 'Experimental atmospheric river candidates',
        panel: 'forecast',
        description: largest
          ? candidates.length +
            ' in the full grid · strongest band spans ' +
            Math.round(largest.spanKm).toLocaleString('en-CA') +
            ' km' +
            (largest.touchesEdge || largest.touchesMissing ? ' · incomplete boundary' : '')
          : 'No connected band meets the grid thresholds at this hour.',
      })
    }
  }
  if (frame && layers.visibleFields.scalar === 'pressureAnomaly')
    result.push({
      label: 'ERA5 reference',
      panel: 'forecast',
      description: '1990–2019 · Google WeatherBench 2',
      url: 'https://weatherbench2.readthedocs.io/en/latest/data-guide.html#era5-climatology',
    })
  if (layers.satelliteSource || layers.cloudCase) {
    const { grid, error } = layers.satellite
    const meta = layers.satelliteSource ? layers.imagery[layers.satelliteSource] : undefined
    const failure =
      error ?? (layers.satelliteTimes ? layers.satelliteTimes.error : meta?.state === 'error' ? meta.message : null)
    result.push({
      label: 'NOAA GOES ABI · ACHA',
      panel: 'storm',
      url: grid?.sourceUrl ?? 'https://registry.opendata.aws/noaa-goes/',
      description:
        failure ??
        (grid ? short(Date.parse(grid.startTime)) + ' – ' + short(Date.parse(grid.endTime)) : 'Reading cloud tops…'),
      warn: !!failure,
    })
  }
  if (state.view === 'storm') {
    const tops = volume?.companion
    if (tops && state.storm.cloudTops)
      result.push({
        label: tops.site + ' · Cloud tops',
        panel: 'storm',
        url: tops.sourceUrl,
        description: short(Date.parse(tops.startTime)) + ' – ' + short(Date.parse(tops.endTime)),
      })
    const surface = volume?.surfaceFlow
    if (surface && state.storm.wind)
      result.push({
        label:
          surface.provider +
          (surface.gust ? ' · Wind and gusts' : volume?.atmosphere ? ' · Surface wind' : ' · Wind analysis'),
        description: '10 m · ' + short(surface.time),
        panel: 'storm',
        url: surface.issuedAt == null || volume?.atmosphere ? surface.sourceUrl : GFS_SOURCE,
      })
    const upper = volume?.upperWind
    if (upper)
      result.push({
        label: upper.provider + ' · Flight wind',
        description: short(upper.time) + ' · Issued ' + short(upper.issuedAt),
        panel: 'storm',
        url: volume?.atmosphere ? upper.sourceUrl : GFS_SOURCE,
      })
    if (volume?.atmosphere && volume.site === 'HRDPS')
      result.push({
        label: 'HRDPS licence',
        credit: true,
        panel: 'storm',
        url: 'https://eccc-msc.github.io/open-data/en/licence/',
        description: 'Data Source: Environment and Climate Change Canada · Interpolated by PGMaps',
      })
    return result
  }
  for (const item of images) {
    const status = layers.imagery[item.id]
    result.push({
      label: item.label,
      panel: 'imagery',
      url: item.sourceUrl,
      description:
        state.imagery[item.id] === 0
          ? 'Hidden · 0% opacity'
          : status?.state === 'ready' && status.time != null
            ? (status.stale ? 'Delayed · ' : '') +
              (item.source.service === 'gibs' && item.source.daily
                ? dateLabel(status.time, 'utc', 'date') + ' UTC'
                : short(status.time))
            : (status?.message ?? 'Loading…'),
      warn: status?.state === 'error' || status?.state === 'unavailable' || status?.stale,
    })
  }
  if (state.cams != null) {
    const { status, sourceUrl } = layers.cams
    result.push({
      label: CAMS_FIELDS[layers.cams.field].title,
      panel: 'air',
      url: sourceUrl,
      description: state.cams === 0 ? 'Hidden · 0% opacity' : status.asOf != null ? short(status.asOf) : status.message,
      warn: status.state === 'error' || status.state === 'empty',
    })
  }
  if (state.air)
    result.push({
      label: 'BC stations',
      panel: 'air',
      description: air.status.message.replace(/^BC stations · /, ''),
      warn: ['error', 'stale'].includes(air.status.state),
    })
  if (state.modelledSmoke) {
    const status = layers.modelledSmoke.status
    result.push({
      label: status.label,
      panel: 'air',
      description: status.message,
      url: status.url,
      warn: status.state === 'error',
    })
  }
  if (state.airArchive) {
    const status = layers.airArchive.status
    result.push({
      label: 'AQMap archive',
      panel: 'air',
      description: status.message,
      url: status.url,
      warn: status.state === 'error',
    })
  }
  for (const item of HAZARDS) {
    if (!state.hazards.includes(item.id)) continue
    const status = hazards.statuses[item.id]
    if (clock === 'milton' && item.id === 'tropical-axes') {
      const { atlantic, pacific, motionTime } = hazards.replay
      if (atlantic && pacific) {
        for (const [name, entry] of [
          ['Atlantic', atlantic],
          ['E Pacific', pacific],
        ] as const) {
          result.push({
            label: 'NHC ' + name + ' analysis',
            panel: 'hazards',
            url: entry.url,
            description: short(entry.analysis),
          })
        }
        if (motionTime != null)
          result.push({
            label: 'PGMaps experimental 6 h wave motion',
            panel: 'hazards',
            description: short(motionTime),
          })
        continue
      }
    }
    result.push({
      label: item.label,
      panel: 'hazards',
      url: item.url,
      description:
        item.id !== 'earthquakes' && status?.state === 'ready' && status.asOf != null
          ? status.count + ' · ' + short(status.asOf)
          : (status?.message ?? 'Checking…'),
      warn: status?.state === 'error' || status?.state === 'stale',
    })
  }
  if (layers.ocean) result.push({ label: 'ENSO', panel: 'ocean', description: layers.ocean })
  return result
}

type SceneCaptionProps = {
  state: StudioState
  layers: StudioLayers
  sources: ReturnType<typeof sourceLines>
  onInfo: () => void
}

export function SceneCaption({ state, layers, sources: rows, onInfo }: SceneCaptionProps) {
  const sources = rows.filter((row) => !row.credit)
  const { clock, model, primary, forecast } = layers
  const windLevel =
    layers.frame && layers.visibleFields.wind !== 'off' && layers.frame.level !== 'surface'
      ? layers.frame.level + ' hPa'
      : ''
  const replay =
    !!layers.cloudCase ||
    (layers.bcReplay && (clock === 'cams' || clock === 'forecast')) ||
    clock === 'milton' ||
    (clock === 'volume' && state.radar.kind === 'replay') ||
    (clock === 'forecast' && (model.id === 'replay' || model.id === 'hrdps_replay'))
  const warn = sources.some((s) => s.warn)
  const profile = layers.volume?.atmosphere
  // A retained image reports its own valid time in the visible source list.
  const retainedIndex =
    primary && layers.imagery[primary.id]?.shown
      ? sources.findIndex((row) => row.panel === 'imagery' && row.label === primary.label)
      : -1
  const reportingTime = retainedIndex >= 0 && retainedIndex < 3 && (sources.length > 1 || warn || clock === 'latest')
  const label =
    layers.latestBadge ??
    (replay
      ? 'Replay'
      : clock === 'volume'
        ? 'Scan'
        : clock === 'forecast' || clock === 'cams' || primary?.forecast
          ? 'Forecast'
          : 'Observed')
  const source =
    layers.satelliteSource || layers.cloudCase
      ? 'NOAA GOES'
      : clock === 'volume'
        ? state.radar.site === 'MRMS'
          ? 'NOAA MRMS'
          : state.radar.site + ' · NEXRAD'
        : clock === 'milton'
          ? 'NOAA NHC'
          : (primary?.provider ??
            (clock === 'cams'
              ? 'CAMS global'
              : clock === 'forecast'
                ? model.id === 'replay'
                  ? 'NOAA GFS'
                  : model.label
                : 'Source times'))
  const error = layers.radar.error || (clock === 'forecast' ? forecast.error : undefined)
  return (
    <button
      type="button"
      aria-label="Active layers and times"
      title="View active sources and times"
      className="ws-caption"
      onClick={onInfo}
    >
      <span className="ws-caption-top">
        <b data-replay={replay || !!layers.archiveBadge}>{label}</b>
        <span>{source}</span>
        {!profile && sources.length > 1 && <span>+{sources.length - 1}</span>}
        <ChevronDown size={13} />
      </span>
      <strong>{layers.title}</strong>
      {windLevel && !layers.title.includes(windLevel) && <small>Wind · {windLevel}</small>}
      {state.view === 'storm' &&
        state.volumeSource === 'forecast' &&
        (profile || (!layers.singleProfile && (model.id !== 'hrdps_replay' || forecast.loading))) && (
          <small>
            {profile
              ? profile.levels.length + ' pressure levels · ' + dateLabel(profile.time, 'utc', 'short') + ' UTC'
              : model.id === 'hrdps_replay'
                ? 'Loading humidity profile'
                : 'Estimated from forecast fields'}
          </small>
        )}
      {!profile &&
        (sources.length > 1 || (clock === 'latest' && sources.length > 0)) &&
        sources.slice(0, 3).map((row) => (
          <small data-warning={row.warn} key={row.label}>
            {row.label} · {row.description}
          </small>
        ))}
      {layers.velocity && layers.radar.volume?.velocity && (
        <small>
          {layers.radar.volume.velocity.angle.toFixed(1)}° sweep ·{' '}
          {dateLabel(Date.parse(layers.radar.volume.velocity.time), 'utc', 'hour')} UTC
        </small>
      )}
      {layers.satellite.grid && <small>Retrieved cloud-top height · Sea level</small>}
      {!profile && sources.length > 3 && <small>+{sources.length - 3} other layers</small>}
      {error && <small data-warning="true">{error}</small>}
      {warn && !error && (sources.length > 3 || (clock !== 'latest' && sources.length === 1)) && (
        <small data-warning="true">{sources.length === 1 ? sources[0].description : 'Check layer availability'}</small>
      )}
      {layers.busy && !error && !reportingTime && (
        <small>
          {layers.shownTime !== layers.time && layers.shownTime != null
            ? 'Updating · Showing ' + dateLabel(layers.shownTime, 'utc', layers.daily ? 'date' : 'short') + ' UTC'
            : 'Loading data…'}
        </small>
      )}
    </button>
  )
}

export function Help({
  container,
  sources,
  onClose,
}: {
  container: HTMLElement | null
  sources: ReturnType<typeof sourceLines>
  onClose: () => void
}) {
  return (
    <DialogShell title="Sources and controls" portalContainer={container} onClose={onClose}>
      <div className="ws-help">
        <h2>
          <Database /> Active layers
        </h2>
        {sources.length === 0 && <p>Only the basemap is active.</p>}
        {sources.map((row) => (
          <div key={row.label} className="ws-source">
            {row.url ? (
              <a target="_blank" rel="noreferrer" href={row.url}>
                {row.label}
                <ArrowUpRight size={12} />
              </a>
            ) : (
              <b>{row.label}</b>
            )}
            <span data-warning={row.warn}>{row.description}</span>
          </div>
        ))}
        <h2>
          <History /> Playback
        </h2>
        <p>
          Choose a timeline source below the map. Each layer shows its own valid time. Unavailable frames stay blank.
          Station readings keep their observation times. Select UTC to switch to your device’s local time.
        </p>
        <p>
          Use Space to play or pause and [ or ] to step through frames. Click the map to inspect a location or press
          Enter with the map focused to inspect its centre. Right-drag to tilt.
        </p>
        <h2>
          <Box /> Storm structure
        </h2>
        <p>
          NEXRAD Level II scans take several minutes and show heights above the antenna. The Fraser Valley replay uses
          merged NOAA MRMS reflectivity above sea level. Milton pairs Tampa radar with GOES-16 cloud tops from
          overlapping time windows. Each source has its own resolution. Gaps can mean missing coverage.
        </p>
        <p>
          Prince George shows HRDPS relative humidity between pressure levels. Other forecast volumes estimate structure
          from precipitation and model cloud cover. Cloud rendering, rain and lightning effects are illustrative. Press
          F to fly, drag to look around, move with WASD and change altitude with E or Q. Press R to hear a reading with
          a screen reader.
        </p>
        <p>
          Drag to orbit, Shift-drag to pan, and pinch or scroll to zoom. Click to sample a radar return. Use the section
          controls to look inside.
        </p>
        <h2>
          <Earth /> Coverage
        </h2>
        <p>
          The Pacific cyclone uses archived NOAA GFS data. Live NOAA wind and pressure fields use 0.5° grids. Open-Meteo
          maps use a 9 × 7 sample grid. HRDPS 2.5 km resamples the Canadian wind and pressure grid for your map area.
          Imagery includes Canadian forecast maps at native resolution. A blank area may be outside coverage. Always
          check official warnings for safety decisions.
        </p>
        <p>
          Place names use Natural Earth, the US Census Bureau 2024 Gazetteer, USGS and Natural Resources Canada’s CGNDB.
          Contains information licensed under the{' '}
          <a href="https://open.canada.ca/en/open-government-licence-canada" target="_blank" rel="noreferrer">
            Open Government Licence – Canada
          </a>
          . Canadian weather fields are from Environment and Climate Change Canada. PGMaps processes and displays these
          data independently.
        </p>
        <div className="ws-help-links">
          <a href="https://eccc-msc.github.io/open-data/en/licence/" target="_blank" rel="noreferrer">
            ECCC weather data licence
          </a>
          <a href="https://open-meteo.com/en/terms" target="_blank" rel="noreferrer">
            Open-Meteo terms
          </a>
          <a href="https://weather.gc.ca/warnings/index_e.html" target="_blank" rel="noreferrer">
            Canadian warnings
          </a>
          <a href="https://www.weather.gov/" target="_blank" rel="noreferrer">
            US warnings
          </a>
          <a href={withBase('/weather-studio/mediabunny-notices.txt')} target="_blank" rel="noreferrer">
            Mediabunny source and licence
          </a>
          <a href={withBase('/weather-studio/openjpeg-notices.txt')} target="_blank" rel="noreferrer">
            CornerstoneJS OpenJPEG notices
          </a>
          <a href={h5licenseUrl} target="_blank" rel="noreferrer">
            NIST h5wasm and HDF5 notices
          </a>
          <Link to="/dev">PGMaps dev library</Link>
        </div>
      </div>
    </DialogShell>
  )
}

export function PresentTools({
  onExit,
  canPlay,
  playing,
  toggle,
}: {
  onExit: () => void
  canPlay: boolean
  playing: boolean
  toggle: () => void
}) {
  return (
    <div className="ws-present-tools">
      <Button variant="secondary" size="icon" title="Exit presentation" aria-label="Exit presentation" onClick={onExit}>
        <X />
      </Button>
      {canPlay && (
        <Button variant="secondary" size="icon" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </Button>
      )}
    </div>
  )
}
