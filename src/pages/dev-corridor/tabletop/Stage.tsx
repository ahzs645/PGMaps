import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { Axis3D, Minus, Pause, Play, Plus, RotateCcw, Ruler } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapControlGroup, MapControlItem, MapControlStack } from '@/components/ui/map-control-button'
import { PictureScaleBar, type PictureScale } from '@/components/ui/map-scale-bar'
import { PictureCredits } from '@/components/ui/picture-credits'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useElementSize } from '@/hooks/useElementSize'
import { useRead } from '@/lib/state/web/hooks'
import { IDLE_SKETCH, sketchReducer } from '@/lib/geo/mapSketch'
import { GroundProfile } from './GroundProfile'
import { models, sampleAt, transect, type NodeXY } from './catalogue'
import {
  allViewpoints,
  partPoint,
  photoId,
  satelliteNotice,
  visibleFocus,
  type Display,
  type SiteMap,
  type Viewpoint,
} from './landmarks'
import { groundSection, measureWay } from './measures'
import { mappedPick, type TouchView } from './mappedPick'
import { WayPanel } from './WayPanel'
import { photoAtom } from './state/web'
import { MineTools } from './MineTools'
import { SiteInfo } from './SiteInfo'
import { BedrockPanel, useBedrock } from './BedrockPanel'
import { useMineRecord } from './MineRecord'
import { SurveyPanel, useSurveys } from './SurveyPanel'
import { surveyAt } from './surveys/pair'
import { surveyMarker, type SurveyCursor } from './surveyPlot'
import type { Plate } from './model'
import { viewer, type Viewer, type Action } from './viewer'

const keys: Record<string, Action> = {
  '+': 'in',
  '=': 'in',
  '-': 'out',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Home: 'reset',
  t: 'overhead',
}

export function Stage({
  plate,
  mapRead,
  switchView,
  display: requested,
  setDisplay,
  site = false,
  setHeight,
}: {
  plate: Plate
  mapRead: { data: SiteMap | null | undefined; error: string; retry: () => void }
  switchView: () => void
  display: Display
  setDisplay: (s: Display) => void
  site?: boolean
  setHeight: (v: number) => void
}) {
  const { subject } = plate
  const grid = subject.kind === 'mine' ? subject.grid : null
  const comparing = requested.surface === 'surveys' && grid?.site === 'milligan'
  const showingUnits = requested.surface === 'bedrock'
  const geology = useBedrock(showingUnits ? grid : null)
  const geologyMap = showingUnits ? geology.data : null
  const survey = useSurveys(comparing ? grid : null, requested.focus)
  const pair = comparing ? survey.data : null
  const scene = grid ? photoId(grid.site, requested.surface) : null
  const photo = useRead(photoAtom(scene))
  const map = mapRead.data ?? null
  const { marker } = useMineRecord(grid)
  const landmarks = useMemo(() => (grid ? allViewpoints(grid, map) : []), [grid, map])
  const stops = useMemo<Viewpoint[]>(
    () => [
      ...(marker?.at ? [{ key: 'record', label: '2025 mine marker', at: marker.at }] : []),
      ...landmarks,
      ...geology.stops,
    ],
    [marker, landmarks, geology.stops],
  )
  const focus = useMemo(() => {
    const stop = stops.find((item) => item.key === requested.focus)
    const path = requested.part && stop?.way?.paths[requested.part - 1]
    return grid && stop && path ? { ...stop, at: partPoint(grid, path) } : stop
  }, [stops, requested.focus, requested.part, grid])
  const display = useMemo(() => visibleFocus(requested, focus), [requested, focus])
  const [sketch, dispatch] = useReducer(sketchReducer, IDLE_SKETCH)
  const measuring = sketch.mode !== 'idle'
  const trucks = !!grid && !comparing && (requested.trucks ?? site)
  const still = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [spot, pin] = useState<NodeXY | null>(null)
  const [surveyCursor, setSurveyCursor] = useState<SurveyCursor>()
  const [inspection, inspect] = useState<{ id: number; chart: boolean; at?: NodeXY } | null>(null)
  const [missing, setMissing] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const [spinning, spin] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scale = useRef<PictureScale>(null)
  const { width, height } = useElementSize(canvas)
  const control = useRef<Viewer | null>(null)
  const profilePin = useRef<NodeXY | undefined>(undefined)
  const hit = useMemo<NodeXY | undefined>(
    () => (spot ? [Math.round(spot[0]), Math.round(spot[1])] : focus?.at),
    [spot, focus],
  )
  // The URL holds the chosen line and fragment. The terrain probe stays at the tap.
  const way = comparing || measuring ? undefined : focus?.way
  const selected = way && inspection?.id === way.id ? (inspection.at ?? hit) : hit
  const measureInfo = useMemo(() => (grid && way ? measureWay(grid, way) : null), [grid, way])
  const part = way && display.part ? display.part - 1 : 0
  const section = useMemo(
    () =>
      grid && measureInfo && way?.layer !== 'building' ? groundSection(grid, measureInfo.pieces[part].path) : null,
    [grid, way, measureInfo, part],
  )
  const mapped = way && inspection?.id === way.id && inspection.chart ? section : null
  const wayName = focus?.label ?? ''
  const points = useMemo(
    () =>
      comparing
        ? measuring
          ? sketch.points
          : (survey.transect?.path ?? [])
        : mapped
          ? [mapped.points[0].at, mapped.points[mapped.points.length - 1].at]
          : measuring
            ? sketch.points
            : selected
              ? [selected]
              : [],
    [measuring, sketch.points, selected, mapped, comparing, survey.transect],
  )
  const profile = useMemo(
    () =>
      comparing
        ? measuring
          ? null
          : (survey.transect?.newer ?? null)
        : (mapped ?? (grid ? transect(grid, points) : null)),
    [grid, points, mapped, comparing, measuring, survey.transect],
  )
  const slope = grid && selected ? grid.slopes[Math.round(selected[1]) * grid.columns + Math.round(selected[0])] : NaN
  function measure(on: boolean) {
    if (!on && measuring && !comparing && profile) control.current?.action('reset')
    spin(false)
    inspect(null)
    pin(null)
    setSurveyCursor(undefined)
    setMissing(false)
    dispatch(on ? { type: 'start', shape: 'line' } : { type: 'clear' })
  }
  function chooseSurvey(focus: string) {
    measure(false)
    if (focus === display.focus && survey.transect) control.current?.fitLine(survey.transect.path)
    else setDisplay({ ...display, focus })
  }
  const picked = useEffectEvent((raw: NodeXY, touch?: TouchView) => {
    if (!grid) return
    const point: NodeXY = [Math.round(raw[0]), Math.round(raw[1])]
    inspect(null)
    if (comparing) {
      if (!pair) return
      setSurveyCursor(undefined)
      const sample = surveyAt(pair, point)
      setMissing(!sample)
      if (!sample) {
        pin(null)
        return
      }
      if (!measuring) {
        pin(point)
      } else if (!sketch.points.length) {
        dispatch({ type: 'add', point })
      } else {
        const [a, b] = sketch.points[0]
        if (a !== point[0] || b !== point[1]) chooseSurvey('line-' + [a, b, ...point].join('-'))
      }
      return
    }
    if (!measuring) {
      pin(raw)
      const match = map && mappedPick(grid, raw, map, display.layers, touch)
      const key = match ? (stops.find((item) => item.way?.id === match.way.id)?.key ?? '') : ''
      const nextPart = match?.part ? match.part + 1 : undefined
      if (key !== display.focus || nextPart !== display.part) setDisplay({ ...display, focus: key, part: nextPart })
    }
    if (sampleAt(grid, point) === null) {
      setMissing(true)
      return
    }
    setMissing(false)
    if (!measuring) return
    if (sketch.mode === 'complete') {
      dispatch({ type: 'start', shape: 'line', points: [point] })
      return
    }
    dispatch({ type: 'add', point })
    if (sketch.points.length === 1) dispatch({ type: 'finish' })
  })
  useLayoutEffect(() => {
    const el = canvas.current!
    let mount: Viewer | null = null
    try {
      mount = viewer(
        el,
        plate,
        (p, touch) => picked(p, touch),
        () => spin(false),
        (mpp) => scale.current?.(mpp),
        site,
      )
    } catch {
      /* Keep the downloadable model and source details available. */
    }
    control.current = mount
    setUnavailable(!mount)
    function lost(e: Event) {
      e.preventDefault()
      setUnavailable(true)
      spin(false)
    }
    function restored() {
      control.current?.action('reset')
      setUnavailable(!control.current)
    }
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', restored)
    return () => {
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', restored)
      mount?.dispose()
      control.current = null
    }
  }, [plate, site])
  useLayoutEffect(() => {
    control.current?.resize(width, height)
  }, [plate, width, height])
  useLayoutEffect(() => {
    control.current?.show(
      display,
      comparing ? null : map,
      photo.data ?? null,
      way?.id,
      part,
      pair ?? undefined,
      geologyMap ?? undefined,
    )
  }, [plate, display, map, photo.data, way, part, comparing, pair, geologyMap])
  const mapSettled = !!map || !!mapRead.error
  useEffect(() => {
    // They wait for the map, whose roads they prefer.
    control.current?.trucks(trucks && mapSettled, map, !still)
  }, [plate, trucks, mapSettled, map, still])
  useLayoutEffect(() => {
    if (comparing) return
    if (profile) {
      // Frame all bends. Only the camera uses the corners. The trace follows the profile.
      const min: NodeXY = [Infinity, Infinity]
      const max: NodeXY = [-Infinity, -Infinity]
      for (const {
        at: [x, y],
      } of profile.points) {
        min[0] = Math.min(min[0], x)
        min[1] = Math.min(min[1], y)
        max[0] = Math.max(max[0], x)
        max[1] = Math.max(max[1], y)
      }
      control.current?.fitLine([min, max])
    } else if (way && inspection?.id === way.id && inspection.at) control.current?.focus(inspection.at)
    else if (!measuring && !spot && focus) control.current?.focus(focus.at)
    else if (!measuring && !spot && display.focus === 'whole') control.current?.action('whole')
  }, [plate, focus, profile, inspection, spot, way, measuring, comparing, display.focus])
  useLayoutEffect(() => {
    if (pair && survey.transect) control.current?.fitLine(survey.transect.path)
  }, [plate, pair, survey.transect])
  useEffect(() => {
    control.current?.mark(points, profile)
    // Rebuilding the plate at a new vertical scale clears a paused cursor.
    if (profile && !comparing && profilePin.current) control.current?.cursor(profilePin.current)
    else profilePin.current = undefined
  }, [points, profile, plate, comparing])
  useEffect(() => {
    if (comparing) control.current?.cursor(surveyMarker(surveyCursor, spot))
  }, [comparing, surveyCursor, spot, points, profile, plate])
  useEffect(() => {
    control.current?.orbit(spinning)
  }, [spinning, plate])
  function setTools(next: Display) {
    if (comparing !== (next.surface === 'surveys')) {
      measure(false)
      control.current?.action('reset')
    }
    setDisplay(next.focus === display.focus ? next : { ...next, part: undefined })
  }
  function move(action: Action) {
    if (action === 'reset' || action === 'overhead') {
      inspect(null)
      setMissing(false)
      pin(null)
      setSurveyCursor(undefined)
      if (display.focus && !comparing) setDisplay({ ...display, focus: '', part: undefined })
    }
    control.current?.action(action)
  }
  function jump(to: Viewpoint | undefined) {
    if (!to) return move('reset')
    inspect(null)
    if (measuring) dispatch({ type: 'clear' })
    pin(null)
    setMissing(false)
    const layer = to.way?.layer
    setDisplay({
      ...display,
      focus: to.key,
      part: undefined,
      layers: layer && !display.layers.includes(layer) ? [...display.layers, layer] : display.layers,
    })
  }
  function showWhole() {
    measure(false)
    setDisplay({ ...display, focus: 'whole', part: undefined })
  }
  function closeProfile() {
    if (mapped && inspection) {
      inspect({ ...inspection, chart: false })
    } else measure(false)
  }
  function example() {
    if (!grid) return
    const row = Math.floor(grid.rows / 2)
    const ends: NodeXY[] = [
      [0, row],
      [grid.columns - 1, row],
    ]
    setMissing(false)
    dispatch({ type: 'start', shape: 'line', points: ends })
    dispatch({ type: 'finish' })
  }
  const osm = !comparing && !!map && (display.layers.length > 0 || !!way || trucks)
  const sample = pair && spot && surveyAt(pair, spot)
  const hint = comparing ? (
    !pair ? null : missing ? (
      'No paired elevation here. Select a turquoise block.'
    ) : measuring ? (
      points.length ? (
        'Pick another turquoise block.'
      ) : (
        'Start a line on a turquoise block.'
      )
    ) : sample ? (
      '2021 · ' + sample.older.toFixed(1) + ' m / 2025 · ' + sample.newer.toFixed(1) + ' m'
    ) : (
      'Turquoise · measured in 2021 and 2025. Select a block to read both heights.'
    )
  ) : mapped ? (
    'Terrain profile · ' + wayName
  ) : missing || (!measuring && grid && selected && sampleAt(grid, selected) === null) ? (
    'No recorded elevation here. Pick a coloured part of the surface.'
  ) : measuring ? (
    points.length === 0 ? (
      'Pick the start of a profile.'
    ) : points.length === 1 ? (
      'Pick the other end of the profile.'
    ) : null
  ) : grid && selected ? (
    <>
      {way && (spot ? 'Near ' : '') + wayName + ' · '}
      {!spot && focus?.key === 'record' && '2025 mine marker · '}
      {sampleAt(grid, selected)?.toFixed(1)} m elevation
      {Number.isFinite(slope) ? ' · ' + slope.toFixed(1) + '° slope' : ' · Slope unavailable'}
      {spot && !way ? ' · ' + Math.round(selected[0] * grid.step) + ' m from the west edge' : ''}
    </>
  ) : grid ? (
    display.layers.length ? (
      'Tap a line or choose a mapped viewpoint.'
    ) : (
      'Select a point to read its elevation.'
    )
  ) : null
  return (
    <section className="tt-stage" aria-label="Model viewer">
      {!unavailable && grid && (
        <>
          <MineTools
            grid={grid}
            display={display}
            setDisplay={setTools}
            map={map}
            stops={stops}
            focus={jump}
            whole={site ? showWhole : undefined}
            trucks={trucks}
          />
          {showingUnits && <BedrockPanel geology={geology} at={measuring ? undefined : selected} />}
          {scene && !photo.data && (
            <div className="tt-status" role="status">
              {photo.error ? (
                <>
                  <span>Image unavailable. Showing elevation.</span>
                  <Button size="xs" variant="outline" onClick={photo.retry}>
                    Retry image
                  </Button>
                </>
              ) : (
                'Loading image…'
              )}
            </div>
          )}
          {!comparing && mapRead.error && (
            <div className="tt-status" role="status">
              Map layers unavailable.{' '}
              <Button size="xs" variant="outline" onClick={mapRead.retry}>
                Retry map
              </Button>
            </div>
          )}
        </>
      )}
      <div className="tt-frame" data-profile={(!unavailable && !comparing && !!profile) || undefined}>
        <canvas
          ref={canvas}
          tabIndex={unavailable ? -1 : 0}
          data-ready={!unavailable && width > 0}
          data-model={subject.id}
          data-surface={
            (scene && !photo.data) || (showingUnits && !geologyMap) || (comparing && !pair)
              ? 'elevation'
              : display.surface
          }
          aria-label={
            models[subject.id].name + ' 3D model. Arrow keys orbit, plus and minus zoom, T looks down and Home resets.'
          }
          onKeyDown={(e) => {
            if (e.key === 'Escape' && (measuring || mapped)) {
              closeProfile()
              return
            }
            const action = keys[e.key]
            if (!action || e.ctrlKey || e.metaKey || e.altKey) return
            e.preventDefault()
            move(action)
          }}
        />
        {unavailable ? (
          <div className="tt-error" role="alert">
            WebGL 2 is unavailable.{' '}
            {site ? (
              <>
                Open Tabletop &amp; AR for dimensions and downloads.
                <Button size="sm" variant="outline" onClick={switchView}>
                  Tabletop &amp; AR
                </Button>
              </>
            ) : (
              'You can still download the model and read its dimensions.'
            )}
          </div>
        ) : (
          <>
            {site && grid && (
              <SiteInfo
                grid={grid}
                display={display}
                map={map}
                vertical={plate.vertical}
                setHeight={setHeight}
                trucks={trucks}
              />
            )}
            <p className="tt-hint" role="status">
              {hint}
            </p>
            <MapControlStack label="3D controls">
              <MapControlGroup>
                <MapControlItem label="Reset view" title="Reset view (Home)" onClick={() => move('reset')}>
                  <RotateCcw className="size-4" />
                </MapControlItem>
                <MapControlItem label="Look down" title="Look down (T)" onClick={() => move('overhead')}>
                  <Axis3D className="size-4" />
                </MapControlItem>
              </MapControlGroup>
              <MapControlGroup>
                <MapControlItem label="Zoom in" title="Zoom in (+)" onClick={() => control.current?.action('in')}>
                  <Plus className="size-4" />
                </MapControlItem>
                <MapControlItem label="Zoom out" title="Zoom out (−)" onClick={() => control.current?.action('out')}>
                  <Minus className="size-4" />
                </MapControlItem>
              </MapControlGroup>
              <MapControlGroup>
                <MapControlItem label={spinning ? 'Pause' : 'Orbit'} pressed={spinning} onClick={() => spin(!spinning)}>
                  {spinning ? <Pause className="size-4" /> : <Play className="size-4" />}
                </MapControlItem>
                {grid && (
                  <MapControlItem
                    label="Profile"
                    title="Terrain profile"
                    pressed={measuring}
                    disabled={comparing && !pair}
                    onClick={() => measure(!measuring)}
                  >
                    <Ruler className="size-4" />
                  </MapControlItem>
                )}
              </MapControlGroup>
            </MapControlStack>
            {grid && <PictureScaleBar ref={scale} />}
            {(osm || (scene && photo.data)) && (
              <PictureCredits>
                {osm && (
                  <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
                    © OpenStreetMap contributors
                  </a>
                )}
                {osm && scene && photo.data && ' | '}
                {scene && photo.data && satelliteNotice}
              </PictureCredits>
            )}
            {!comparing && measuring && !profile && (
              <Button className="tt-sample" size="xs" touchSize="default" variant="outline" onClick={example}>
                Use centre line
              </Button>
            )}
          </>
        )}
      </div>
      {!unavailable && way && measureInfo && !mapped && (
        <WayPanel
          way={way}
          name={wayName}
          measure={measureInfo}
          part={part}
          section={section}
          choose={(index) => {
            const target = stops.find((item) => item.way?.id === way.id)
            if (!target) return
            pin(null)
            inspect(null)
            setMissing(false)
            setDisplay({ ...display, focus: target.key, part: index ? index + 1 : undefined })
          }}
          open={() => {
            spin(false)
            inspect({ id: way.id, chart: true, at: selected })
          }}
        />
      )}
      {comparing && !unavailable && (
        <SurveyPanel
          survey={survey}
          drawing={measuring}
          focus={display.focus}
          difference={!!display.difference}
          setDifference={(difference) => setDisplay({ ...display, difference })}
          select={chooseSurvey}
          cursor={setSurveyCursor}
        />
      )}
      {!comparing && profile && grid && (
        <GroundProfile
          key={mapped ? way?.id + '-' + part : 'manual'}
          mapped={mapped ? wayName + (way && way.paths.length > 1 ? ' · Part ' + (part + 1) : '') : undefined}
          grid={grid}
          profile={profile}
          cursor={(p) => {
            profilePin.current = p
            control.current?.cursor(p)
          }}
          close={closeProfile}
        />
      )}
    </section>
  )
}
