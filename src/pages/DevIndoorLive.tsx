import { useCallback, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Activity,
  ArrowLeft,
  BriefcaseBusiness,
  CalendarClock,
  Cctv,
  DoorOpen,
  RadioTower,
  ShieldAlert,
  Tags,
  Thermometer,
  UsersRound,
  Wrench,
} from 'lucide-react'
import { MapSectionLayout, MAP_SIDEBAR_CLASS } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { MapOverlayRoot } from '@/components/ui/map-overlays'
import { PlaybackControls } from '@/components/ui/playback-controls'
import { ListState } from '@/components/ui/result-list'
import { AppSelect } from '@/components/ui/select'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { cn } from '@/lib/utils'
import type { Campus } from './dev-indoor-maps/campus'
import { IndoorLegend } from './dev-indoor-maps/IndoorLegend'
import { buildings } from './dev-indoor-maps/live/buildings'
import { scenarios, storyOf } from './dev-indoor-maps/live/scenario'
import { useCameras } from './dev-indoor-maps/live/useCameras'
import { useFeed } from './dev-indoor-maps/live/useFeed'
import { useOffices } from './dev-indoor-maps/live/useOffices'
import { LiveMap, type LivePress, type LookAt } from './dev-indoor-maps/live/LiveMap'
import { liveViews, type LiveView } from './dev-indoor-maps/live/liveCamera'
import { clockText, DAY } from './dev-indoor-maps/live/simulate'
import { useBuilding } from './dev-indoor-maps/live/useBuilding'
import { useDayPlayback } from './dev-indoor-maps/live/useDayPlayback'
import { useDoors } from './dev-indoor-maps/live/useDoors'
import { usePeople } from './dev-indoor-maps/live/usePeople'
import { useRooms } from './dev-indoor-maps/live/useRooms'
import { useSafety } from './dev-indoor-maps/live/useSafety'
import { useWork } from './dev-indoor-maps/live/useWork'
import { storeyBadge, storeyName, type Storey } from './dev-indoor-maps/mapFloors'
import { belowToolbar, mapControl, mapOptions } from './dev-indoor-maps/mobileToolbar'
import { INDOOR_PATH } from './dev-indoor-maps/path'
import { liveNetworkAtom, type LiveNetwork } from './dev-indoor-maps/state/live'
import { campusAtom } from './dev-indoor-maps/state/web'
import { useDark } from './dev-indoor-maps/useDark'

const modes = [
  { id: 'doors', label: 'Doors', icon: DoorOpen },
  { id: 'rooms', label: 'Rooms', icon: CalendarClock },
  { id: 'offices', label: 'Offices', icon: BriefcaseBusiness },
  { id: 'building', label: 'Building', icon: Thermometer },
  { id: 'cameras', label: 'Cameras', icon: Cctv },
  { id: 'people', label: 'People', icon: UsersRound },
  { id: 'safety', label: 'Safety', icon: ShieldAlert },
  { id: 'work', label: 'Work orders', icon: Wrench },
  { id: 'feed', label: 'Live feed', icon: RadioTower },
] as const
type ModeId = (typeof modes)[number]['id']
/** The modes that go by the time of day. The others have a clock of their own or none. */
const timed: readonly ModeId[] = ['doors', 'rooms', 'offices', 'building', 'cameras', 'feed']
const places = buildings.map(({ id, label }) => ({ value: id, label }))
const views: { value: LiveView; label: string }[] = [
  { value: '3d', label: '3D' },
  { value: 'flat', label: 'Flat' },
  { value: 'stacked', label: 'Stacked' },
]
/** The UNBC floors as they would look with live feeds. Every reading is made up. */
export default function DevIndoorLive() {
  useDocumentTitle('UNBC live building view · PGMaps')
  return (
    <ToolState>
      <Loaded />
    </ToolState>
  )
}

function Loaded() {
  const campus = useRead(campusAtom)
  const network = useRead(liveNetworkAtom)
  if (campus.data && network.data) return <Live campus={campus.data} network={network.data} />
  const error = campus.error ?? network.error
  return (
    <div className="grid h-full place-items-center p-6">
      {error ? (
        <InlineAlert title="The live view could not open" tone="warning">
          {error}{' '}
          <Button size="xs" variant="outline" onClick={campus.error ? campus.retry : network.retry}>
            Retry
          </Button>
        </InlineAlert>
      ) : (
        <ListState loading loadingLabel="Opening the building…" />
      )}
    </div>
  )
}

function Live({ campus, network }: { campus: Campus; network: LiveNetwork }) {
  const dark = useDark()
  const [params, setParams] = useSearchParams()
  const mode = modes.find(({ id }) => id === params.get('mode'))?.id ?? 'doors'
  const view = liveViews.find((v) => v === params.get('look')) ?? '3d'
  const place = params.get('building')
  const building = useMemo(() => buildings.find(({ id }) => id === place) ?? buildings[0], [place])
  const own = building.floors.find((f) => f === params.get('floor')) ?? building.start
  const plot = params.get('scenario')
  const scenario = useMemo(() => scenarios.find(({ id }) => id === plot) ?? scenarios[0], [plot])
  const story = useMemo(() => storyOf(network.stats, building, scenario.id), [network, building, scenario])
  const change = useCallback(
    (values: Record<string, string | undefined>) => {
      const next = new URLSearchParams(window.location.search)
      for (const [key, value] of Object.entries(values))
        if (value) next.set(key, value)
        else next.delete(key)
      setParams(next, { replace: true, preventScrollReset: true })
    },
    [setParams],
  )
  const set = (key: string, value: string | undefined) => change({ [key]: value })
  const [labels, setLabels] = useState(true)
  const [look, setLook] = useState<LookAt>()
  const [problem, setProblem] = useState<{ error?: string; loading: boolean }>({ loading: true })
  const day = useDayPlayback(timed.includes(mode), scenario.at)
  const show = (floor: Storey) => set('floor', floor === building.start ? undefined : floor)
  const context = (id: ModeId) => ({
    active: mode === id,
    campus,
    stats: network.stats,
    building,
    story,
    network,
    floor: own,
    view,
    dark,
    at: day.at,
    show,
    lookAt(next: Omit<LookAt, 'id'>) {
      if (view !== 'stacked') show(next.storey as Storey)
      setLook((last) => ({ ...next, id: (last?.id ?? 0) + 1 }))
    },
  })
  const all = {
    doors: useDoors(context('doors')),
    rooms: useRooms(context('rooms')),
    offices: useOffices(context('offices')),
    building: useBuilding(context('building')),
    cameras: useCameras(context('cameras')),
    people: usePeople(context('people')),
    safety: useSafety(context('safety')),
    work: useWork(context('work')),
    feed: useFeed(context('feed')),
  }
  const now = all[mode]
  const floors = [...building.floors]
    .reverse()
    .map((value) => ({ value, label: storeyBadge(value), title: storeyName(value) }))
  const floor = now.floor ?? own
  function chooseFloor(next: Storey) {
    now.onFloor?.()
    show(next)
  }
  function press(target: LivePress) {
    if (!('floor' in target)) return now.onPress(target)
    now.onFloor?.()
    change({ floor: target.floor === building.start ? undefined : target.floor, look: undefined })
  }
  const sidebar = (
    <MapSidebarShell
      className={MAP_SIDEBAR_CLASS}
      title="Live building view"
      subtitle={building.name}
      icon={Activity}
      hideTitleOnMobile
      back={
        <Button variant="ghost" size="icon-xs" asChild>
          <Link to={INDOOR_PATH} aria-label="Back to the campus map">
            <ArrowLeft />
          </Link>
        </Button>
      }
    >
      <SidebarSection className="space-y-3">
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="What to show">
          {modes.map(({ id, label, icon }) => (
            <ToggleRow
              key={id}
              layout="tile"
              tone="primary"
              className="flex-col gap-1"
              active={mode === id}
              label={label}
              icon={icon}
              onClick={() => set('mode', id === 'doors' ? undefined : id)}
            />
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          <strong className="font-semibold text-foreground">Simulated.</strong> The rooms, doors and walks are UNBC’s.
          Every status, event, person and device is made up.
        </p>
        <div className="space-y-1.5">
          <div className={cn('grid gap-2', mode !== 'people' && 'grid-cols-2')}>
            <AppSelect
              value={building.id}
              triggerAriaLabel="Building"
              options={places}
              onValueChange={(id) => change({ building: id === buildings[0].id ? undefined : id, floor: undefined })}
            />
            {mode !== 'people' && (
              <AppSelect
                value={scenario.id}
                triggerAriaLabel="Scenario"
                options={scenarios.map(({ id, label }) => ({ value: id, label }))}
                onValueChange={(id) => {
                  set('scenario', id === scenarios[0].id ? undefined : id)
                  day.setAt(scenarios.find((s) => s.id === id)!.at)
                }}
              />
            )}
          </div>
          {mode !== 'people' && scenario.words && <p className="text-xs text-muted-foreground">{scenario.words}</p>}
        </div>
        {timed.includes(mode) && (
          <PlaybackControls
            mode="continuous"
            min={DAY.from}
            max={DAY.to}
            step={5}
            value={day.at}
            onValueChange={day.setAt}
            playing={day.playing}
            onPlayingChange={day.setPlaying}
            formatValue={clockText}
            valueLabel={<span className="tabular-nums">{clockText(day.at)}</span>}
            valueText={clockText(day.at)}
            seekLabel="Time of day"
            label="Time of day"
          />
        )}
      </SidebarSection>
      {now.panel}
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={350}
      mobilePeekTitle={modes.find(({ id }) => id === mode)!.label + ' (simulated)'}
      mobilePeekSubtitle={view === 'stacked' ? 'All floors' : storeyName(floor)}
    >
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ bottom: 'min(65%, var(--map-mobile-sheet-visible-height, 0px))' }}
        data-testid="live-map"
        data-mode={mode}
        data-floor={floor}
        data-building={building.id}
        data-view={view}
        data-ready={!problem.loading}
      >
        <MapOverlayRoot className="absolute inset-0">
          <LiveMap
            campus={campus}
            building={building}
            floor={floor}
            view={view}
            dark={dark}
            labels={labels}
            named={now.named}
            tint={now.tint}
            heat={now.heat}
            picture={now.picture}
            moving={now.moving}
            running={!!now.running}
            look={look}
            onPress={press}
            placing={now.placing}
            onFloors={(error, loading) => setProblem({ error, loading })}
          >
            <IndoorLegend entries={now.legend.entries} title={now.legend.title} />
          </LiveMap>
          <div
            style={belowToolbar}
            className="pointer-events-none absolute inset-x-3 top-3 flex flex-wrap items-start gap-2 [&>*]:pointer-events-auto"
            data-map-chrome
          >
            <SegmentedControl
              label="Look"
              options={views}
              value={view}
              onChange={(next) => set('look', next === '3d' ? undefined : next)}
              fullWidth={false}
              variant="solid"
              className={mapOptions}
            />
            {view !== 'stacked' && (
              <SegmentedControl
                label="Floor"
                options={floors}
                value={floor}
                onChange={chooseFloor}
                fullWidth={false}
                variant="solid"
                className={mapOptions}
              />
            )}
            {view !== 'stacked' && (
              <Button
                variant="outline"
                size="icon-sm"
                aria-pressed={labels}
                aria-label="Room names"
                title="Room names"
                className={cn(mapControl, labels && 'text-primary')}
                onClick={() => setLabels(!labels)}
              >
                <Tags />
              </Button>
            )}
          </div>
          {(problem.error || problem.loading) && (
            <div className="absolute inset-x-0 bottom-16 mx-auto w-fit">
              <InlineAlert tone={problem.error ? 'warning' : 'info'} loading={!problem.error} className="bg-background">
                {problem.error ?? 'Opening the floor…'}
              </InlineAlert>
            </div>
          )}
        </MapOverlayRoot>
      </div>
    </MapSectionLayout>
  )
}
