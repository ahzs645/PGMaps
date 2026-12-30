import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { Pause, Play, StepForward, X } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { sectionFigure, frameTicks, type Layer } from '@/lib/section'
import { CorridorPlot } from '../shell/CorridorPlot'
import { models, type Ground, type NodeXY, type Profile } from './catalogue'
import { stationAt, traceDistance } from './profileTrace'

export function GroundProfile({
  grid,
  profile,
  cursor,
  close,
  mapped,
}: {
  grid: Ground
  profile: Profile
  cursor: (p: NodeXY | undefined) => void
  close: () => void
  mapped?: string
}) {
  const [position, setPosition] = useState<number | null>(null)
  const [start, playFrom] = useState<number | null>(null)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  // Reduced motion turned on during a trace ends it, so turning it off later cannot resume it.
  if (start !== null && reduced) playFrom(null)
  const playing = start !== null && !reduced
  const { points, length, grade, rise, low, high } = profile
  const layers = useMemo<Layer[]>(
    () => [
      { kind: 'area', points, color: '#365d70', opacity: 0.65 },
      { kind: 'line', points, color: '#91e8ea', print: '#136f7f', size: 1.6, name: 'Terrain' },
    ],
    [points],
  )
  const show = useEffectEvent((x: number | null) => {
    const point = x === null ? null : stationAt(profile, x)
    cursor(point?.y == null ? undefined : point.at)
  })
  useEffect(() => {
    show(position)
  }, [position, profile])

  useEffect(() => {
    if (start === null || reduced) return
    const began = performance.now()
    let frame = 0
    const advance = (now: number) => {
      const x = traceDistance(length, start, Math.max(0, now - began))
      setPosition(x)
      if (x < length) frame = requestAnimationFrame(advance)
      else playFrom(null)
    }
    const pause = () => {
      if (document.hidden) playFrom(null)
    }
    document.addEventListener('visibilitychange', pause)
    frame = requestAnimationFrame(advance)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', pause)
    }
  }, [start, length, reduced])
  const stopAt = (x: number | null) => {
    playFrom(null)
    setPosition(x)
  }
  const toggle = () => {
    if (playing) return playFrom(null)
    const x = position === null || position >= length ? 0 : position
    if (reduced) return stopAt(position === x ? Math.min(length, x + length / 20) : x)
    setPosition(x)
    playFrom(x)
  }
  const title = models[grid.site].name + ' · ground profile' + (mapped ? ' · ' + mapped : '')
  const description =
    (grid.survey ? 'LidarBC ' + grid.survey + (grid.site === 'fording' ? ' sheet' : '') : 'NRCan MRDEM-30') +
    ' · ' +
    grid.step +
    ' m grid. Gaps have no elevation.' +
    (mapped ? ' Terrain under a mapped line. Path © OpenStreetMap contributors, ODbL 1.0.' : '')
  const describe = (x: number | null) => {
    const p = x === null ? null : stationAt(profile, x)
    return p
      ? Math.round(p.x) + ' m along · ' + (p.y === null ? 'No elevation' : p.y.toFixed(1) + ' m elevation')
      : 'Select a point on the profile'
  }
  return (
    <section className="tt-profile" aria-label="Ground profile">
      <div>
        <strong>
          {Math.round(length).toLocaleString('en-CA')} m {mapped ? 'along' : 'across'}
        </strong>
        {rise === null ? (
          <span>Gaps in survey</span>
        ) : (
          <span>
            {rise > 0 ? '+' : ''}
            {rise.toFixed(1)} m rise{grade !== null ? ' · ' + grade.toFixed(1) + '% ground grade' : ''}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="xs"
            touchSize="default"
            variant="secondary"
            aria-label={reduced ? 'Step along profile' : playing ? 'Pause profile' : 'Play profile'}
            title={reduced ? 'Advance along the profile' : 'Follow the white marker over the terrain'}
            onClick={toggle}
          >
            {reduced ? <StepForward /> : playing ? <Pause /> : <Play />}
            {reduced ? 'Step' : playing ? 'Pause' : 'Trace'}
          </Button>
          <Button size="icon-xs" touchSize="default" variant="ghost" aria-label="Close profile" onClick={close}>
            <X />
          </Button>
        </div>
      </div>
      <div className="tt-profile-stats">
        <span>
          Range {low.toFixed(1)}–{high.toFixed(1)} m
        </span>
        {profile.ascent !== null && profile.descent !== null && (
          <>
            <span>
              {points[0].y!.toFixed(1)} → {points[points.length - 1].y!.toFixed(1)} m
            </span>
            <span>
              Ascent {profile.ascent.toFixed(1)} m · Descent {profile.descent.toFixed(1)} m
            </span>
          </>
        )}
      </div>
      <FigureMenu
        build={() => sectionFigure({ title, description, xLabel: 'Grid distance (m)', unit: 'Elevation (m)', layers })}
      >
        <CorridorPlot
          label={title}
          layers={layers}
          x={[0, length]}
          y={[low - 5, high + 5]}
          height={135}
          inset={{ top: 10, left: 48, right: 20, bottom: 24 }}
          xAxis={(frame) => ({ ticks: frameTicks(frame, 'x').map((value) => ({ value, label: value + ' m' })) })}
          yAxis={(frame) => ({
            ticks: frameTicks(frame, 'y').map((value) => ({ value, label: value + ' m' })),
            grid: true,
          })}
          scan={{ step: 1, big: grid.step, page: length / 10 }}
          cursor={position}
          describe={describe}
          onCursor={stopAt}
          readings={(x) => [{ y: stationAt(profile, x).y, color: '#ffffff' }]}
        />
      </FigureMenu>
      <p>
        {position === null
          ? mapped
            ? 'Terrain under ' + mapped + ' · Follow the white marker on the model.'
            : 'Select another start point to measure again.'
          : describe(position)}
      </p>
    </section>
  )
}
