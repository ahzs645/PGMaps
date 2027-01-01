import { CloudRain, CloudSun, ExternalLink, Palette, ShieldAlert, Timer } from 'lucide-react'
import type { ReactNode } from 'react'
import { LayerSwitchGroup, type MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { FileButton } from '@/components/ui/file-button'
import { InlineAlert, KeyValueRows, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { ListHeader, ResultRow } from '@/components/ui/result-list'
import { AppSelect } from '@/components/ui/select'
import { ALERT_TYPE_LABEL, alertColour, type WeatherAlert } from '@/lib/weather/alerts'
import { DATAMART_CREDIT } from '@/lib/weather/ecccSites'
import { GEOMET_CREDIT } from '@/lib/weather/geomet'
import { MOSAIC_CREDIT, NEXRAD_CREDIT } from '@/lib/weather/nexrad'
import { WXTOOLS_TABLES, wxtoolsUrl } from '@/lib/weather/wxtoolsTables'
import type { RadarLayerKey } from './radarTileProtocol'
import { RADAR_ZR } from './radarTileProtocol'

export type SatelliteKey = 'goesNaturalColour' | 'goesDayVisible' | 'goesNightIr'
export type TableChoice = 'geomet' | 'file' | (typeof WXTOOLS_TABLES)[number]['id']

const timeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
})

export function frameLabel(time: string | null, now = Date.now()): string {
  if (!time) return 'No frames yet'
  const at = Date.parse(time)
  const minutes = Math.round((now - at) / 60_000)
  const ago =
    minutes <= 0 ? 'now' : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`
  return `${timeFormat.format(at)} · ${ago}`
}

export interface AlertGroup {
  alert: WeatherAlert & { rank: number; colour: string }
  areas: string[]
}

export interface WeatherSidebarProps {
  layers: {
    radar: MapLayerSwitch[]
    us: MapLayerSwitch[]
    ground: MapLayerSwitch[]
    context: MapLayerSwitch[]
    forecast?: MapLayerSwitch[]
  }
  radarKind: RadarLayerKey
  onRadarKind: (kind: RadarLayerKey) => void
  satelliteKind: SatelliteKey
  onSatelliteKind: (kind: SatelliteKey) => void
  timeline: {
    frame: number
    frameCount: number
    time: string | null
    playing: boolean
    onFrame: (frame: number) => void
    onPlaying: (playing: boolean) => void
    errors: string[]
  }
  colours: {
    choice: TableChoice
    onChoice: (choice: TableChoice) => void
    fileName: string | null
    onFile: (file: File) => void
    loading: boolean
    error: string | null
    warning: string | null
  }
  /** The per-site radar, station and forecast sections, shown for the sources that are on. */
  sources?: ReactNode
  /** The forecast rasters' and the point weather chart's sections. */
  forecast?: ReactNode
  alerts: {
    shown: boolean
    groups: AlertGroup[]
    loading: boolean
    error: string | null
    readAt: Date | null
    selected: AlertGroup | null
    onSelect: (group: AlertGroup) => void
  }
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

const TABLE_OPTIONS = [
  { value: 'geomet', label: 'ECCC (GeoMet’s own colours)' },
  ...WXTOOLS_TABLES.map((table) => ({ value: table.id, label: `wxtools: ${table.name}` })),
  { value: 'file', label: 'A .pal file of your own' },
]

function ColoursSection({ colours, radarKind }: { colours: WeatherSidebarProps['colours']; radarKind: RadarLayerKey }) {
  const wxtools = WXTOOLS_TABLES.find((table) => table.id === colours.choice)
  return (
    <SidebarSection title="Radar colours" icon={Palette}>
      <div className="space-y-3">
        <Field label="Colour table">
          <AppSelect
            value={colours.choice}
            onValueChange={(value) => colours.onChoice(value as TableChoice)}
            options={TABLE_OPTIONS}
            triggerAriaLabel="Radar colour table"
            className="w-full"
          />
        </Field>
        {colours.choice === 'file' && (
          <div className="flex items-center gap-2">
            <FileButton
              label="Open a colour table"
              accept=".pal,.txt,text/plain"
              onFiles={(files) => files[0] && colours.onFile(files[0])}
            >
              Open .pal file
            </FileButton>
            <span className="truncate text-xs text-muted-foreground">{colours.fileName ?? 'None opened'}</span>
          </div>
        )}
        {colours.loading && <p className="text-xs text-muted-foreground">Reading the colour table…</p>}
        {colours.error && <InlineAlert tone="error">{colours.error}</InlineAlert>}
        {colours.warning && <InlineAlert tone="warning">{colours.warning}</InlineAlert>}
        {colours.choice !== 'geomet' && (
          <p className="text-xs leading-5 text-muted-foreground">
            GeoMet serves a rate, not reflectivity, so each pixel is placed on the table by an assumed relation (
            {RADAR_ZR[radarKind].label}). ECCC uses its own, unpublished: read the colours as approximate. Switching
            tables reuses the tiles already read.
          </p>
        )}
        {wxtools && (
          <a
            href={wxtoolsUrl(wxtools.page)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
          >
            {wxtools.name} on wxtools.org, read from there <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        )}
      </div>
    </SidebarSection>
  )
}

function AlertsSection({ alerts }: { alerts: WeatherSidebarProps['alerts'] }) {
  const { selected } = alerts
  return (
    <SidebarSection title="Weather alerts" icon={ShieldAlert}>
      <div className="space-y-2">
        {alerts.error && <InlineAlert tone="error">{alerts.error}</InlineAlert>}
        <ListHeader
          count={alerts.groups.length}
          noun={['alert in BC, Yukon and Alberta', 'alerts in BC, Yukon and Alberta']}
          sticky={false}
          aside={alerts.loading ? 'Reading…' : alerts.readAt ? `Read ${alerts.readAt.toLocaleTimeString()}` : undefined}
        />
        <ul className="space-y-1">
          {alerts.groups.map((group) => (
            <li key={group.alert.id}>
              <ResultRow
                onClick={() => alerts.onSelect(group)}
                selected={selected?.alert.id === group.alert.id}
                dotColor={alertColour(group.alert)}
                title={group.alert.shortName}
                subtitle={`${ALERT_TYPE_LABEL[group.alert.type]} · ${group.areas.length} area${group.areas.length === 1 ? '' : 's'}`}
              />
            </li>
          ))}
        </ul>
        {selected && (
          <div className="space-y-2 rounded-md border border-border p-3">
            <div className="text-sm font-semibold capitalize">{selected.alert.name}</div>
            <KeyValueRows
              variant="grid"
              rows={[
                { label: 'Risk', value: selected.alert.risk ?? 'not given' },
                { label: 'Impact', value: selected.alert.impact ?? '—' },
                { label: 'Confidence', value: selected.alert.confidence ?? '—' },
                { label: 'Status', value: selected.alert.status || '—' },
                {
                  label: 'Expires',
                  value: selected.alert.expires ? new Date(selected.alert.expires).toLocaleString() : '—',
                },
              ]}
            />
            <p className="text-xs text-muted-foreground">{selected.areas.join(' · ')}</p>
            <p className="max-h-60 overflow-y-auto whitespace-pre-line border-t border-border pt-2 text-xs leading-5">
              {selected.alert.text}
            </p>
          </div>
        )}
      </div>
    </SidebarSection>
  )
}

export function WeatherSidebar({
  layers,
  radarKind,
  onRadarKind,
  satelliteKind,
  onSatelliteKind,
  timeline,
  colours,
  sources,
  forecast,
  alerts,
}: WeatherSidebarProps) {
  return (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Weather"
      subtitle="ECCC radar, lightning, GOES-West satellite and alerts from MSC GeoMet, radar site scans from ECCC and NEXRAD, NOAA’s US mosaic, surface observations and city forecasts, with radar colour tables from wxtools.org."
      icon={CloudSun}
    >
      <SidebarSection title="Time" icon={Timer}>
        <div className="space-y-2">
          <PlaybackControls
            frame={timeline.frame}
            frameCount={Math.max(1, timeline.frameCount)}
            onFrameChange={timeline.onFrame}
            playing={timeline.playing}
            onPlayingChange={timeline.onPlaying}
            intervalMs={700}
            frameLabel={frameLabel(timeline.time)}
            label="Weather timeline"
            disabled={timeline.frameCount < 2}
          />
          {timeline.errors.map((error) => (
            <InlineAlert key={error} tone="warning">
              {error}
            </InlineAlert>
          ))}
        </div>
      </SidebarSection>

      <SidebarSection title="Layers" icon={CloudRain}>
        <div className="space-y-3">
          <ul>
            <LayerSwitchGroup name="Radar" icon={null} layers={layers.radar} />
            <LayerSwitchGroup name="Radar sites and US radar" icon={null} layers={layers.us} />
            <LayerSwitchGroup name="Observations and forecasts" icon={null} layers={layers.ground} />
            <LayerSwitchGroup name="Lightning, satellite and alerts" icon={null} layers={layers.context} />
            {layers.forecast && <LayerSwitchGroup name="Forecast" icon={null} layers={layers.forecast} />}
          </ul>
          <Field label="Radar shows">
            <AppSelect
              value={radarKind}
              onValueChange={(value) => onRadarKind(value as RadarLayerKey)}
              options={[
                { value: 'radarRain', label: 'Rain rate (mm/h)' },
                { value: 'radarSnow', label: 'Snowfall rate (cm/h)' },
              ]}
              triggerAriaLabel="Radar shows"
              className="w-full"
            />
          </Field>
          <Field label="Satellite image">
            <AppSelect
              value={satelliteKind}
              onValueChange={(value) => onSatelliteKind(value as SatelliteKey)}
              options={[
                { value: 'goesNightIr', label: 'Infrared (day and night)' },
                { value: 'goesNaturalColour', label: 'Natural colour (daylight)' },
                { value: 'goesDayVisible', label: 'Visible (daylight)' },
              ]}
              triggerAriaLabel="Satellite image"
              className="w-full"
            />
          </Field>
        </div>
      </SidebarSection>

      {forecast}

      <ColoursSection colours={colours} radarKind={radarKind} />

      {sources}

      {alerts.shown && <AlertsSection alerts={alerts} />}

      <SidebarSection title="Sources">
        <p className="text-xs leading-5 text-muted-foreground">
          {GEOMET_CREDIT}. Alerts, surface observations (SWOB) and city forecasts from ECCC’s api.weather.gc.ca; radar
          site images from {DATAMART_CREDIT}. {NEXRAD_CREDIT}; {MOSAIC_CREDIT}, from opengeo.ncep.noaa.gov. Colour
          tables are read from wxtools.org when chosen and credited to their authors; none is copied into PG Maps.
          Forecast rasters are ECCC’s models from GeoMet; the weather chart for a point is from Open-Meteo.
        </p>
      </SidebarSection>
    </MapSidebarShell>
  )
}
