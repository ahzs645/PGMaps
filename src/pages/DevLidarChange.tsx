import { ForestCrownReview } from '@/components/ui/forest-crown-review'
import { surveyCrowns } from '@/lib/forestry/crowns'
import { useTileReview } from './dev-lidar/change/useTileReview'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { SurveyEvidence } from './dev-lidar/change/SurveyEvidence'
import { crownDemos, timeDemoFor, timeDemos } from './dev-lidar/change/demos'
import { CrownComparison } from './dev-lidar/change/CrownComparison'
import { dates, isMetric, spectralDay } from './dev-lidar/change/observations'
import { SentinelComparison, ModelDates } from './dev-lidar/change/SentinelComparison'
import { ForestScenarioControls } from '@/components/ui/forest-scenario-controls'
import { readScenario } from '@/lib/forestry/forestSimulation'
import { ForestRendererControls } from '@/components/ui/forest-renderer-controls'
import type { TreeDisplay } from './dev-lidar/change/useSurveyMaps'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowLeftRight, ScanLine, Trees } from 'lucide-react'
import { MAP_SIDEBAR_CLASS, MapSectionLayout } from '@/components/layout/MapSectionLayout'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { CollapsibleSection, InlineAlert, MapSidebarShell, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import { Evidence } from './dev-lidar/change/Analysis'
import { useFetchData } from '@/hooks/useFetchData'
import { decodeLandscape, imageOf, observations, withImage } from './dev-lidar/change/landscape'
import type { Destination, Visit } from './dev-lidar/change/useSurveyMaps'
import { CompareMap } from './dev-lidar/change/CompareMap'
import { SurveyStats } from './dev-lidar/change/SurveyStats'
import {
  flights,
  decodeTile,
  parseScene,
  sceneParams,
  sites,
  surfaces,
  type Flight,
  type Mode,
  type Pair,
  type Site,
  type Surface,
  type View,
} from './dev-lidar/change/surveys'

function ViewPicker({ label, view, change }: { label: string; view: View; change: (v: View) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <SelectField
        label={label + ' survey'}
        disabled={view.surface === 'change' || view.surface === 'photo'}
        value={view.surface === 'change' ? 'both' : view.flight}
        onChange={(e) => change({ ...view, flight: Number(e.target.value) as Flight })}
      >
        {view.surface === 'change' ? (
          <option value="both">Both dates</option>
        ) : (
          flights.map((f, i) => (
            <option key={i} value={i}>
              {f.label}
            </option>
          ))
        )}
      </SelectField>
      <SelectField
        label={label + ' layer'}
        value={view.surface}
        onChange={(e) => change({ ...view, surface: e.target.value as Surface })}
      >
        {Object.entries(surfaces).map(([key, title]) => (
          <option key={key} value={key}>
            {title}
          </option>
        ))}
      </SelectField>
      {(view.surface === 'trees' || view.surface === 'fit') && (
        <SegmentedControl
          className="col-span-2"
          size="sm"
          label={label + ' crown model'}
          value={view.crowns ?? 'fitted'}
          options={
            [
              { label: 'Original peaks', value: 'original' },
              { label: 'Fitted crowns', value: 'fitted' },
              { label: 'Asymmetric', value: 'asymmetric' },
              { label: 'Reviewed', value: 'reviewed' },
            ] as const
          }
          onChange={(crowns) => change({ ...view, crowns })}
        />
      )}
      {isMetric(view.surface) && view.surface !== 'dnbr' && view.surface !== 'recovery' && (
        <div className="col-span-2">
          <SelectField
            label={label + ' Sentinel date'}
            value={spectralDay(view)}
            onChange={(e) => change({ ...view, spectral: e.target.value })}
          >
            {dates.map((day) => (
              <option key={day} value={day}>
                {day}
              </option>
            ))}
          </SelectField>
        </div>
      )}
      {(view.surface === 'landscape' || view.surface === 'photo') && (
        <div className="col-span-2">
          <SelectField
            label={label + ' imagery'}
            value={imageOf(view)}
            onChange={(e) => change(withImage(view, e.target.value))}
          >
            {observations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </SelectField>
        </div>
      )}
    </div>
  )
}

function useStudy(id: Site, enabled: boolean) {
  return useFetchData('/data/lidar/plumas/' + id + '.json.gz', {
    enabled,
    transform: (value) => decodeTile(id, value as Parameters<typeof decodeTile>[1]),
  })
}

export default function DevLidarChange() {
  const [params, setParams] = useSearchParams()
  const { site, pair, mode } = parseScene(params)
  const temporal = timeDemoFor(pair)
  const harvest = pair.some((v) => v.harvest)
  const preload = pair.some((v) => v.surface === 'landscape' || v.surface === 'photo')
  const forest = useStudy('forest', site === 'forest' || preload)
  const hillside = useStudy('hillside', site === 'hillside' || preload)
  const open = useStudy('open', site === 'open' || preload)
  const { data: source, error, retry } = { forest, hillside, open }[site]
  const { tile, reviews } = useTileReview(source)
  const [reviewFlight, selectReviewFlight] = useState<Flight>(pair[0].flight)
  const [display, setDisplay] = useState<TreeDisplay>(() => ({
    renderer: ['smartimposter', 'compare'].includes(params.get('renderer') ?? '') ? 'smartimposter' : 'native',
    compare: params.get('renderer') === 'compare' && mode !== 'single',
    groundCover: params.get('cover') === '1',
    scenario: readScenario({
      sentinel: params.get('sentinel') === '1',
      preset: params.get('preset') ?? undefined,
      mortalityPercent: Number(params.get('mortality')),
      years: Number(params.get('years') ?? 10),
    }),
    generated: params.get('branches') !== '0',
    dots: params.get('dots') === '1',
    inspect:
      params.get('inspect') === 'owners'
        ? 'owners'
        : params.get('inspect') === 'change'
          ? 'change'
          : params.get('inspect') === 'crowns'
            ? 'crowns'
            : 'returns',
  }))
  const visible = mode === 'single' ? [pair[0]] : pair
  const canInspect = display.renderer === 'native' || !visible.some((v) => v.surface === 'trees')
  const canCompare =
    visible.length === 2 &&
    visible.every((v) => v.surface === 'landscape' || v.surface === 'trees') &&
    pair[0].flight !== pair[1].flight
  const inspect = !canInspect || (display.inspect === 'change' && !canCompare) ? 'returns' : display.inspect
  const [interval, setIntervalMode] = useState(() =>
    temporal?.id === 'recovery' || pair.some((v) => v.surface === 'recovery')
      ? 'recovery'
      : (temporal && temporal.id !== 'wildfire') || pair.some((v) => v.surface === 'ndvi' || v.surface === 'trees')
        ? 'survey'
        : 'burn',
  )
  const [auto, setAuto] = useState(params.has('detail') ? params.get('detail') !== '0' : !temporal)
  const atlas = useFetchData('/data/lidar/plumas/landscape.json.gz', {
    transform: (x) => decodeLandscape(x as Parameters<typeof decodeLandscape>[0]),
  })
  const region = atlas.data ?? undefined
  // Keep the landscape and both WebGL contexts alive while a new detail request resolves.
  const renderTile = tile ?? (region && preload ? (forest.data ?? hillside.data ?? open.data) : null)
  const [visit, move] = useState<Visit>(() =>
    params.has('camera')
      ? { destination: 'restore', camera: params.get('camera')! }
      : {
          destination:
            !temporal && !harvest && !display.dots && (pair[0].surface === 'landscape' || pair[0].surface === 'photo')
              ? 'overview'
              : 'site',
        },
  )
  const [tour, setTour] = useState(-1)
  const [fireDay, fire] = useState<number | null>(() => {
    const day = Number(params.get('burn'))
    return Number.isInteger(day) && day >= 194 && day <= 273 ? day : null
  })
  const [snap, collapse] = useState(0)
  const go = (destination: Destination, target: Site = site) => {
    move({ destination, site: target })
    collapse((n) => n + 1)
  }
  const changeSite = (id: Site, preserve = false) => {
    go(preserve ? 'continue' : 'site', id)
    setParams(sceneParams(id, pair, mode), { replace: true })
  }
  const overview = () => {
    fire(null)
    setParams(
      sceneParams(
        site,
        [
          { surface: 'landscape', flight: 0, image: '2020' },
          { surface: 'landscape', flight: 1, image: '2022' },
        ],
        'split',
      ),
      { replace: true },
    )
    go('overview')
  }
  const event = () => {
    fire(201)
    setParams(
      sceneParams(
        site,
        [
          { surface: 'photo', image: '2021-06-18', flight: 0 },
          { surface: 'photo', image: '2021-09-21', flight: 1 },
        ],
        'single',
      ),
      { replace: true },
    )
    go('overview')
  }
  const steps = [
    ['Two summers', 'Compare 2020 and 2022 aerial imagery. Each side identifies the LiDAR used for its trees.'],
    ['Look closer', 'Photo colours come from the selected image. The 3D structure comes from the laser returns.'],
    ['Height change', 'Select a 1 m cell to see both maxima. Red indicates lower returns in 2021.'],
    ['Understorey', 'Compare infrared and estimated low vegetation. Branches, grasses and regrowth can qualify.'],
    ['Burn dates', 'Play the regional detection timeline. Each satellite pixel covers several study tiles.'],
  ]
  const tourStep = (i: number) => {
    setTour(i)
    fire(null)
    if (i === 0) overview()
    if (i === 1) {
      setPair([
        { surface: 'rgb', flight: 0 },
        { surface: 'rgb', flight: 1 },
      ])
      go('site')
    }
    if (i === 2) {
      setPair([
        { surface: 'height', flight: 0 },
        { surface: 'change', flight: 1 },
      ])
      go('top')
    }
    if (i === 3) {
      setParams(
        sceneParams(
          'open',
          [
            { surface: 'infrared', flight: 0 },
            { surface: 'shrubs', flight: 0 },
          ],
          'split',
        ),
        { replace: true },
      )
      go('top', 'open')
    }
    if (i === 4) event()
  }
  const labels =
    mode === 'single'
      ? ['Visible', 'Hidden']
      : mode === 'lens'
        ? ['Outside', 'Inside']
        : mode === 'replay'
          ? ['A', 'B']
          : ['Left', 'Right']
  const setPair = (next: Pair) => {
    fire(null)
    if (
      preload &&
      next.some((v, i) => v.surface !== pair[i].surface && v.surface !== 'landscape' && v.surface !== 'photo')
    )
      go('site')
    setParams(sceneParams(site, next, tour >= 0 ? 'split' : mode), { replace: true })
  }
  const setMode = (value: Mode) => {
    fire(null)
    if (value === 'single') setDisplay((current) => ({ ...current, compare: false }))
    setParams(sceneParams(site, pair, value), { replace: true })
  }
  const compare = (next: Pair) => {
    fire(null)
    setTour(-1)
    setDisplay({ ...display, compare: false })
    setParams(sceneParams(site, next, 'split'), { replace: true })
    go(next[0].surface === 'fit' ? 'top' : 'site')
  }
  const inspectTree = ({ x, y, height }: { x: number; y: number; height: number | null }, acrossDates: boolean) => {
    fire(null)
    setTour(-1)
    setAuto(false)
    setDisplay({
      ...display,
      renderer: 'native',
      generated: true,
      compare: false,
      dots: true,
      inspect: 'owners',
      scenario: readScenario(),
    })
    const pair: Pair = [
      { surface: 'trees', flight: acrossDates ? 0 : reviewFlight, crowns: acrossDates ? 'reviewed' : 'asymmetric' },
      { surface: 'trees', flight: acrossDates ? 1 : reviewFlight, crowns: 'reviewed' },
    ]
    setParams(sceneParams(site, pair, 'split'), { replace: true })
    move({ destination: 'candidate', site, location: [x, y, height ?? 10] })
    collapse((n) => n + 1)
  }
  const show = (surface: Surface) =>
    setPair([
      { ...pair[0], surface },
      { ...pair[1], surface },
    ])
  useDocumentTitle('Compare LiDAR surveys · PGMaps Dev')
  const sidebar = (
    <MapSidebarShell
      title="LiDAR change"
      subtitle="Plumas County, CA · USGS 3DEP"
      icon={Trees}
      className={MAP_SIDEBAR_CLASS}
      actions={
        <Button asChild variant="ghost" size="icon">
          <Link to="/dev/lidar/" aria-label="LiDAR tools" title="LiDAR tools">
            <ArrowLeft />
          </Link>
        </Button>
      }
    >
      <SidebarSection>
        <div className="mb-3 space-y-2">
          <p className="text-sm font-medium">Compare over time</p>
          <SegmentedControl
            size="sm"
            label="Time comparison"
            value={temporal?.id ?? ''}
            options={timeDemos.map(({ id, label, note }) => ({ value: id, label, title: note }))}
            onChange={(id) => {
              setTour(-1)
              fire(null)
              setAuto(false)
              setIntervalMode(id === 'wildfire' ? 'burn' : id === 'recovery' ? 'recovery' : 'survey')
              setDisplay({ ...display, renderer: 'native', compare: false, scenario: readScenario() })
              setParams({ site, demo: id, mode: mode === 'single' ? 'split' : mode }, { replace: true })
              if (visit.destination === 'overview') go('site')
              else collapse((n) => n + 1)
            }}
          />
          {temporal && <p className="text-xs leading-relaxed text-muted-foreground">{temporal.note}</p>}
        </div>
        <div className="mb-3">
          <SelectField
            label="Saved demos"
            value={crownDemos.find((d) => d.id === params.get('demo'))?.id ?? ''}
            onChange={(e) => {
              setTour(-1)
              fire(null)
              setAuto(true)
              setIntervalMode('survey')
              setDisplay({
                renderer: 'native',
                generated: true,
                groundCover: false,
                dots: false,
                inspect: 'returns',
                compare: false,
                scenario: readScenario(),
              })
              setParams({ demo: e.target.value }, { replace: true })
              go('site', 'forest')
            }}
          >
            <option value="" disabled>
              Choose a Plumas comparison…
            </option>
            {crownDemos.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <SelectField label="Study tile · 200 × 200 m" value={site} onChange={(e) => changeSite(e.target.value as Site)}>
          {Object.entries(sites).map(([id, s]) => (
            <option key={id} value={id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <div className="mt-3 grid grid-cols-3 gap-1">
          <Button size="sm" variant="outline" onClick={overview} disabled={!region}>
            Landscape
          </Button>
          <Button size="sm" variant="outline" onClick={event} disabled={!region}>
            Burn dates
          </Button>
          <Button size="sm" variant="outline" onClick={() => tourStep(0)} disabled={!region}>
            Tour
          </Button>
        </div>
        {atlas.error && (
          <InlineAlert tone="error">
            Landscape data unavailable.{' '}
            <Button size="sm" onClick={atlas.retry}>
              Retry layers
            </Button>
          </InlineAlert>
        )}
      </SidebarSection>
      {source && source.scans.some((scan) => scan.proposals.length > 0) && (
        <CollapsibleSection label="Review missing trees" contentClassName="px-3 pb-4">
          <div className="space-y-2">
            <SegmentedControl
              size="sm"
              label="Review survey"
              value={String(reviewFlight)}
              onChange={(v) => selectReviewFlight(v === '0' ? 0 : 1)}
              options={flights.map(({ label }, i) => ({ label, value: String(i) }))}
            />
            <ForestCrownReview
              key={reviews[reviewFlight].id}
              scan={source.scans[reviewFlight]}
              other={source.scans[reviewFlight === 0 ? 1 : 0].proposals}
              baseline={surveyCrowns(source.scans[reviewFlight]).asymmetric.trees}
              state={reviews[reviewFlight]}
              focus={inspectTree}
            />
          </div>
        </CollapsibleSection>
      )}
      <SidebarSection
        title="Compare"
        icon={ScanLine}
        actions={
          <Button variant="outline" size="sm" onClick={() => setPair([pair[1], pair[0]])}>
            <ArrowLeftRight />
            Swap
          </Button>
        }
      >
        <div className="space-y-3">
          <SegmentedControl
            label="Comparison mode"
            value={mode}
            options={[
              { label: 'Single', value: 'single' },
              { label: 'Split', value: 'split' },
              { label: 'Lens', value: 'lens' },
              { label: 'Replay', value: 'replay' },
            ]}
            onChange={setMode}
          />
          <ViewPicker label={labels[0]} view={pair[0]} change={(v) => setPair([v, pair[1]])} />
          {mode !== 'single' && <ViewPicker label={labels[1]} view={pair[1]} change={(v) => setPair([pair[0], v])} />}
          <SegmentedControl
            label="Set both layers"
            size="sm"
            value={pair[0].surface === pair[1].surface ? pair[0].surface : ''}
            options={
              [
                { label: 'Points', value: 'points' },
                { label: 'Trees', value: 'trees' },
                { label: 'Height', value: 'height' },
                { label: 'Low', value: 'low' },
              ] as const
            }
            onChange={(s) => {
              if (s) {
                fire(null)
                show(s)
                go('site')
              }
            }}
          />
          {visible.some((v) => v.surface === 'trees' || v.surface === 'landscape') && (
            <div className="space-y-2">
              {pair.some((v) => v.surface === 'trees') && (
                <ForestRendererControls
                  value={display}
                  observations={<ModelDates views={mode === 'single' ? [pair[0]] : pair} site={site} />}
                  comparing={display.compare && mode !== 'single'}
                  change={(value, compare = false) =>
                    setDisplay({
                      ...display,
                      ...value,
                      compare,
                    })
                  }
                  compare={() => {
                    const view = { ...pair[0], surface: 'trees' as const }
                    setDisplay({ ...display, renderer: 'smartimposter', compare: true })
                    setParams(sceneParams(site, [view, view], 'split'), { replace: true })
                    fire(null)
                  }}
                />
              )}
              {!pair.some((v) => v.surface === 'trees') && (
                <ForestScenarioControls
                  scenario={display.scenario}
                  observations={<ModelDates views={mode === 'single' ? [pair[0]] : pair} site={site} />}
                  change={(scenario) => setDisplay({ ...display, scenario })}
                />
              )}
              {(display.renderer === 'native' || display.compare || pair.some((v) => v.surface === 'landscape')) && (
                <ToggleRow
                  label="3D branches up close"
                  active={display.generated}
                  onClick={() => setDisplay({ ...display, generated: !display.generated })}
                  tone="teal"
                />
              )}
              <ToggleRow
                label="Show LiDAR dots on trees"
                active={display.dots}
                onClick={() => {
                  if (!display.dots && visit.destination === 'overview') go('site')
                  setDisplay({ ...display, dots: !display.dots })
                }}
                tone="teal"
              />
              {display.dots
                ? tile && (
                    <SurveyEvidence
                      tile={tile}
                      views={visible}
                      labels={labels}
                      inspect={inspect}
                      canCompare={canCompare}
                      change={canInspect ? (value) => setDisplay({ ...display, inspect: value }) : undefined}
                    />
                  )
                : !harvest &&
                  (display.renderer === 'native' || preload) && (
                    <ToggleRow
                      label="Show points when zoomed in"
                      active={auto}
                      onClick={() => setAuto(!auto)}
                      tone="teal"
                    />
                  )}
            </div>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {mode === 'single'
              ? 'Use Swap to show the other view.'
              : mode === 'split'
                ? 'Drag the divider to compare surveys.'
                : mode === 'lens'
                  ? 'Move the lens to reveal the inside layer.'
                  : 'Press play to alternate between A and B.'}{' '}
            Select 2D to inspect a cell. <span className="hidden md:inline">Right-drag to orbit.</span>
          </p>
        </div>
      </SidebarSection>
      {tile && <CrownComparison tile={tile} pair={pair} compare={compare} />}
      {tile && <SentinelComparison mode={interval} setMode={setIntervalMode} tile={tile} compare={compare} />}
      {tile && <SurveyStats tile={tile} />}
      {tile && region && <Evidence tile={tile} region={region} />}
    </MapSidebarShell>
  )
  return (
    <MapSectionLayout
      sidebar={sidebar}
      desktopSidebarWidth={356}
      mobileSnapTo="collapsed"
      mobileSnapKey={site + snap}
      mobilePeekTitle={'LiDAR change · ' + sites[site].name}
      mobilePeekSubtitle="Choose a tile, surveys and layers"
    >
      <main
        aria-label="LiDAR survey comparison"
        className="absolute inset-0 bg-[#101e24] max-md:bottom-[92px] max-md:top-[calc(3.5rem+env(safe-area-inset-top))]"
      >
        {renderTile ? (
          <div className="flex size-full flex-col">
            {!tile && (
              <InlineAlert tone={error ? 'error' : undefined} loading={!error}>
                {error ? (
                  <>
                    {sites[site].name} detail unavailable.{' '}
                    <Button size="sm" onClick={retry}>
                      Retry
                    </Button>
                  </>
                ) : (
                  'Loading ' + sites[site].name + '…'
                )}
              </InlineAlert>
            )}
            {tour >= 0 && (
              <div className="flex items-center gap-2 border-b bg-background p-2 text-xs">
                <div className="flex-1">
                  <strong>
                    {tour + 1}/5 · {steps[tour][0]}{' '}
                  </strong>
                  {steps[tour][1]}
                </div>
                {tour > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => tourStep(tour - 1)}>
                    Back
                  </Button>
                )}
                {tour < 4 && (
                  <Button size="sm" onClick={() => tourStep(tour + 1)}>
                    Next
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setTour(-1)}>
                  Exit
                </Button>
              </div>
            )}
            <div className="min-h-0 flex-1">
              <CompareMap
                tile={renderTile}
                mode={mode}
                pair={pair}
                auto={!!tile && !harvest && auto}
                display={{ ...display, dots: !!tile && display.dots, inspect }}
                region={region}
                visit={visit}
                go={go}
                changeSite={changeSite}
                setPair={setPair}
                fireDay={fireDay}
                fire={fire}
              />
            </div>
          </div>
        ) : (
          <div className="grid size-full place-items-center bg-background p-4">
            {error ? (
              <InlineAlert tone="error" title="Could not open the survey pair">
                <p>{error}</p>
                <Button size="sm" onClick={retry}>
                  Retry
                </Button>
              </InlineAlert>
            ) : (
              <InlineAlert loading>Loading the {sites[site].name.toLowerCase()} surveys…</InlineAlert>
            )}
          </div>
        )}
      </main>
    </MapSectionLayout>
  )
}
