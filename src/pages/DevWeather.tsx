import { useEffect, useMemo, useState } from 'react'
import type { MapLayerSwitch } from '@/components/map-layers/LayerTree'
import { MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { textColumn } from '@/components/map/tableColumns'
import { MapTableBridge, defineTableSource, useMapTable } from '@/components/map/useMapTable'
import { Map, MapControls, useMap } from '@/components/ui/map'
import { featuresBounds } from '@/lib/featureBounds'
import { useMapOptions } from '@/lib/mapOptions/useMapOptions'
import { ALERT_TYPE_LABEL, alertColour, groupAlerts } from '@/lib/weather/alerts'
import type { ColourTable } from '@/lib/weather/colourTable'
import { FORECAST_LAYERS } from '@/lib/weather/forecastLayers'
import { GEOMET_LAYERS, timeAtOrBefore, type GeometLayerKey } from '@/lib/weather/geomet'
import { WXTOOLS_TABLES } from '@/lib/weather/wxtoolsTables'
import { ForecastPointPicker } from './dev-weather/ForecastPointPicker'
import { ForecastSection, PointForecastSection } from './dev-weather/ForecastSection'
import { registerRadarTable, registerRadarTiles, type RadarLayerKey } from './dev-weather/radarTileProtocol'
import { WeatherLegend } from './dev-weather/WeatherLegend'
import { WeatherMapLayers, type RasterRequest } from './dev-weather/WeatherMapLayers'
import { WeatherSidebar, type AlertGroup, type SatelliteKey, type TableChoice } from './dev-weather/WeatherSidebar'
import { useForecastGroup } from './dev-weather/useForecastGroup'
import { useWeatherSources } from './dev-weather/useWeatherSources'
import { readTableFile, readWxtoolsTable, useGeometTimes, useWeatherAlerts } from './dev-weather/weatherData'

/** Prince George, with most of BC in view. */
const CENTER: [number, number] = [-123.5, 54.2]
/** The timeline spans the radar's own window: GeoMet keeps 3 hours of it (satellite keeps 2 days). */
const TIMELINE_MS = 3 * 60 * 60_000

type AlertRow = AlertGroup

const ALERT_COLUMNS = [
  textColumn<AlertRow>('name', 'Alert', (row) => row.alert.name, { width: 220 }),
  textColumn<AlertRow>('type', 'Type', (row) => ALERT_TYPE_LABEL[row.alert.type]),
  textColumn<AlertRow>('risk', 'Risk', (row) => row.alert.risk ?? ''),
  textColumn<AlertRow>('areas', 'Areas', (row) => row.areas.join('; '), { width: 320 }),
  textColumn<AlertRow>('expires', 'Expires', (row) => row.alert.expires ?? ''),
]

/** Fits the map to an alert's areas when one is picked from the list. */
function FitTo({ bounds }: { bounds: { box: [number, number, number, number]; key: number } | null }) {
  const { map, isLoaded } = useMap()
  useEffect(() => {
    if (!map || !isLoaded || !bounds) return
    const [west, south, east, north] = bounds.box
    map.fitBounds([west, south, east, north], { padding: 48, duration: 600, maxZoom: 8 })
  }, [bounds, isLoaded, map])
  return null
}

const tableId = (choice: TableChoice, fileCount: number) => (choice === 'file' ? `file:${fileCount}` : `wx:${choice}`)

export default function DevWeather() {
  useEffect(() => registerRadarTiles(), [])

  const [showRadar, setShowRadar] = useState(true)
  const [radarKind, setRadarKind] = useState<RadarLayerKey>('radarRain')
  const [showCoverage, setShowCoverage] = useState(true)
  const [showLightning, setShowLightning] = useState(false)
  const [showSatellite, setShowSatellite] = useState(false)
  const [satelliteKind, setSatelliteKind] = useState<SatelliteKey>('goesNightIr')
  const [showAlerts, setShowAlerts] = useState(true)
  // ECCC's forecast rasters and a point's weather chart, with the units and temperature they are shown in.
  const forecast = useForecastGroup()
  const [mapOptions, setMapOptions] = useMapOptions('pgmaps-weather-map-options')

  // Colour tables: the one on show changes only once the next has been read, so the radar never waits blank.
  const [choice, setChoice] = useState<TableChoice>('geomet')
  const [active, setActive] = useState<{ id: string; name: string; table: ColourTable } | null>(null)
  const [file, setFile] = useState<{ count: number; name: string } | null>(null)
  const [tableState, setTableState] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  })

  useEffect(() => {
    const wxtools = WXTOOLS_TABLES.find((table) => table.id === choice)
    if (!wxtools) return
    let current = true
    readWxtoolsTable(wxtools)
      .then((table) => {
        if (!current) return
        const id = tableId(choice, 0)
        registerRadarTable(id, table)
        setActive({ id, name: `${wxtools.name} (wxtools.org)`, table })
        setTableState({ loading: false, error: null })
      })
      .catch((error: unknown) => {
        if (current) setTableState({ loading: false, error: error instanceof Error ? error.message : String(error) })
      })
    return () => {
      current = false
    }
  }, [choice])

  const openFile = (picked: File) => {
    setTableState({ loading: true, error: null })
    readTableFile(picked)
      .then((table) => {
        const count = (file?.count ?? 0) + 1
        const id = tableId('file', count)
        registerRadarTable(id, table)
        setFile({ count, name: picked.name })
        setActive({ id, name: picked.name, table })
        setTableState({ loading: false, error: null })
      })
      .catch((error: unknown) =>
        setTableState({
          loading: false,
          error: `${picked.name}: ${error instanceof Error ? error.message : String(error)}`,
        }),
      )
  }

  const tableShown = choice === 'geomet' ? null : active
  const units = tableShown?.table.units?.toLowerCase().replace(/\s/g, '')
  const warning =
    tableShown && units && units !== 'dbz'
      ? `This table is for ${tableShown.table.units}${tableShown.table.product ? ` (${tableShown.table.product})` : ''}; the radar is placed on it as dBZ.`
      : null

  // Times: each layer on show reads its own; the timeline follows the first of radar, lightning, satellite.
  const satelliteKey: GeometLayerKey = satelliteKind
  const wanted: GeometLayerKey[] = [
    ...(showRadar ? [radarKind] : []),
    ...(showCoverage && showRadar ? (['radarCoverage'] as const) : []),
    ...(showLightning ? (['lightning'] as const) : []),
    ...(showSatellite ? [satelliteKey] : []),
  ]
  const times = useGeometTimes(wanted)
  const lead: GeometLayerKey | null = showRadar
    ? radarKind
    : showLightning
      ? 'lightning'
      : showSatellite
        ? satelliteKey
        : null
  const axis = useMemo(() => {
    const leadTimes = lead ? (times[lead]?.times ?? []) : []
    const latest = Date.parse(leadTimes.at(-1) ?? '')
    return leadTimes.filter((time) => latest - Date.parse(time) <= TIMELINE_MS)
  }, [lead, times])

  // null follows the latest frame as new ones arrive; a frame picked by hand stays.
  const [picked, setPicked] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const pickedIndex = picked ? axis.indexOf(picked) : -1
  const frame = pickedIndex >= 0 ? pickedIndex : Math.max(0, axis.length - 1)
  const at = axis[frame] ?? null
  const onFrame = (index: number) => setPicked(index >= axis.length - 1 && !playing ? null : (axis[index] ?? null))

  const timeOf = (key: GeometLayerKey) => (at ? timeAtOrBefore(times[key]?.times ?? [], at) : null)
  const request = (key: GeometLayerKey, shown: boolean, table?: string | null): RasterRequest | null => {
    const time = shown ? timeOf(key) : null
    return time ? { layer: key, time, table } : null
  }
  const radarRequest = request(radarKind, showRadar, tableShown?.id ?? null)
  const coverageRequest = request('radarCoverage', showRadar && showCoverage)
  const lightningRequest = request('lightning', showLightning)
  const satelliteRequest = request(satelliteKey, showSatellite)

  // NOAA, NEXRAD, ECCC's site images, stations and forecasts. Following the latest frame, a NEXRAD
  // site follows its own latest scan.
  const sources = useWeatherSources({ at, following: picked === null })

  // The frames either side of the one on show, warmed for the view (the next first).
  const prefetch = [frame + 1, frame - 1].flatMap((index) => {
    const time = axis[index]
    if (index < 0 || !time) return []
    const near = (key: GeometLayerKey, shown: RasterRequest | null): RasterRequest[] => {
      const nearTime = shown ? timeAtOrBefore(times[key]?.times ?? [], time) : null
      return shown && nearTime && nearTime !== shown.time ? [{ ...shown, time: nearTime }] : []
    }
    const mosaicTime = sources.usMosaic ? timeAtOrBefore(sources.mosaicTimes ?? [], time) : null
    return [
      ...near(radarKind, radarRequest),
      ...near('lightning', lightningRequest),
      ...near(satelliteKey, satelliteRequest),
      ...(sources.usMosaic && mosaicTime && mosaicTime !== sources.usMosaic.time
        ? [{ ...sources.usMosaic, time: mosaicTime }]
        : []),
    ]
  })

  const timelineErrors = [
    ...wanted.flatMap((key) => {
      const error = times[key]?.error
      return error ? [`${GEOMET_LAYERS[key].label}: ${error}`] : []
    }),
    ...(sources.mosaicError ? [`US radar mosaic: ${sources.mosaicError}`] : []),
  ]

  // Alerts
  const alerts = useWeatherAlerts(showAlerts)
  const groups = useMemo(
    () => (alerts.data ? groupAlerts(alerts.data.features.map((feature) => feature.properties)) : []),
    [alerts.data],
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = groups.find((group) => group.alert.id === selectedId) ?? null
  const selectedFeatureIds = useMemo(
    () =>
      selected && alerts.data
        ? alerts.data.features
            .filter(
              (feature) =>
                feature.properties.name === selected.alert.name && feature.properties.text === selected.alert.text,
            )
            .map((feature) => feature.properties.id)
        : [],
    [alerts.data, selected],
  )
  const [focus, setFocus] = useState<{ box: [number, number, number, number]; key: number } | null>(null)
  const selectGroup = (group: AlertGroup, fit: boolean) => {
    setSelectedId(group.alert.id)
    if (!fit || !alerts.data) return
    const features = alerts.data.features.filter(
      (feature) => feature.properties.name === group.alert.name && feature.properties.text === group.alert.text,
    )
    const box = featuresBounds(features)
    if (box) setFocus({ box: box as [number, number, number, number], key: Date.now() })
  }
  const onAlertClick = (id: string) => {
    const feature = alerts.data?.features.find((candidate) => candidate.properties.id === id)
    const group =
      feature &&
      groups.find(
        (candidate) =>
          candidate.areas.includes(feature.properties.area) && candidate.alert.name === feature.properties.name,
      )
    if (group) selectGroup(group, false)
  }

  const tableSources = useMemo(
    () => [
      defineTableSource<AlertRow>({
        id: 'alerts',
        label: 'Weather alerts',
        color: '#f97316',
        shape: 'fill',
        rows: showAlerts ? groups : [],
        columns: ALERT_COLUMNS,
        getRowId: (row) => row.alert.id,
        status: alerts.loading && !alerts.data ? 'loading' : alerts.error && !alerts.data ? 'error' : 'ready',
        emptyMessage: alerts.error ?? undefined,
      }),
    ],
    [alerts.data, alerts.error, alerts.loading, groups, showAlerts],
  )
  const table = useMapTable({
    sources: tableSources,
    selectedRowId: selectedId,
    onSelectRow: (row: AlertRow) => selectGroup(row, true),
  })

  const switchOf = (
    key: string,
    name: string,
    description: string,
    visible: boolean,
    set: (visible: boolean) => void,
    extra: Partial<MapLayerSwitch> = {},
  ): MapLayerSwitch => ({ key, name, description, visible, onVisibleChange: set, alone: true, ...extra })
  const statusOf = (key: GeometLayerKey, shown: boolean) =>
    shown && times[key]?.loading && !times[key]?.times.length ? 'Loading…' : undefined
  const layers = {
    us: sources.layers.us,
    ground: sources.layers.ground,
    radar: [
      switchOf('radar', GEOMET_LAYERS[radarKind].label, GEOMET_LAYERS[radarKind].description, showRadar, setShowRadar, {
        status: statusOf(radarKind, showRadar),
      }),
      switchOf(
        'coverage',
        GEOMET_LAYERS.radarCoverage.label,
        GEOMET_LAYERS.radarCoverage.description,
        showCoverage,
        setShowCoverage,
        {
          unavailable: showRadar ? undefined : 'Shown with the radar',
        },
      ),
    ],
    context: [
      switchOf(
        'lightning',
        GEOMET_LAYERS.lightning.label,
        GEOMET_LAYERS.lightning.description,
        showLightning,
        setShowLightning,
        {
          status: statusOf('lightning', showLightning),
        },
      ),
      switchOf(
        'satellite',
        GEOMET_LAYERS[satelliteKind].label,
        GEOMET_LAYERS[satelliteKind].description,
        showSatellite,
        setShowSatellite,
        {
          status: statusOf(satelliteKind, showSatellite),
        },
      ),
      switchOf(
        'alerts',
        'Weather alerts',
        'ECCC warnings, watches, advisories and statements in BC, Yukon and Alberta, read every 5 minutes.',
        showAlerts,
        setShowAlerts,
        {
          status: showAlerts && alerts.data ? `${groups.length}` : undefined,
          swatch: <span className="size-2.5 rounded-sm" style={{ backgroundColor: alertColour({ risk: 'orange' }) }} />,
        },
      ),
    ],
    forecast: [
      switchOf(
        'forecast',
        FORECAST_LAYERS[forecast.layer].label,
        FORECAST_LAYERS[forecast.layer].description,
        forecast.on,
        forecast.setOn,
        {
          status: forecast.on && forecast.times.loading && !forecast.axis.length ? 'Loading…' : undefined,
        },
      ),
    ],
  }

  const sidebar = (
    <WeatherSidebar
      layers={layers}
      radarKind={radarKind}
      onRadarKind={setRadarKind}
      satelliteKind={satelliteKind}
      onSatelliteKind={setSatelliteKind}
      timeline={{
        frame,
        frameCount: axis.length,
        time: at,
        playing,
        onFrame,
        onPlaying: (next) => {
          setPlaying(next)
          if (!next && frame >= axis.length - 1) setPicked(null)
        },
        errors: timelineErrors,
      }}
      sources={sources.sections}
      forecast={
        <>
          {forecast.on && <ForecastSection group={forecast} />}
          <PointForecastSection group={forecast} options={mapOptions} onOptions={setMapOptions} />
        </>
      }
      colours={{
        choice,
        onChoice: (next) => {
          setChoice(next)
          // Reading starts in the effect; say so in the same render as the choice.
          if (WXTOOLS_TABLES.some((wxtools) => wxtools.id === next)) setTableState({ loading: true, error: null })
          else setTableState({ loading: false, error: null })
        },
        fileName: file?.name ?? null,
        onFile: openFile,
        loading: tableState.loading,
        error: tableState.error,
        warning,
      }}
      alerts={{
        shown: showAlerts,
        groups,
        loading: alerts.loading,
        error: alerts.error,
        readAt: alerts.readAt,
        selected,
        onSelect: (group) => selectGroup(group, true),
      }}
    />
  )

  return (
    <MapSectionLayout
      desktopSidebarWidth={360}
      mobileInitialSheetState="collapsed"
      mobilePeekTitle="Weather"
      mobilePeekSubtitle={at ? new Date(at).toLocaleTimeString() : 'Reading GeoMet…'}
      sidebar={sidebar}
      table={table}
    >
      <div className="relative h-full" data-testid="weather-map">
        <Map
          center={CENTER}
          zoom={4.6}
          deferResize={table.deferResize}
          controls={<MapControls position="top-right" className="top-16 md:top-2" />}
        >
          <MapTableBridge table={table} />
          <FitTo bounds={focus} />
          <WeatherMapLayers
            satellite={satelliteRequest}
            coverage={coverageRequest}
            radar={radarRequest}
            usMosaic={sources.usMosaic}
            lightning={lightningRequest}
            nexrad={sources.nexradScan}
            nexradTable={tableShown?.table ?? null}
            prefetch={prefetch}
            points={sources.points}
            alerts={showAlerts ? alerts.data : null}
            selectedAlertIds={selectedFeatureIds}
            onAlertClick={onAlertClick}
            forecast={forecast.map}
          />
          <ForecastPointPicker
            point={forecast.point}
            picking={forecast.picking}
            onPoint={forecast.setPoint}
            onCancel={forecast.stopPicking}
          />
          <WeatherLegend
            radar={showRadar ? radarKind : null}
            table={tableShown?.table ?? null}
            tableName={tableShown?.name ?? ''}
            lightning={showLightning}
            alerts={showAlerts}
            nexrad={sources.nexradKind ? { kind: sources.nexradKind, site: sources.nexradSite } : null}
            usMosaic={sources.usMosaic !== null}
            stations={sources.stationsShown}
          />
        </Map>
      </div>
    </MapSectionLayout>
  )
}
