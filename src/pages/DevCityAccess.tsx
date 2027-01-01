import { useCallback, useMemo, useState } from 'react'
import { MapPinned } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { CompareInLab } from '@/components/area-measures/CompareInLab'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { DataRelease } from '@/components/map/DataRelease'
import { NumberKinds } from '@/components/map/NumberKinds'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, MapTableBridge, useMapTable } from '@/components/map/useMapTable'
import { CheckboxField, SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { MapSketch, useMapSketch } from '@/components/ui/map-sketch'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { useFetchData } from '@/hooks/useFetchData'
import { useSetUrlParams, useUrlState, type UrlCodec } from '@/hooks/useUrlState'
import { AREA_SCORE_PARAMS, NO_AREA_SCORES, readAreaScores } from '@/lib/areaMeasures/areaScores'
import { CITY_ACCESS_MEASURES, cityMeasureKey } from '@/lib/cityAccess/areaMeasureSet'
import { tripsThen } from '@/lib/cityAccess/buses'
import { indexWeights, scoredAreas } from '@/lib/cityAccess/indexWeights'
import { jobsReached } from '@/lib/cityAccess/jobs'
import type { Modes } from '@/lib/cityAccess/measures'
import { EVERYDAY, needOf } from '@/lib/cityAccess/need'
import type { BusRoute, CityAccess, Season } from '@/lib/cityAccess/types'
import { withBase } from '@/lib/dataUrl'
import { formatNumber } from '@/lib/format'
import { AccessPanel, BlockDetails, HelpPanel, WhoPanel } from './dev-city-access/AccessPanels'
import { BusPanel } from './dev-city-access/BusPanel'
import { JobsBlock, JobsPanel, JobsWho } from './dev-city-access/JobsPanels'
import { BuildPanel } from './dev-city-access/BuildPanel'
import { CityMap } from './dev-city-access/CityMap'
import { DrawLink } from './dev-city-access/DrawLink'
import { IndexChoice } from './dev-city-access/IndexChoice'
import { REASON_LOOK } from './dev-city-access/look'
import { JOBS, VIEWS, type View } from './dev-city-access/text'
import { useIndexOrder } from './dev-city-access/useIndexOrder'

/** The cities built are in scripts/city-access/cities. The page shows one until there are two. */
const CITY = 'prince-george'
const TITLE = 'City access'
const noop = () => {}

const VIEW_OPTIONS: { value: View; label: string }[] = [
  { value: 'access', label: 'Access' },
  { value: 'who', label: 'Who' },
  { value: 'help', label: 'Helps' },
  { value: 'build', label: 'Build' },
  { value: 'bus', label: 'Buses' },
]
const SEASON_OPTIONS: { value: Season; label: string }[] = [
  { value: 'usual', label: 'Clear streets' },
  { value: 'winter', label: 'After snow' },
]
const viewCodec: UrlCodec<View> = {
  encode: (view) => (view === 'access' ? null : view),
  decode: (raw) => VIEWS.find((view) => view === raw) ?? 'access',
}
const textCodec: UrlCodec<string> = { encode: (value) => value || null, decode: (raw) => raw ?? '' }
const seasonCodec: UrlCodec<Season> = {
  encode: (season) => (season === 'usual' ? null : season),
  decode: (raw) => (raw === 'winter' ? raw : 'usual'),
}
/** On unless the link says 0. */
const onCodec: UrlCodec<boolean> = { encode: (on) => (on ? null : '0'), decode: (raw) => raw !== '0' }
const limitCodec: UrlCodec<number> = {
  encode: (limit) => String(limit),
  decode: (raw) => Number(raw) || 45,
}
const countCodec: UrlCodec<number> = {
  encode: (count) => String(count),
  decode: (raw) => (raw && /^\d+$/.test(raw) ? Number(raw) : 10),
}

type BlockRow = {
  block: number
  id: string
  area: string
  people: number
  minutes: number | null
  help: string
  center: [number, number]
}
const blockColumns = [
  textColumn<BlockRow>('area', 'Neighbourhood', (row) => row.area),
  textColumn<BlockRow>('id', 'Census block', (row) => row.id),
  numberColumn<BlockRow>('people', 'People', (row) => row.people),
  numberColumn<BlockRow>('minutes', 'Quickest trip (min)', (row) => row.minutes),
  textColumn<BlockRow>('help', 'What would help', (row) => row.help),
]

type JobRow = Pick<BlockRow, 'block' | 'id' | 'area' | 'people' | 'center'> & { jobs: number; share: number }
const jobColumns = [
  textColumn<JobRow>('area', 'Neighbourhood', (row) => row.area),
  textColumn<JobRow>('id', 'Census block', (row) => row.id),
  numberColumn<JobRow>('people', 'People', (row) => row.people),
  numberColumn<JobRow>('jobs', 'Jobs in reach', (row) => row.jobs),
  numberColumn<JobRow>('share', 'Share of jobs (%)', (row) => row.share),
]
const routeColumns = [
  textColumn<BusRoute>('number', 'Route', (row) => row.number),
  textColumn<BusRoute>('name', 'Name', (row) => row.name),
  numberColumn<BusRoute>('daily', 'Boardings a weekday, 2019', (row) => row.daily),
  numberColumn<BusRoute>('perTrip', 'Boardings a trip', (row) => row.perTrip),
  numberColumn<BusRoute>('perTripTarget', 'Target a trip', (row) => row.perTripTarget),
  numberColumn<BusRoute>('perHour', 'Boardings an hour', (row) => row.perHour),
  numberColumn<BusRoute>('perHourTarget', 'Target an hour', (row) => row.perHourTarget),
  numberColumn<BusRoute>('then', 'Trips a weekday, 2019 (about)', tripsThen),
  numberColumn<BusRoute>('trips', 'Trips a weekday now', (row) => row.trips),
]

export default function DevCityAccess() {
  useDocumentTitle(`${TITLE} · PGMaps`)
  const { data, loading, error, retry } = useFetchData<CityAccess>(withBase(`/data/city-access/${CITY}.json`))
  if (data) return <CityPage city={data} />
  return (
    <div className="p-6">
      <ListState
        loading={loading}
        loadingLabel="Loading Prince George…"
        empty={!!error}
        emptyLabel="The city’s access figures could not be loaded."
      />
      {error && <TextButton onClick={retry}>Try again</TextButton>}
    </div>
  )
}

function CityPage({ city }: { city: CityAccess }) {
  const [chosenView, setView] = useUrlState('view', viewCodec)
  const [service, setService] = useUrlState('service', textCodec)
  const [within, setWithin] = useUrlState('within', limitCodec)
  const [route, setRoute] = useUrlState('route', textCodec)
  const [season, setSeason] = useUrlState('season', seasonCodec)
  const [bus, setBus] = useUrlState('bus', onCodec)
  const [cycle, setCycle] = useUrlState('cycle', onCodec)
  const [goalId, setGoal] = useUrlState('goal', textCodec)
  const [count, setCount] = useUrlState('links', countCodec)
  const [block, setBlock] = useState<number | null>(null)
  const [link, setLink] = useState<number | null>(null)
  const sketch = useMapSketch()
  const toJobs = service === JOBS
  // Jobs have no standard to fall short of, so nothing says what would help.
  const view = toJobs && chosenView === 'help' ? 'access' : chosenView
  const onBlocks = view !== 'build' && view !== 'bus'
  const limit = city.jobs.limits.includes(within) ? within : Math.max(...city.jobs.limits)
  const drawing = view === 'build' && sketch.state.mode !== 'idle'

  const modes = useMemo((): Modes => ({ walk: true, bus, cycle }), [bus, cycle])
  const need = useMemo(() => needOf(city, service, modes, season), [city, service, modes, season])
  const jobs = useMemo(
    () => (toJobs ? { reached: jobsReached(city.jobs, season, limit, modes), limit } : null),
    [toJobs, city, season, limit, modes],
  )
  const standard = city.links.goals.find(({ id }) => id === goalId) ?? city.links.goals[0]
  const { index, weighed, choose } = useIndex(city, view === 'build')
  const byIndex = useIndexOrder(city, standard, weighed?.weights ?? null)
  const goal = byIndex.goal ?? standard
  const built = Math.min(count, goal.steps.length)
  const order = useMemo(() => new Map(goal.steps.map((step, place) => [step.link, place])), [goal])

  const blockSource = useMemo(
    () =>
      defineTableSource<BlockRow>({
        id: 'blocks',
        label: `Blocks: ${need.label.toLowerCase()}`,
        rows: city.blocks.id.map((id, i) => ({
          block: i,
          id,
          area: city.blocks.area[i],
          people: city.blocks.people[i],
          minutes: Number.isFinite(need.minutes[i]) ? need.minutes[i] : null,
          help: REASON_LOOK[need.reason[i]].label,
          center: city.blocks.center[i],
        })),
        columns: blockColumns,
        getRowId: (row) => row.id,
        getRowCenter: (row) => row.center,
      }),
    [city, need],
  )
  const jobSource = useMemo(
    () =>
      jobs &&
      defineTableSource<JobRow>({
        id: 'jobs',
        label: `Blocks: jobs within ${jobs.limit} minutes`,
        rows: city.blocks.id.map((id, i) => ({
          block: i,
          id,
          area: city.blocks.area[i],
          people: city.blocks.people[i],
          jobs: jobs.reached[i],
          share: Math.round((jobs.reached[i] / city.jobs.total) * 100),
          center: city.blocks.center[i],
        })),
        columns: jobColumns,
        getRowId: (row) => row.id,
        getRowCenter: (row) => row.center,
      }),
    [city, jobs],
  )
  const routeSource = useMemo(
    () =>
      defineTableSource<BusRoute>({
        id: 'routes',
        label: 'Bus routes',
        shape: 'line',
        rows: city.buses.routes,
        columns: routeColumns,
        getRowId: (row) => row.number,
      }),
    [city],
  )
  // The table lists what the map shades. The build order is a list of its own, in the panel.
  const sources = useMemo(
    () => (view === 'build' ? [] : view === 'bus' ? [routeSource] : [jobSource ?? blockSource]),
    [view, blockSource, jobSource, routeSource],
  )
  const selectRow = useCallback(
    (row: BlockRow | JobRow | BusRoute) => ('number' in row ? setRoute(row.number) : setBlock(row.block)),
    [setRoute],
  )
  const selectedBlockId = block === null ? null : city.blocks.id[block]
  const table = useMapTable({
    sources,
    selectedRowId: view === 'bus' ? route || null : selectedBlockId,
    onSelectRow: selectRow,
  })

  const views = VIEW_OPTIONS.map((option) =>
    option.value === 'help' && toJobs ? { ...option, disabled: true, title: 'Not worked out for jobs' } : option,
  )
  const panelProps = { city, need, modes, season }
  const jobProps = { city, modes, season, limit }
  const subtitle = `${city.name} · without a car`
  const labMeasure = cityMeasureKey(toJobs ? { jobsWithin: limit } : need.id, modes, season)
  return (
    <MapSectionLayout
      table={table}
      desktopSidebarWidth={400}
      mobileInitialSheetState="half"
      showMobilePeek
      mobilePeekTitle={TITLE}
      mobilePeekSubtitle={subtitle}
      sidebar={
        <MapSidebarShell
          title={TITLE}
          subtitle={subtitle}
          icon={MapPinned}
          density="compact"
          className={MAP_SIDEBAR_CLASS}
        >
          <SidebarSection className="space-y-3">
            <SegmentedControl label="View" value={view} options={views} onChange={setView} />
            {onBlocks && (
              <>
                <SelectField
                  label="Getting to"
                  value={toJobs ? JOBS : need.id}
                  onChange={(event) => setService(event.target.value)}
                >
                  <option value={EVERYDAY}>All three everyday services</option>
                  {city.services.map(({ id, label }) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                  <option value={JOBS}>Jobs</option>
                </SelectField>
                {toJobs && (
                  <SegmentedControl
                    label="Within"
                    value={String(limit)}
                    options={city.jobs.limits.map((minutes) => ({
                      value: String(minutes),
                      label: `${minutes} minutes`,
                    }))}
                    onChange={(minutes) => setWithin(Number(minutes))}
                  />
                )}
                <SegmentedControl label="Streets" value={season} options={SEASON_OPTIONS} onChange={setSeason} />
                <div className="grid grid-cols-2 gap-3">
                  <CheckboxField label="Count the bus" checked={bus} onCheckedChange={setBus} />
                  <CheckboxField label="Count cycling" checked={cycle} onCheckedChange={setCycle} />
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  Walking always counts. Leave cycling out for anyone who does not ride.{' '}
                  {season === 'winter' &&
                    'After snow, the main streets are ploughed and the side streets and paths are not.'}
                </p>
                {labMeasure && <CompareInLab set={CITY_ACCESS_MEASURES} measure={labMeasure} />}
              </>
            )}
          </SidebarSection>
          {block !== null && onBlocks && (
            <>
              {toJobs ? (
                <JobsBlock city={city} block={block} season={season} />
              ) : (
                <BlockDetails city={city} block={block} modes={modes} season={season} />
              )}
              <SidebarSection>
                <TextButton onClick={() => setBlock(null)}>Back to the whole city</TextButton>
              </SidebarSection>
            </>
          )}
          {block === null &&
            view === 'access' &&
            (toJobs ? <JobsPanel {...jobProps} /> : <AccessPanel {...panelProps} onNeed={setService} />)}
          {block === null && view === 'who' && (toJobs ? <JobsWho {...jobProps} /> : <WhoPanel {...panelProps} />)}
          {block === null && view === 'help' && <HelpPanel {...panelProps} />}
          {view === 'bus' && <BusPanel city={city} selected={route || null} onRoute={(next) => setRoute(next ?? '')} />}
          {view !== 'build' && <Method city={city} />}
          {view === 'build' && (
            <BuildPanel
              city={city}
              goal={goal}
              built={built}
              selected={link}
              onGoal={(id) => {
                setLink(null)
                setGoal(id)
              }}
              onBuilt={setCount}
              onDraw={() => sketch.start('line')}
              standard={byIndex.goal && standard}
              index={
                <IndexChoice
                  index={index}
                  without={weighed?.without ?? 0}
                  working={index !== null && !byIndex.goal && !byIndex.failed}
                  failed={byIndex.failed}
                  onLow={(low) => choose({ indexLow: low ? '1' : null })}
                  onClear={() => choose(NO_AREA_SCORES)}
                />
              }
              onLink={(next) => {
                setLink(next)
                const place = order.get(next)
                if (place !== undefined && place >= built) setCount(place + 1)
              }}
            >
              <Method city={city} />
            </BuildPanel>
          )}
        </MapSidebarShell>
      }
    >
      <CityMap
        city={city}
        view={view}
        need={need}
        jobs={jobs}
        route={route || null}
        onRoute={setRoute}
        order={order}
        built={built}
        selectedBlock={onBlocks ? block : null}
        selectedLink={link}
        onBlock={setBlock}
        onLink={drawing ? noop : setLink}
        deferResize={table.deferResize}
      >
        <MapTableBridge table={table} />
        {drawing && (
          <>
            <MapSketch sketch={sketch} testId="own-link" />
            <DrawLink
              city={city}
              goal={goal}
              built={built}
              weights={byIndex.goal && weighed!.weights}
              sketch={sketch}
              onClose={sketch.clear}
            />
          </>
        )}
      </CityMap>
    </MapSectionLayout>
  )
}

/** The index from the Index Lab the build order goes by, held in the link. */
function useIndex(city: CityAccess, wanted: boolean) {
  const [params] = useSearchParams()
  const choose = useSetUrlParams()
  const [packed, title, lab, low] = AREA_SCORE_PARAMS.map((name) => params.get(name))
  const index = useMemo(() => {
    const held = new Map([packed, title, lab, low].map((value, i) => [AREA_SCORE_PARAMS[i] as string, value]))
    const areas = scoredAreas(city.blocks)
    return wanted
      ? readAreaScores({ get: (name) => held.get(name) ?? null }, { da: areas.da.length, db: areas.db.length })
      : null
  }, [city, wanted, packed, title, lab, low])
  const weighed = useMemo(() => index && indexWeights(city.blocks, index), [city, index])
  return { index, weighed, choose }
}

function Method({ city: { built, blocks } }: { city: CityAccess }) {
  const people = blocks.people.reduce((sum, count) => sum + count, 0)
  return (
    <CollapsibleSection
      label="How it is worked out"
      contentClassName="space-y-2 px-3 pb-3 text-xs leading-5 text-muted-foreground"
    >
      <NumberKinds
        recorded="People, jobs by census tract, bus riders in 2019, streets, bus timetable, school catchments, proposed links, crashes"
        estimated="Where jobs are inside a tract, travel times, who misses out, the build order"
        assumed="Traffic, crossing waits, walking and riding speeds, how much snow slows them"
      />
      <p>
        Trips start from up to five street points in each of {formatNumber(blocks.id.length)} census blocks, home to{' '}
        {formatNumber(people)} people. Walking is {built.walkKmh} km/h. Bus trips use the timetable for{' '}
        {built.timetable}, and the figure is the usual wait: the middle time over every minute from{' '}
        {built.windows.offpeak}, or {built.windows.peak} for schools and campuses.
      </p>
      <p>
        Cycling is {built.cycleKmh} km/h with {built.climbSecondsPerMetre} seconds added for each metre climbed. Calm
        cycling rides quiet streets, paths and collectors with a painted lane, and walks the bike along the rest.
      </p>
      <p>
        Crossing a busy street costs the usual wait at a signal, a marked crossing or a gap in traffic, from assumed
        traffic. After snow, walking and cycling are slower, more so off the streets the city ploughs first, and paths
        cannot be ridden. Buses are taken to keep to the timetable. How much slower is an assumption, not a measurement.
      </p>
      <p>
        A clinic open to anyone sees people without a family doctor: the Urgent and Primary Care Centre and the Salveo
        walk-in. Family doctors’ clinics are listed apart, since the ones that say so are not taking patients. Children
        go to the school whose catchment they live in, or the nearest where the city’s map shows none. Superstore and
        grocery chains count as supermarkets; Walmart, Costco and corner stores do not.
      </p>
      <p>
        Jobs are people with a usual place of work, counted where they work, so those who work from home or on the road
        are left out. Each census tract’s jobs are shared among its licensed businesses by their staff and its schools
        by their size, and what is left goes to the large public employers there. A job is in reach by bus when at least
        half of the minutes to leave between {built.windows.peak} get there in time.
      </p>
      <p>
        The range beside a share is the least and most of {built.shareRuns} runs with other walking and cycling speeds,
        crossing waits and speeds on snow. It does not cover a timetable that is not kept.
      </p>
      <p>
        The build order was worked out again {built.tests.runs} times with other speeds, waits, costs and choices of
        what counts. A firm link is among the first {built.tests.first} in at least 80% of them.
      </p>
      <p>
        {built.census}. Streets: {built.streets}. Links: {built.links}. Crashes: {built.crashes}.{' '}
        <DataRelease release={built.release} path={`/data/city-access/${CITY}.json`} />
      </p>
      <p>
        The approach follows <ExternalLink href="https://www.betterplaces.auckland.ac.nz/">TEAM and SPAN</ExternalLink>{' '}
        by the Better Places Lab, University of Auckland, worked out again from their published descriptions.
      </p>
    </CollapsibleSection>
  )
}
