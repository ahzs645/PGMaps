import { useEffect, useMemo, useState } from 'react'
import { Pentagon, RotateCcw, Undo2 } from 'lucide-react'
import { bestBearing } from '@pgmaps/geo-toolkit/calculations/area-survey'
import { MapEffects } from '@pgmaps/geo-toolkit/map/map-effects'
import { marchingLine } from '@pgmaps/geo-toolkit/map/map-effect-drawings'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { MapMenu } from '@/components/ui/map-essentials'
import { Map, MapMarker, MarkerContent, type MapRef } from '@/components/ui/map'
import { MapFillLayer, MapLineLayer } from '@/components/ui/map-layers'
import { MapKeyboardPlacement, MapSketchDraft } from '@/components/ui/map-sketch'
import { sectionFigure, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { useGround } from './ground'
import type { Point, TwinSite } from './model'
import { satelliteGrey as styles } from './styles'
import {
  BATTERY,
  draftSurvey,
  groundUnder,
  HEIGHT_LIMIT,
  kits,
  wayNames,
  type GroundRun,
  type KitId,
  type SurveyDraft,
  type SurveyPlan,
  type SurveySummary,
  type Way,
} from './survey'

const ringOf = (area: readonly Point[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features:
    area.length > 2
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...area, area[0]]] } }]
      : [],
})
const distance = (metres: number) => (metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`)
const minutes = (value: number) =>
  value >= 60 ? `${Math.floor(value / 60)} h ${Math.round(value % 60)} min` : `${Math.max(1, Math.round(value))} min`

/** Numbers of a planned survey, for the planner and the mission it becomes. */
export function SurveyFacts({ survey }: { survey: SurveySummary }) {
  const { side, forward } = kits[survey.draft.kit].overlap
  const facts: [string, string][] = [
    ['Area', `${survey.hectares.toFixed(1)} ha`],
    ['Height', `${survey.draft.height} m over the ground`],
    ['Between passes', `${survey.spacing.toFixed(0)} m`],
    ...(side || forward
      ? ([
          [
            'Overlap',
            [side && `${side * 100}% beside`, forward && `${forward * 100}% ahead`].filter(Boolean).join(', '),
          ],
        ] as [string, string][])
      : []),
    ['Speed', `${survey.speed.toFixed(survey.speed < 10 ? 1 : 0)} m/s`],
    ['Detail', survey.detail],
    ['Pictures', survey.pictures === null ? 'none' : survey.pictures.toLocaleString('en-CA')],
    ['Data', survey.gigabytes < 0.1 ? 'under 0.1 GB' : `${survey.gigabytes.toFixed(1)} GB`],
    ['Flying', `${survey.km.toFixed(1)} km`],
    ['Batteries', String(survey.flights)],
  ]
  return (
    <dl className="tw-facts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Pick a start, an area and what to collect: the passes, batteries and time follow. */
export function SurveyPlanner({
  site,
  asset,
  target,
  options,
  draft,
  plan,
  onChange,
  onDrawing,
}: {
  site: TwinSite
  asset: string
  /** Where the condition or place is. */
  target: Point
  options: readonly KitId[]
  draft: SurveyDraft
  plan: SurveyPlan
  onChange: (draft: SurveyDraft) => void
  /** Told while corners are being placed and the area is not in the plan yet. */
  onDrawing: (drawing: boolean) => void
}) {
  const [map, setMap] = useState<MapRef | null>(null)
  const [mode, setMode] = useState<'area' | 'start' | null>(null)
  const [corners, setCorners] = useState<Point[]>([])
  const { ground } = useGround(site)
  const kit = kits[draft.kit]
  const run = useMemo(
    () => (ground && plan.route.length ? groundUnder(ground, plan.route) : null),
    [ground, plan.route],
  )

  const frame = (area: readonly Point[], duration = 500) => {
    if (!map) return
    const points = [...area, draft.launch]
    const [lngs, lats] = [points.map((point) => point[0]), points.map((point) => point[1])]
    map.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], {
      padding: 46,
      maxZoom: 17,
      duration,
    })
  }
  useEffect(() => {
    frame(draft.area, 0)
    // Framed once for each place; after that the camera is the person's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, target])
  // Escape ends a drawing before it closes the dialog.
  useEffect(() => {
    if (!mode) return
    const keys = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setMode(null)
    }
    window.addEventListener('keydown', keys, true)
    return () => window.removeEventListener('keydown', keys, true)
  }, [mode])

  const drawing = mode === 'area'
  useEffect(() => {
    onDrawing(drawing)
    return () => onDrawing(false)
  }, [drawing, onDrawing])

  const finish = () => {
    if (corners.length < 3) return
    onChange({ ...draft, area: corners, way: 'short' })
    setMode(null)
  }
  const area = useMemo(() => ringOf(mode === 'area' ? [] : draft.area), [mode, draft.area])
  const lines = useMemo(
    (): GeoJSON.FeatureCollection => ({
      type: 'FeatureCollection',
      features: site.lines.map((line) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: line.path },
      })),
    }),
    [site],
  )
  const way = useMemo(
    () =>
      plan.route.length && !mode ? [marchingLine([draft.launch, ...plan.route, draft.launch], { width: 1.5 })] : [],
    [plan.route, draft.launch, mode],
  )
  return (
    <section className="tw-planner" aria-label="Flight plan">
      <div className="tw-plannermap">
        <Map
          ref={setMap}
          center={target}
          zoom={15}
          controls={null}
          showLoadingOverlay={false}
          styles={styles}
          dragRotate={false}
          pitchWithRotate={false}
        >
          <MapMenu />
          <MapFillLayer
            data={area}
            sourceKey="survey-area"
            fillColor="#8ce4ff"
            fillOpacity={0.12}
            lineColor="#8ce4ff"
            lineWidth={1.6}
            lineOpacity={0.95}
            interactive={false}
          />
          <MapLineLayer
            data={lines}
            sourceKey="survey-lines"
            color="#ffc4d8"
            width={1.6}
            opacity={0.85}
            interactive={false}
          />
          <MapEffects effects={way} />
          {mode === 'area' && (
            <MapSketchDraft
              shape="polygon"
              points={corners}
              onAdd={(point) => setCorners((old) => [...old, point as Point])}
              onRemoveLast={() => setCorners((old) => old.slice(0, -1))}
              onFinish={finish}
              color="#0e8fb5"
            />
          )}
          <PlaceStart
            active={mode === 'start'}
            map={map}
            onPlace={(launch) => {
              onChange({ ...draft, launch })
              setMode(null)
            }}
          />
          {!mode &&
            draft.area.map((corner, i) => (
              <MapMarker
                key={i}
                longitude={corner[0]}
                latitude={corner[1]}
                draggable
                onDrag={({ lng, lat }) =>
                  onChange({ ...draft, area: draft.area.map((other, j) => (j === i ? [lng, lat] : other)) })
                }
              >
                <MarkerContent className="tw-corner">
                  <i title="Drag to change the area" />
                </MarkerContent>
              </MapMarker>
            ))}
          <MapMarker longitude={target[0]} latitude={target[1]}>
            <MarkerContent className="tw-target">
              <i />
            </MarkerContent>
          </MapMarker>
          {mode !== 'area' && (
            <MapMarker
              longitude={draft.launch[0]}
              latitude={draft.launch[1]}
              draggable
              onDrag={({ lng, lat }) => onChange({ ...draft, launch: [lng, lat] })}
            >
              <MarkerContent className="tw-launch">
                <b title="Drag to move the start">Start</b>
              </MarkerContent>
            </MapMarker>
          )}
        </Map>
        <div className="tw-plannerbar">
          {mode === 'area' ? (
            <>
              <Button size="xs" disabled={corners.length < 3} onClick={finish}>
                Use this area
              </Button>
              <Button
                size="xs"
                variant="secondary"
                disabled={!corners.length}
                onClick={() => setCorners(corners.slice(0, -1))}
              >
                <Undo2 size={12} /> Undo
              </Button>
              <Button size="xs" variant="secondary" onClick={() => setMode(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => {
                  setCorners([])
                  setMode('area')
                }}
              >
                <Pentagon size={12} /> Draw area
              </Button>
              <Button
                size="xs"
                variant="secondary"
                aria-pressed={mode === 'start'}
                onClick={() => setMode(mode === 'start' ? null : 'start')}
              >
                {mode === 'start' ? 'Cancel' : 'Set start'}
              </Button>
              <Button
                size="xs"
                variant="secondary"
                aria-label="Back to the suggested area"
                title="Back to the suggested area"
                onClick={() => {
                  const next = draftSurvey(site, asset, target, draft.kit)
                  setMode(null)
                  onChange(next)
                  frame(next.area)
                }}
              >
                <RotateCcw size={12} />
              </Button>
            </>
          )}
        </div>
        <p className="tw-plannerhint" role="status">
          {mode === 'area'
            ? corners.length < 3
              ? `Click the corners of the area. ${corners.length} of at least 3.`
              : 'Click the first corner to close it, or add more.'
            : mode === 'start'
              ? 'Click where the drone takes off.'
              : 'Drag a corner or the start. The route follows.'}
        </p>
      </div>
      <div className="tw-plannerside">
        <div role="radiogroup" aria-label="What to collect" className="tw-kits">
          <span className="tw-label">Collect</span>
          {options.map((id, i) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={draft.kit === id}
              onClick={() => onChange({ ...draft, kit: id, height: kits[id].height.default })}
            >
              <b>
                {kits[id].name}
                {i === 0 && <em>Suggested</em>}
              </b>
              <small>{kits[id].gives}</small>
            </button>
          ))}
        </div>
        <p className="tw-muted">
          To see: {kit.shows.toLowerCase()}. {kit.equipment}.
        </p>
        <label className="tw-height">
          <span className="tw-label">
            Height, {draft.height} m <small>lower is sharper and slower</small>
          </span>
          <input
            type="range"
            min={kit.height.min}
            max={kit.height.max}
            step={5}
            value={draft.height}
            onChange={(event) => onChange({ ...draft, height: Number(event.target.value) })}
          />
        </label>
        {draft.kit !== 'closeup' && (
          <div>
            <span className="tw-label">Passes run</span>
            <div className="tw-seg" role="group" aria-label="Passes run">
              {(Object.keys(wayNames) as Way[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={draft.way === id}
                  title={
                    id === 'short' && !plan.blocked ? `Bearing ${Math.round(bestBearing(draft.area))}°` : undefined
                  }
                  onClick={() => onChange({ ...draft, way: id })}
                >
                  {wayNames[id]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {plan.blocked ? (
        <p className="tw-warn tw-plannerwide" role="alert">
          {plan.blocked}{' '}
          <button
            type="button"
            className="tw-textlink"
            onClick={() => {
              const fresh = draftSurvey(site, asset, target, draft.kit)
              onChange(fresh)
              frame(fresh.area)
            }}
          >
            Use the suggested area
          </button>
        </p>
      ) : (
        <div className="tw-plannerwide">
          <div className="tw-plannertime">
            <strong>{minutes(plan.minutes)}</strong> from take-off to the last landing
          </div>
          <SurveyFacts survey={plan} />
          {run && <GroundProfile run={run} height={draft.height} />}
          {plan.problems.map((problem) => (
            <p key={problem} className="tw-warn">
              {problem}
            </p>
          ))}
          <p className="tw-muted">
            Sensors, speeds and a {BATTERY}-minute battery are planning figures set by hand. Wildfires and the gas
            cordon are checked. No other airspace, landowner or wildlife check is made here.
          </p>
        </div>
      )}
    </section>
  )
}

function PlaceStart({
  active,
  map,
  onPlace,
}: {
  active: boolean
  map: MapRef | null
  onPlace: (point: Point) => void
}) {
  useEffect(() => {
    if (!map || !active) return
    const canvas = map.getCanvas()
    canvas.style.cursor = 'crosshair'
    const click = (event: { lngLat: { lng: number; lat: number } }) => onPlace([event.lngLat.lng, event.lngLat.lat])
    map.on('click', click)
    return () => {
      map.off('click', click)
      canvas.style.cursor = ''
    }
  }, [map, active, onPlace])
  return <MapKeyboardPlacement active={active} onPlace={(point) => onPlace(point as Point)} />
}

/** The ground under the passes and the height flown over it, one after another. */
export function GroundProfile({ run, height }: { run: GroundRun; height: number }) {
  const end = run.samples[run.samples.length - 1][0]
  const ground = run.samples.map(([x, y]) => ({ x, y }))
  const layers: Layer[] = [
    { kind: 'area', color: '#1d2021', points: ground },
    { kind: 'line', name: 'Ground', color: '#8c9196', print: '#57534e', size: 1.4, points: ground },
    {
      kind: 'line',
      name: `Flight, ${height} m over the ground`,
      color: '#8ce4ff',
      print: '#0369a1',
      size: 1.4,
      points: ground.map(({ x, y }) => ({ x, y: y + height })),
    },
  ]
  const title = 'Ground under the survey route'
  const read = (x: number) => {
    const at = ground.reduce((near, point) => (Math.abs(point.x - x) < Math.abs(near.x - x) ? point : near))
    return `${distance(at.x)}: ground ${at.y.toFixed(0)} m, flown at ${(at.y + height).toFixed(0)} m`
  }
  // Flown level over the highest ground, how far it is above the lowest.
  const level = run.high - run.low + height
  return (
    <div className="tw-profile">
      <FigureMenu build={() => sectionFigure({ title, xLabel: 'Along the route (m)', unit: 'Elevation (m)', layers })}>
        <CorridorPlot
          label={title}
          layers={layers}
          x={[0, end]}
          y={[run.low - 5, run.high + height + 10]}
          height={96}
          inset={{ left: 0, right: 0, bottom: 18 }}
          xAxis={{
            ticks: [
              { value: 0, label: 'Start', anchor: 'start' },
              { value: end, label: distance(end), anchor: 'end' },
            ],
          }}
          stops={ground.map(({ x }) => x)}
          describe={(x) => read(x ?? 0)}
          tip={read}
        />
      </FigureMenu>
      <p>
        The ground under it runs from {run.low.toFixed(0)} to {run.high.toFixed(0)} m above sea level.{' '}
        {level > HEIGHT_LIMIT
          ? `Flown level it would be up to ${level.toFixed(0)} m over the low ground, past the ${HEIGHT_LIMIT} m limit, so it must follow the ground.`
          : 'Following the ground keeps the detail even.'}
      </p>
    </div>
  )
}
