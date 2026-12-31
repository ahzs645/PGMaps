import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CloudSun, Droplets, Waves } from 'lucide-react'
import { MapTableSwitch } from '@/components/map/MapTableSwitch'
import { useMapTable } from '@/components/map/useMapTable'
import {
  DashboardActions,
  DashboardLayoutPicker,
  DashboardPanel,
  DashboardWorkspace,
  TabbedDashboard,
  useDashboardLayout,
} from '@/components/ui/dashboard-workspace'
import { TabBar } from '@/components/ui/tab-bar'
import { TilePane } from '@/components/ui/tiled-workspace'
import { useSetUrlParams } from '@/hooks/useUrlState'
import { useNechakoBoundary } from './dev-water-temperature/NechakoScope'
import { StationMap } from './dev-water-temperature/StationMap'
import { Streamflow } from './dev-water-temperature/Streamflow'
import { useWaterStations } from './dev-water-temperature/WaterStations'
import { useWaterTemperature } from './dev-water-temperature/useWaterTemperature'
import { useWeatherStations } from './dev-water-temperature/WeatherStations'
import {
  OTHER_TAB_PANES,
  STATIONS_COLUMNS,
  STATIONS_DASHBOARD,
  STATIONS_PICKER,
  type StationsView,
} from './dev-water-temperature/workspace'

const views = [
  { value: 'water', label: 'Water stations', icon: Droplets },
  { value: 'weather', label: 'Weather stations', icon: CloudSun },
  { value: 'flow', label: 'Streamflow', icon: Waves },
] as const

export default function DevWaterTemperature() {
  const [params] = useSearchParams()
  const setParams = useSetUrlParams()
  const view = views.find((item) => item.value === params.get('view'))?.value ?? 'water'
  const data = useWaterTemperature()
  // Streamflow leaves the station screen on the tab it was on.
  const [stationsView, setStationsView] = useState<StationsView>(view === 'weather' ? 'weather' : 'water')
  if (view !== 'flow' && view !== stationsView) setStationsView(view)

  const panel = (value: (typeof views)[number]['value']) => ({
    id: `water-explorer-panel-${value}`,
    'aria-labelledby': `water-explorer-tab-${value}`,
    hidden: view !== value,
  })

  return (
    <TabbedDashboard
      title="Nechako water temperature"
      tabs={
        <TabBar
          value={view}
          options={views}
          // A row in the address belongs to the tab it was picked on.
          onChange={(next) => setParams({ view: next === 'water' ? null : next, row: null })}
          label="Water and weather explorer"
          idPrefix="water-explorer"
          variant="underline"
          className="min-w-0 max-w-full border-b-0"
        />
      }
    >
      {/* Both station tabs are this one panel, so the map, selections and zooms are as they were left. */}
      <DashboardPanel {...panel(stationsView)}>
        <Stations data={data} view={stationsView} active={view !== 'flow'} />
      </DashboardPanel>
      <DashboardPanel {...panel('flow')}>
        {view === 'flow' && (
          <Streamflow stations={data.stations} catalogError={data.catalogError} retryCatalog={data.retry} />
        )}
      </DashboardPanel>
    </TabbedDashboard>
  )
}

/** The water and weather tabs: one map and table of stations, with the tab's own list and charts round it. */
function Stations({
  data,
  view,
  active,
}: {
  data: ReturnType<typeof useWaterTemperature>
  view: StationsView
  /** A station tab is on screen, so its controls go in the header. */
  active: boolean
}) {
  const boundary = useNechakoBoundary()
  const stored = useDashboardLayout(STATIONS_DASHBOARD)
  // Panels hidden on one tab can leave the other with none.
  const layout = STATIONS_PICKER[view].panes.some((pane) => !stored.hidden.includes(pane.id))
    ? stored
    : { ...stored, hidden: stored.hidden.filter((pane) => pane !== 'map') }
  const water = useWaterStations(data, layout)
  const weather = useWeatherStations(layout, view === 'weather')
  const tab = view === 'weather' ? weather : water

  const table = useMapTable({
    sources: [tab.source],
    selectedRowId: tab.selectedId,
    onSelectRow: (row: never) => tab.select(tab.source.getRowId(row)),
    fill: true,
  })

  return (
    <>
      {active && (
        <DashboardActions width={tab.controlsWidth}>
          {tab.controls}
          <DashboardLayoutPicker config={STATIONS_PICKER[view]} layout={layout} label="Station dashboard layout" />
        </DashboardActions>
      )}
      {tab.notes}
      <DashboardWorkspace
        columns={STATIONS_COLUMNS}
        layout={layout}
        alsoHidden={[...OTHER_TAB_PANES[view], ...tab.hidden]}
        contents={{
          ...water.contents,
          ...weather.contents,
          list: tab.contents.list,
          map: (
            <TilePane
              title="Station map"
              heading={<span className="truncate text-sm font-semibold">Stations</span>}
              actions={<MapTableSwitch table={table} label="Show stations as" />}
            >
              {() => (
                <>
                  <div
                    hidden={Boolean(table.activeSource)}
                    className="relative min-h-0 flex-1 overflow-hidden rounded-lg border bg-background"
                  >
                    <StationMap
                      stations={tab.mapStations}
                      all={tab.all}
                      onSelect={tab.select}
                      boundary={boundary}
                      table={table}
                    />
                  </div>
                  {table.activeSource && (
                    // Each tab's table has its own columns, sort and search.
                    <div key={view} className="min-h-0 flex-1 overflow-hidden rounded-lg border">
                      {table.layout.bottomPane}
                    </div>
                  )}
                </>
              )}
            </TilePane>
          ),
        }}
      />
    </>
  )
}
