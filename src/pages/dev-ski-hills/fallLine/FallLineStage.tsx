import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import type { Hill } from '@hart-ski-hill'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { CircleDot, Crosshair, Minus, Mountain, Pause, Play, Plus, RotateCcw, Snowflake, Trees, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapControlButton } from '@/components/ui/map-control-button'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { planFlyAlong } from '@/lib/routeTools/flyAlong'
import type { Part, RunAnalysis, Surface } from './analysis'
import { dropBalls } from './flow'
import { makeRibbon } from './ribbon'
import { createView } from './view'
import { Reading, RunStrip } from './RunStrip'

type View = ReturnType<typeof createView>
type StageProps = {
  hill: Hill
  runs: RunAnalysis[]
  part: Part
  surface: Surface
  trees: boolean
  sideControls: boolean
  onTrees: () => void
  onSnow: () => void
  onSelect: (id: string, way: number) => void
}

export function FallLineStage({
  hill,
  runs,
  part,
  surface,
  trees,
  sideControls,
  onTrees,
  onSnow,
  onSelect,
}: StageProps) {
  const host = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(host)
  const readout = useRef<HTMLDivElement>(null)
  const { height: inset } = useElementSize(readout)
  const [view, setView] = useState<View | null>(null)
  const [flat, setFlat] = useState(false)
  const [whole, setWhole] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [release, setRelease] = useState(0)
  const [index, setIndex] = useState(0)
  const [way, setWay] = useState(part.way)
  const reduced = useReducedMotion()
  const compact = useMediaQuery('(max-height: 665px)')
  // Keep the hill mounted when switching sections. Stop any action on the previous section.
  if (part.way !== way) {
    setWay(part.way)
    setPlaying(false)
    setIndex(0)
    setRelease(0)
    setWhole(false)
  }
  const end = part.samples.length - 1
  const ribbon = useMemo(() => makeRibbon(part, surface), [part, surface])
  const balls = useMemo(() => (release ? dropBalls(surface, part) : null), [surface, part, release])
  const plan = useMemo(
    () =>
      planFlyAlong(
        part.samples.map(({ x, z }) => {
          const { lon, lat } = hill.projection.toLngLat(x, z)
          return [lon, lat]
        }),
        {
          reducedMotion: reduced,
          metresPerSecond: 28,
          minSeconds: 7,
          maxSeconds: 65,
          lookAheadMetres: 16,
          turnMetres: 48,
          pitch: 55,
          elevations: {
            distances: part.samples.map((s) => s.at),
            elevations: part.samples.map((s) => s.y),
          },
          clearanceRunMetres: 60,
          introSeconds: 0,
        },
      ),
    [hill, part, reduced],
  )

  if (playing && plan.static) setPlaying(false)
  const seek = (next: number) => {
    setPlaying(false)
    setIndex(next)
  }
  const picked = useEffectEvent(({ id, way, index }: { id: string; way: number; index: number }) => {
    setWhole(false)
    if (way === part.way) seek(index)
    else onSelect(id, way)
  })
  useEffect(() => {
    let drawing: View | undefined
    const frame = requestAnimationFrame(() => {
      if (!host.current) return
      drawing = createView(
        host.current,
        hill,
        (hit) => picked(hit),
        () => setPlaying(false),
        () => setFlat(true),
      )
      setView(drawing)
    })
    return () => {
      cancelAnimationFrame(frame)
      drawing?.dispose()
    }
  }, [hill])
  useEffect(() => view?.resize(width, height, inset), [view, width, height, inset])
  useEffect(() => view?.update({ runs, part, ribbon, whole }), [view, runs, part, ribbon, whole])
  useEffect(() => view?.trees(trees), [view, trees])
  useEffect(() => view?.balls(balls?.traces ?? [], !reduced), [view, balls, reduced])
  useEffect(() => {
    if (!playing || plan.static) view?.at(index, null)
  }, [view, index, playing, plan, whole])
  const startIndex = useEffectEvent(() => index)
  useEffect(() => {
    if (!playing || plan.static || !view) return
    const from = startIndex()
    let then: number | undefined
    let frame: number
    let painted = -Infinity,
      published = -Infinity
    const tick = (now: number) => {
      // Use a single clock. Under load the first frame may predate the effect that queued it.
      then ??= now
      const next = from + ((now - then) * end) / (plan.durationSeconds * 1000)
      if (now - painted >= 1000 / 30 || next >= end) {
        painted = now
        const at = Math.min(next, end)
        view.at(at, plan.poseAt((at / end) * plan.durationSeconds))
        if (now - published >= 80 || next >= end) {
          setIndex(at)
          published = now
        }
      }
      if (next >= end) setPlaying(false)
      else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [view, playing, plan, end])

  function home() {
    setPlaying(false)
    if (whole) setWhole(false)
    else view?.reset()
  }
  function togglePlayback() {
    if (!playing) {
      setWhole(false)
      setRelease(0)
      if (index >= end) setIndex(0)
    }
    setPlaying(!playing)
  }
  const icon = 'size-4'
  const action = sideControls ? 'flex-1 px-1' : 'flex-1 px-2 md:flex-none md:px-3'
  const row = ribbon[Math.min(end, Math.round(index))]
  const controlLayout = height < 224 ? (width < 355 ? 'grid grid-cols-2' : 'flex') : 'flex flex-col'

  // Leave the camera alone on release, even when the score and section cannot fit side by side.
  const inlineScore = compact || width < 520
  const ballStatus = balls && (
    <div
      className={
        'pointer-events-auto flex items-center gap-2 text-xs ' +
        (inlineScore ? 'justify-center' : 'rounded-lg border border-border bg-background/95 py-1 pl-3 pr-1 shadow')
      }
    >
      <div role="status" className={inlineScore ? 'flex items-center gap-2' : 'space-y-0.5'}>
        <p className="font-semibold tabular-nums">
          {balls.stayed} of {balls.traces.length} stayed inside
        </p>
        {!sideControls && <p className="text-muted-foreground">Estimated edges{!inlineScore && ' · up to 100 m'}</p>}
      </div>
      <Button
        size={inlineScore ? 'icon-xs' : 'icon-sm'}
        variant="ghost"
        aria-label="Clear balls"
        onClick={() => setRelease(0)}
      >
        <X />
      </Button>
    </div>
  )

  return (
    <div className={'relative flex min-h-0 min-w-0 flex-1 overflow-hidden ' + (sideControls ? 'flex-row' : 'flex-col')}>
      <div className="relative isolate min-h-0 flex-1 overflow-hidden bg-muted">
        <div
          ref={host}
          className="absolute inset-0 touch-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          role="region"
          aria-label="Fall line terrain"
          tabIndex={0}
          data-testid="fall-terrain"
          data-renderer={!view ? 'loading' : flat ? 'plan' : '3d'}
          onKeyDown={(e) => {
            if (e.key === 'Home') home()
            else if (e.key === '+' || e.key === '=') view?.zoom(1.4)
            else if (e.key === '-') view?.zoom(1 / 1.4)
            else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') seek(Math.min(end, index + 1))
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') seek(Math.max(0, index - 1))
            else return
            e.preventDefault()
          }}
        />
        {!view && (
          <div role="status" className="absolute inset-0 grid place-items-center text-sm">
            Drawing the terrain…
          </div>
        )}
        <div className="absolute left-3 top-3 flex flex-col items-start gap-2">
          <Button
            size="sm"
            variant={whole ? 'default' : 'outline'}
            aria-pressed={whole}
            onClick={() => {
              setRelease(0)
              setPlaying(false)
              setWhole(!whole)
            }}
          >
            <Mountain aria-hidden="true" />
            {whole ? 'Return to run' : 'Whole hill'}
          </Button>
          {flat && <span className="rounded-md bg-background/95 px-2 py-1 text-xs shadow">2D terrain</span>}
        </div>
        <div className={'absolute right-3 top-3 items-end gap-1 ' + controlLayout}>
          <MapControlButton label="Zoom in" onClick={() => view?.zoom(1.4)}>
            <Plus className={icon} />
          </MapControlButton>
          <MapControlButton label="Zoom out" onClick={() => view?.zoom(1 / 1.4)}>
            <Minus className={icon} />
          </MapControlButton>
          <MapControlButton label="Reset run view" onClick={home}>
            <Crosshair className={icon} />
          </MapControlButton>
          {!flat && (
            <MapControlButton label="Individual trees" pressed={trees} onClick={onTrees}>
              <Trees className={icon} />
            </MapControlButton>
          )}
        </div>
        <div
          ref={readout}
          className="pointer-events-none absolute bottom-5 left-3 right-3 flex items-end justify-between gap-2"
        >
          {whole ? (
            <span className="rounded-md bg-background/95 px-3 py-2 text-xs shadow">
              Select a line to explore its run
            </span>
          ) : (
            <>
              {!compact && <Reading row={row} />}
              {!inlineScore && ballStatus}
            </>
          )}
        </div>
        <a
          className="absolute bottom-0 right-0 bg-background/90 px-1 text-2xs text-foreground hover:underline"
          href="https://www.openstreetmap.org/copyright"
          rel="noreferrer"
          target="_blank"
        >
          © OpenStreetMap contributors
        </a>
      </div>
      <div
        className={
          'flex shrink-0 flex-col justify-center border-border bg-background ' +
          (sideControls ? 'w-60 overflow-y-auto border-l' : 'border-t')
        }
      >
        {compact && <Reading row={row} compact />}
        {inlineScore && (
          <div className="flex h-7 shrink-0 items-center justify-center px-1">
            {ballStatus ?? (
              <p className="text-2xs text-muted-foreground">
                Drag to {flat ? 'pan' : 'turn'} · Pinch or scroll to zoom
              </p>
            )}
          </div>
        )}
        <div
          className={
            'flex shrink-0 items-center md:justify-center ' + (sideControls ? 'gap-1 px-1 pb-1' : 'gap-2 px-3 py-2')
          }
        >
          <Button
            size="sm"
            className={action}
            disabled={!view}
            onClick={() => {
              if (playing) home()
              setWhole(false)
              setRelease((n) => n + 1)
            }}
          >
            {!sideControls && (balls ? <RotateCcw aria-hidden="true" /> : <CircleDot aria-hidden="true" />)}
            {balls ? 'Drop again' : 'Drop balls'}
          </Button>
          {!plan.static && (
            <Button size="sm" variant="outline" className={action} disabled={!view} onClick={togglePlayback}>
              {!sideControls && (playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />)}
              {playing ? 'Pause' : 'Follow run'}
            </Button>
          )}
          <Button
            size="sm"
            variant={surface.depthM ? 'default' : 'outline'}
            className={action}
            aria-pressed={surface.depthM > 0}
            onClick={onSnow}
          >
            {!sideControls && <Snowflake aria-hidden="true" />} Snow
          </Button>
          {!sideControls && (
            <span className="ml-2 hidden text-xs text-muted-foreground lg:inline">
              {surface.depthM ? 'Simulated snow · ' + surface.depthM + ' m' : 'Bare ground'}
            </span>
          )}
        </div>
        <RunStrip
          ribbon={ribbon}
          compact={compact}
          index={Math.min(index, end)}
          onSeek={(value) => {
            setWhole(false)
            seek(value)
          }}
        />
      </div>
    </div>
  )
}
