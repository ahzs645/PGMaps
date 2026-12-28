import { tileStand, modelFor, addedColor, changeColors, missedColor, neutralColor, type Inspection } from './tileStand'
import { ForestCrownProfile } from '@/components/ui/forest-crown-profile'
import { crownAt } from '@/lib/forestry/crownProfile'
import { crownCell, surveyCrowns } from '@/lib/forestry/crowns'
import { indexValue } from '@/components/ui/forest-observations'
import { isMetric, metricLabel, metricGrid, plotOf, structurePlots } from './observations'
import { scenarioLabel, type ForestScenario } from '@/lib/forestry/forestSimulation'
import type { SmartStatus } from '@/lib/forestry/smartForest'
import { useClipboardText } from '@/hooks/useClipboardText'
import { useEffect, useMemo, useState, useRef } from 'react'
import { FileCode2, Minus, Plus, RotateCcw, Link2, PersonStanding, Mountain, Focus } from 'lucide-react'
import { MapComparison } from '@/components/ui/map-comparison'
import { ObservationTimeline } from '@/components/ui/observation-timeline'
import { EventProgression } from '@/components/ui/event-progression'
import { MapSiteMarkers } from '@/components/ui/map-site-markers'
import { encodeCamera, localFrame } from '@/lib/geo/sceneCamera'
import { observations, observation, imageOf, withImage, type Landscape } from './landscape'
import type { Destination, Visit } from './useSurveyMaps'
import { sites, type Site } from './surveys'
import { useSaveHtmlOf } from '@/components/ui/map-save-html'
import { carryWithMap } from '@/lib/mapHtml/carried'
import { surveyData } from '../carried'
import { MapGradientLegendItem, MapOverlay, MapSwatch, MapToolbarButton } from '@/components/ui/map-panels'
import { cellCenter, cellHeights, surfaces, viewLabel, type Mode, type Pair, type Tile, type View } from './surveys'
import {
  fitLegend,
  spectralColors,
  maskedColor,
  dotColor,
  returnMinimum,
  shrubLabels,
  shrubColors,
  deltaColors,
  groundColor,
  heightColors,
  lowColor,
} from './layers'
import { useSurveyMaps, type TreeDisplay } from './useSurveyMaps'

function modelLabel(v: View) {
  if (v.crowns === 'reviewed') return 'Reviewed crowns · local'
  if (v.crowns === 'asymmetric') return 'Asymmetric crowns'
  return v.crowns === 'original' ? 'Original peaks' : 'Fitted crowns'
}
function Label({
  tile,
  dots,
  view,
  side,
  mode,
  cloud,
  renderer,
  scenario,
}: {
  tile: Tile
  dots: boolean
  scenario?: ForestScenario
  renderer?: SmartStatus | 'native'
  cloud: boolean
  view: View
  mode: Mode
  side: 'left' | 'right'
}) {
  const stand =
    (dots || view.harvest) && (view.surface === 'landscape' || view.surface === 'trees')
      ? tileStand(tile.scans[view.flight], view)
      : null
  const counts = dots && stand?.evidence()
  /** What the engine leaves out or adds, or why the page's own trees stand instead. */
  const about =
    !renderer || renderer === 'native' || renderer.state === 'loading'
      ? null
      : renderer.state === 'ready'
        ? renderer.note
        : renderer.reason
  const aerial = view.surface === 'rgb' || view.surface === 'infrared' || view.surface === 'shrubs'
  return (
    <MapOverlay
      position={side === 'left' ? 'top-left' : 'top-right'}
      className="pointer-events-none px-3 py-2 text-xs max-sm:text-[10px] max-sm:max-w-[44%] shadow-md"
    >
      <div className="flex items-center gap-1.5 font-semibold">
        <span
          className={`size-2 rounded-full ${view.surface === 'change' ? 'bg-slate-500' : view.flight === 0 ? 'bg-teal-500' : 'bg-orange-500'}`}
        />
        {isMetric(view.surface)
          ? metricLabel(view)
          : isScene(view)
            ? observation(view).label
            : aerial
              ? observation({ flight: view.flight, surface: view.surface }).label
              : viewLabel(view)}
      </div>
      <div className="mt-0.5 text-muted-foreground">
        {mode === 'lens'
          ? side === 'left'
            ? 'Outside · '
            : 'Inside · '
          : mode === 'replay'
            ? side === 'left'
              ? 'A · '
              : 'B · '
            : ''}
        {view.surface === 'shrubs' ? (
          <>
            <span>{surfaces.shrubs}</span> · {view.flight ? '2021' : '2018'} LiDAR
          </>
        ) : isScene(view) || aerial ? (
          view.surface === 'photo' ? (
            'Imagery only'
          ) : (
            (cloud || view.surface === 'rgb' ? 'Points' : view.surface === 'infrared' ? 'Infrared' : 'Trees') +
            ' · ' +
            (view.flight ? '2021' : '2018') +
            ' LiDAR'
          )
        ) : view.surface === 'trees' ? (
          renderer === 'native' ? (
            'Native trees'
          ) : renderer?.state === 'ready' ? (
            'SmartImposter'
          ) : renderer?.state === 'loading' ? (
            'Loading WebGPU…'
          ) : renderer?.state === 'unavailable' ? (
            'Native · WebGPU unavailable'
          ) : renderer?.state === 'native' ? (
            'Native trees'
          ) : (
            'Modelled trees'
          )
        ) : (
          surfaces[view.surface]
        )}
      </div>
      {view.surface === 'trees' && about && <div className="mt-0.5 max-w-56 text-muted-foreground">{about}</div>}
      {(view.surface === 'trees' || view.surface === 'fit') && (
        <div className="mt-0.5 font-medium">{modelLabel(view)}</div>
      )}
      {stand && view.harvest && <div className="font-medium">Simulated cut · {stand.removed} removed</div>}
      {counts && stand && (
        <div className="tabular-nums">
          {(counts.tall + counts.low).toLocaleString('en-US')} dots · {stand.trees.length} crowns
        </div>
      )}
      {(view.surface === 'trees' || view.surface === 'landscape') && scenarioLabel(scenario) && (
        <div className="mt-0.5 text-muted-foreground">Scenario · {scenarioLabel(scenario)}</div>
      )}
    </MapOverlay>
  )
}
function Legend({ views, dots, inspect }: { views: View[]; dots: boolean; inspect: Inspection }) {
  const has = (layer: View['surface']) => views.some((v) => v.surface === layer)
  const showDots = dots && (has('trees') || has('landscape'))
  if (!showDots && views.every((v) => isScene(v) || v.surface === 'rgb')) return null
  return (
    <MapOverlay position="bottom-left" className="pointer-events-none w-48 max-sm:w-40 space-y-2 p-2 text-xs">
      {showDots && inspect === 'change' && (
        <div className="space-y-1">
          <p className="font-medium">Above the other survey</p>
          {changeColors.map((color, i) => (
            <p key={i} className="flex items-center gap-1">
              <MapSwatch color={'rgb(' + color.join(',') + ')'} /> {i ? '2021' : '2018'} higher by ≥5 m
            </p>
          ))}
          <p className="flex items-center gap-1">
            <MapSwatch color={'rgb(' + neutralColor.join(',') + ')'} /> Other returns
          </p>
        </div>
      )}
      {showDots && inspect === 'owners' && (
        <div>
          <p className="font-medium">3D point assignment</p>
          <p>Colour by tree · colours repeat</p>
          {views.some((v) => v.crowns === 'reviewed') && (
            <p className="flex items-center gap-1">
              <MapSwatch color={'rgb(' + addedColor.join(',') + ')'} />
              Accepted additions
            </p>
          )}
          <p className="flex items-center gap-1">
            <MapSwatch color={'rgb(' + neutralColor.join(',') + ')'} /> Unassigned
          </p>
        </div>
      )}
      {showDots && inspect === 'crowns' && (
        <div className="space-y-1">
          <p className="font-medium">LiDAR · study tile</p>
          <p className="flex items-center gap-1">
            <MapSwatch color={'rgb(' + dotColor.join(',') + ')'} /> &gt;5 m inside crown
          </p>
          <p className="flex items-center gap-1">
            <MapSwatch color={'rgb(' + missedColor.join(',') + ')'} /> &gt;5 m outside crowns
          </p>
          <p className="flex items-center gap-1">
            <MapSwatch color={'rgb(' + neutralColor.join(',') + ')'} /> 0.5–5 m
          </p>
        </div>
      )}
      {showDots && inspect === 'returns' && (
        <p className="flex items-center gap-1">
          <MapSwatch color={'rgb(' + dotColor.join(',') + ')'} /> LiDAR ≥ {returnMinimum} m above ground
        </p>
      )}
      {(has('points') || has('height')) && (
        <div className="space-y-1">
          Height above ground
          <div className="flex items-center gap-1">
            <MapSwatch color={groundColor} /> &lt;0.5 m
            <MapSwatch color={lowColor} className="ml-1" /> 0.5–5 m
          </div>
          <MapGradientLegendItem colors={heightColors} minLabel="&gt;5 m" maxLabel="35+ m" />
        </div>
      )}
      {views.some((v) => isMetric(v.surface)) && (
        <div className="space-y-1">
          Sentinel-2 · 20 m
          {views.some((v) => isMetric(v.surface) && v.surface !== 'dnbr') && (
            <MapGradientLegendItem colors={spectralColors} minLabel="Index ≤ −1" maxLabel="≥ +1" />
          )}
          {has('dnbr') && <MapGradientLegendItem colors={spectralColors} minLabel="dNBR ≥ +1" maxLabel="≤ −1" />}
          <p className="flex items-center gap-1">
            <MapSwatch color={'rgb(' + maskedColor.join(',') + ')'} /> Masked
          </p>
        </div>
      )}
      {has('change') && (
        <div className="space-y-1">
          Change in cell maximum
          <MapGradientLegendItem colors={deltaColors} minLabel="≤ −10 m" maxLabel="≥ +10 m" />
        </div>
      )}
      {has('fit') && (
        <div className="space-y-1">
          <p>LiDAR above 5 m</p>
          {Object.values(fitLegend).map(({ color, label }) => (
            <p key={label} className="flex items-center gap-1">
              <MapSwatch color={'rgb(' + color.join(',') + ')'} />
              {label}
            </p>
          ))}
        </div>
      )}
      {has('low') && (
        <p className="flex items-center gap-1">
          <MapSwatch color={lowColor} /> 0.5–5 m returns
        </p>
      )}
      {has('shrubs') &&
        shrubLabels.map((title, i) => (
          <p key={title} className="flex items-center gap-1">
            <MapSwatch color={'rgb(' + shrubColors[i].join(',') + ')'} />
            {title}
          </p>
        ))}
      {has('infrared') && <p>False colour · NIR / red / green</p>}
      {has('trees') && <p>Illustrative crown models</p>}
    </MapOverlay>
  )
}

const isScene = (v: View) => v.surface === 'landscape' || v.surface === 'photo'

export function CompareMap({
  tile,
  pair,
  mode,
  auto,
  display,
  region,
  visit,
  go,
  changeSite,
  setPair,
  fireDay,
  fire,
}: {
  tile: Tile
  pair: Pair
  mode: Mode
  auto: boolean
  display: TreeDisplay
  region?: Landscape
  visit: Visit
  go: (d: Destination) => void
  changeSite: (id: Site, preserve?: boolean) => void
  setPair: (v: Pair) => void
  fireDay: number | null
  fire: (day: number | null) => void
}) {
  const { a, b, primary, error, plan, cell, wide, standing, left, right, cloud, first, second } = useSurveyMaps(
    tile,
    pair[0],
    pair[1],
    auto,
    display,
    region,
    visit,
    fireDay,
    mode === 'single',
  )
  const views: Pair = [left, right]
  const [side, select] = useState<0 | 1>(0)
  const clipboard = useClipboardText()
  const copied =
    clipboard.status === 'copied'
      ? 'View link copied'
      : clipboard.status === 'failed'
        ? 'View saved in address bar'
        : ''
  const [initialLens] = useState(() => new URLSearchParams(window.location.search).get('lens'))
  const positionRef = useRef({ split: 50, x: 50, y: 50 })
  const structure = useMemo(() => tile.scans.map(structurePlots), [tile])
  const values = cell === null ? null : cellHeights(tile, cell)
  const visible = mode === 'single' ? [left] : views
  const landscape = visible.some(isScene)
  const extras =
    Number(!!scenarioLabel(display.scenario)) + Number(display.dots) + Number(visible.some((v) => v.harvest))
  const labelSpace = visible.some((v) => v.surface === 'trees' || v.surface === 'landscape')
    ? ['top-24', 'top-28 max-sm:top-36', 'top-32 max-sm:top-40', 'top-36 max-sm:top-44'][extras]
    : 'top-24'
  const labels = mode === 'lens' ? ['Outside', 'Inside'] : mode === 'replay' ? ['A', 'B'] : ['Left', 'Right']
  const markers = useMemo(() => {
    if (!region) return []
    const frame = localFrame(region.center)
    return Object.entries(region.tiles).map(([id, site]) => {
      const [x, y] = frame.offset(site.site)
      const z = region.epochs[0].ground[Math.round((y + 960) / 8) * 241 + Math.round((x + 960) / 8)] / 10
      return { id, label: sites[id as Site].name, position: site.site, elevation: z - tile.z, halfWidth: 100 }
    })
  }, [region, tile.z])
  useEffect(() => {
    if (!primary || !pair.some(isScene) || fireDay !== null) return
    const enterSite = () => {
      if (primary.getPitch() > 85 || primary.getZoom() < 16) return
      const center = primary.getCenter().toArray()
      const hit = markers.find((s) =>
        localFrame(s.position)
          .offset(center)
          .every((m) => Math.abs(m) < 94),
      )
      if (hit && hit.id !== tile.id) changeSite(hit.id as Site, true)
    }
    primary.on('moveend', enterSite)
    return () => {
      primary.off('moveend', enterSite)
    }
  }, [primary, pair, fireDay, markers, tile.id, changeSite])
  // The saved page is the left map's, with both surveys in it to compare.
  const save = useSaveHtmlOf(primary ?? null)
  useEffect(() => (primary ? carryWithMap(primary, () => surveyData(tile, left)) : undefined), [primary, tile, left])
  const share = async () => {
    if (!primary) return
    const url = new URL(window.location.href)
    url.searchParams.delete('lens')
    url.searchParams.delete('burn')
    url.searchParams.set('camera', encodeCamera(primary))
    url.searchParams.set('renderer', display.compare ? 'compare' : display.renderer)
    url.searchParams.set('cover', display.groundCover ? '1' : '0')
    url.searchParams.delete('preset')
    const scenario = display.scenario
    url.searchParams.set('sentinel', scenario?.sentinel ? '1' : '0')
    if (scenario?.preset) url.searchParams.set('preset', scenario.preset)
    if (scenario) {
      url.searchParams.set('mortality', String(scenario.mortalityPercent))
      url.searchParams.set('years', String(scenario.years))
    }
    url.searchParams.set('dots', display.dots ? '1' : '0')
    if (display.inspect === 'returns') url.searchParams.delete('inspect')
    else url.searchParams.set('inspect', display.inspect)
    url.searchParams.set('branches', display.generated ? '1' : '0')
    url.searchParams.set('detail', auto ? '1' : '0')
    if (mode === 'lens')
      url.searchParams.set('lens', [positionRef.current.x, positionRef.current.y].map(Math.round).join(','))
    if (fireDay !== null) url.searchParams.set('burn', String(fireDay))
    if (!(await clipboard.copy(url.href))) window.history.replaceState(window.history.state, '', url.href)
  }
  const label = (v: View) =>
    (isScene(v) ? observation(v).label + ' · ' : '') +
    (isMetric(v.surface) ? metricLabel(v) : viewLabel(v)) +
    ' ' +
    surfaces[v.surface] +
    (v.harvest ? ' · Simulated harvest' : '') +
    (v.surface === 'trees' || v.surface === 'fit' ? ' · ' + modelLabel(v) : '')
  const gridId = region && cell !== null ? region.tiles[tile.id].masks[0].grid[cell] : null
  const active = mode === 'single' ? 0 : side
  return (
    <div className="flex size-full flex-col">
      {save.dialog}
      <div className="relative min-h-0 flex-1">
        <MapComparison
          first={a}
          second={b}
          positionRef={positionRef}
          initialLens={initialLens}
          ready={!!primary && !error}
          testId="survey-comparison"
          mode={mode}
          labels={[label(left), label(right)]}
          badges={[
            <Label
              tile={tile}
              dots={display.dots}
              scenario={display.scenario}
              renderer={first ?? (display.renderer === 'smartimposter' ? 'native' : undefined)}
              view={left}
              side="left"
              mode={mode}
              cloud={cloud(left)}
            />,
            <Label
              tile={tile}
              dots={display.dots}
              scenario={display.scenario}
              renderer={second ?? (display.renderer === 'smartimposter' ? 'native' : undefined)}
              view={right}
              side="right"
              mode={mode}
              cloud={cloud(right)}
            />,
          ]}
        >
          {(shown) => (
            <>
              {primary && wide && landscape && (
                <MapSiteMarkers map={primary} sites={markers} plan={plan} onSelect={(id) => changeSite(id as Site)} />
              )}
              <MapOverlay
                position="top-right"
                className={
                  labelSpace +
                  ' map-pane-controls flex flex-col gap-1 p-1 [&>button]:border-0' +
                  (shown.length > 1 ? ' map-pane-controls--comparison' : '')
                }
              >
                <MapToolbarButton
                  aria-label={plan ? '3D view' : 'Top view'}
                  title={plan ? '3D view' : 'Top view'}
                  className="text-xs font-semibold"
                  onClick={() => go(plan ? 'site' : 'top')}
                >
                  {plan ? '3D' : '2D'}
                </MapToolbarButton>
                <MapToolbarButton aria-label="Zoom in" title="Zoom in" onClick={() => primary?.zoomIn()}>
                  <Plus size={16} />
                </MapToolbarButton>
                <MapToolbarButton aria-label="Zoom out" title="Zoom out" onClick={() => primary?.zoomOut()}>
                  <Minus size={16} />
                </MapToolbarButton>
                <MapToolbarButton
                  aria-label={wide ? 'Go to site' : 'Landscape overview'}
                  title={wide ? 'Go to site' : 'Landscape overview'}
                  onClick={() => go(wide ? 'site' : 'overview')}
                >
                  {wide ? <Focus size={16} /> : <Mountain size={16} />}
                </MapToolbarButton>
                <MapToolbarButton
                  aria-label={standing ? 'Leave ground view' : 'Stand here'}
                  title={standing ? 'Leave ground view' : 'Stand at selected cell or site centre'}
                  onClick={() => go(standing ? 'site' : 'ground')}
                >
                  <PersonStanding size={16} />
                </MapToolbarButton>
                <MapToolbarButton aria-label="Reset camera" title="Reset camera" onClick={() => go('site')}>
                  <RotateCcw size={16} />
                </MapToolbarButton>
                <MapToolbarButton aria-label="Copy view link" title="Copy view link" onClick={share}>
                  <Link2 size={16} />
                </MapToolbarButton>
                <MapToolbarButton
                  aria-label="Save as a web page"
                  title="Save both surveys as a web page"
                  onClick={save.open}
                >
                  <FileCode2 size={16} />
                </MapToolbarButton>
              </MapOverlay>
              <Legend dots={display.dots} inspect={display.inspect} views={shown.map((i) => views[i])} />
              {(values || copied || standing) && (
                <MapOverlay
                  position="top-center"
                  className={
                    labelSpace + ' pointer-events-none w-max max-w-[65%] px-2 py-1 text-center text-xs tabular-nums'
                  }
                  role="status"
                >
                  {copied ||
                    (standing
                      ? 'Ground view · 1.7 m eye height'
                      : values && (
                          <>
                            Cell maximum · 2018 {values.before ?? '—'} m · 2021 {values.after ?? '—'} m
                            <p>Change {values.change === null ? 'unavailable' : values.change + ' m'}</p>
                            {cell !== null &&
                              visible.map((v, i) => {
                                if (
                                  (v.crowns === 'asymmetric' || v.crowns === 'reviewed') &&
                                  (v.surface === 'fit' || v.surface === 'trees')
                                ) {
                                  const scan = tile.scans[v.flight]
                                  const { fitted } = surveyCrowns(scan)
                                  const asymmetric = modelFor(scan, v.crowns)
                                  const { east, north } = cellCenter(cell)
                                  const stem = crownAt(asymmetric.trees, east, north)
                                  return (
                                    <div key={i}>
                                      <p>
                                        {modelLabel(v)} ·{' '}
                                        {fitLegend[crownCell(scan.canopy[cell], asymmetric.footprint[cell])].label}
                                      </p>
                                      {stem >= 0 && (
                                        <ForestCrownProfile
                                          tree={asymmetric.trees[stem]}
                                          circularWidth={fitted.trees[stem]?.[4] ?? asymmetric.trees[stem][4]}
                                        />
                                      )}
                                    </div>
                                  )
                                }
                                if (v.surface === 'fit') {
                                  const scan = tile.scans[v.flight]
                                  const { footprint } = modelFor(scan, v.crowns ?? 'fitted')
                                  return (
                                    <p key={i}>
                                      {modelLabel(v)} · {fitLegend[crownCell(scan.canopy[cell], footprint[cell])].label}
                                    </p>
                                  )
                                }
                                const plots = metricGrid(tile.id, v)
                                if (!plots) return null
                                const k = plotOf(cell)
                                const plot = structure[v.flight][k]
                                return (
                                  <p key={i}>
                                    {v.surface === 'recovery'
                                      ? 'ΔNBR'
                                      : v.surface === 'dnbr'
                                        ? 'dNBR'
                                        : v.surface.toUpperCase()}{' '}
                                    {plots[k] === undefined ? 'masked' : indexValue(plots[k])} ·{' '}
                                    {v.flight ? '2021' : '2018'} LiDAR &gt;5 m{' '}
                                    {plot.high === undefined ? '—' : Math.round(100 * plot.high) + '%'} · Original
                                    crowns {Math.round(100 * plot.crowns)}% · Fitted {Math.round(100 * plot.fitted)}% ·
                                    Asymmetric {Math.round(100 * plot.asymmetric)}%
                                  </p>
                                )
                              })}
                            {gridId !== null && visible.some((v) => v.surface === 'shrubs') && (
                              <p>
                                LANDFIRE cell {gridId} ·{' '}
                                {region?.tiles[tile.id].masks.map((m) => shrubLabels[m.mask[cell!]]).join(' → ')}
                              </p>
                            )}
                          </>
                        ))}
                </MapOverlay>
              )}
              {(!primary || error) && (
                <div
                  className="absolute inset-0 z-20 grid place-items-center bg-background p-4 text-sm"
                  role={error ? 'alert' : 'status'}
                >
                  {error || 'Drawing both surveys…'}
                </div>
              )}
            </>
          )}
        </MapComparison>
      </div>
      {region && fireDay !== null ? (
        <EventProgression
          grid={region.fire}
          point={tile.site}
          title="Regional burn dates · MODIS 500 m"
          description="Gold marks the last two days. Red marks earlier detections. The white ring marks this site."
          year={2021}
          start={194}
          end={273}
          day={fireDay}
          onChange={fire}
          onClose={() => fire(null)}
        />
      ) : (
        region &&
        landscape && (
          <ObservationTimeline
            items={observations}
            values={[imageOf(left), imageOf(right)]}
            labels={mode === 'single' ? ['View'] : labels}
            active={active}
            onActive={select}
            onChange={(i, id) => {
              const next: Pair = [...pair]
              next[i] = withImage(next[i], id)
              setPair(next)
            }}
          />
        )
      )}
    </div>
  )
}
