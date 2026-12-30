import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { InfoTip } from '@/components/ui/info-tip'
import { MapGradientLegendItem } from '@/components/ui/map-panels'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { TextButton } from '@/components/ui/text-button'
import type { SatelliteGrid } from '../imagery/satelliteGrid'
import { readChange } from './change'
import {
  PATCH_RADIUS,
  displacement,
  patternPosition,
  type MotionPair,
  type PatternAnalysis,
  type PatternMatch,
} from './motion'
import { CLOUD_HEIGHT_STOPS, cloudHeightColor } from './types'

// Weak keys keep repeat archive playback cheap without retaining old live
// scans. The analysis runs only after selecting Pattern motion.
const results = new WeakMap<SatelliteGrid, WeakMap<SatelliteGrid, PatternAnalysis>>()
const colors = CLOUD_HEIGHT_STOPS.map(([, color]) => color)
const side = 2 * PATCH_RADIUS + 1
const center = side / 2

export function MotionPanel({ current, previous }: MotionPair) {
  const [reply, setReply] = useState<MotionPair & { result: PatternAnalysis }>()
  const cached = results.get(current)?.get(previous)
  useEffect(() => {
    if (cached) return
    let worker: Worker | undefined
    let active = true
    function done(result: PatternAnalysis) {
      if (!active) return
      active = false
      worker?.terminate()
      if (!result.message) {
        const byPrevious = results.get(current) ?? new WeakMap<SatelliteGrid, PatternAnalysis>()
        byPrevious.set(previous, result)
        results.set(current, byPrevious)
      }
      setReply({ current, previous, result })
    }
    function failed() {
      done({ message: 'Could not compare these scans. Reopen the panel to try again.', matches: [], tested: 0 })
    }
    try {
      worker = new Worker(new URL('./motion.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<PatternAnalysis>) => done(data)
      worker.onerror = failed
      worker.onmessageerror = failed
      worker.postMessage({ previous, current } satisfies MotionPair)
    } catch {
      queueMicrotask(failed)
    }
    return () => {
      if (active) worker?.terminate()
      active = false
    }
  }, [current, previous, cached])
  const result = cached ?? (reply?.current === current && reply.previous === previous ? reply.result : null)
  if (!result) return <p role="status">Matching cloud patterns…</p>
  if (result.message) return <p role="status">{result.message}</p>
  if (!result.matches.length)
    return (
      <p role="status">No clear shifts in {result.tested} patches. Clouds can still move below the grid resolution.</p>
    )
  const key = [current.sourceUrl, current.time, previous.sourceUrl, ...current.bounds].join()
  return <MotionPlot key={key} current={current} previous={previous} {...result} />
}

// Only the marker positions are interpolated between scans.
function scanPixels(grid: SatelliteGrid) {
  const { width, height, heights } = grid
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const metres = heights[(height - y - 1) * width + x]
      if (!(metres >= 0 && metres <= 20_000)) continue
      const i = 4 * (y * width + x)
      rgba.set(cloudHeightColor(metres / 1000), i)
      rgba[i + 3] = 255
    }
  }
  return { rgba, width, height }
}

function ScanCanvas({
  scan,
  focus,
  ...props
}: ComponentProps<'canvas'> & { scan: ReturnType<typeof scanPixels>; focus?: PatternMatch }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const { rgba, width, height } = scan
    const x = focus ? PATCH_RADIUS - focus.x : 0
    const y = focus ? PATCH_RADIUS - (height - 1 - focus.y) : 0
    ctx.putImageData(new ImageData(rgba, width, height), x, y)
  }, [scan, focus])
  return (
    <canvas
      ref={canvas}
      width={focus ? side : scan.width}
      height={focus ? side : scan.height}
      className="block w-full rounded bg-[#06101c] ring-1 ring-border [image-rendering:pixelated]"
      {...props}
    />
  )
}

function MotionPlot({ current, previous, matches, tested }: MotionPair & PatternAnalysis) {
  const [index, setIndex] = useState(0)
  const [progress, seek] = useState(0)
  const [playing, play] = useState(false)
  const reduced = useReducedMotion()
  const reading = useId()
  const match = matches[index]
  const phase = progress / 100
  const reference = phase === 1 ? current : previous
  const scan = useMemo(() => scanPixels(reference), [reference])
  const { width, height } = scan
  const { eastKm, northKm, direction, km } = displacement(current, match)
  const { lng, lat } = readChange(current, previous, match.x, height - 1 - match.y)
  const position = patternPosition(match, phase)
  const select = (n: number) => setIndex((n + matches.length) % matches.length)
  const label = progress === 0 ? 'Start' : progress === 100 ? 'End' : 'Estimated · ' + progress + '%'
  // One deliberate pass, never autoplay or loop. The slider remains
  // available for reduced motion and cancels any pending playback step.
  if (playing && reduced) play(false)
  useEffect(() => {
    if (!playing || reduced) return
    const timer = setTimeout(() => {
      const next = Math.min(100, progress + 2)
      seek(next)
      if (next === 100) play(false)
    }, 50)
    return () => clearTimeout(timer)
  }, [playing, reduced, progress])

  return (
    <>
      <div className="flex flex-wrap items-center justify-between">
        <span className="inline-flex items-center gap-1 font-medium text-foreground">
          {matches.length} of {tested} patches matched
          <InfoTip label="How pattern shifts are estimated">
            We compare 15 × 15 grid cells at whole-cell offsets. Both scans need at least 80% paired heights and a
            standard deviation of 500 m or more. The best correlation must reach 0.85 and beat every alternative by 0.04
            in both directions. We require an exact reverse match and agreement with a neighbour. The score measures
            similarity.
          </InfoTip>
        </span>
        <span>Height · {reference.time.slice(11, 16)} UTC</span>
      </div>
      <div className="relative mx-auto" style={{ maxWidth: (164 * width) / height }}>
        <ScanCanvas
          scan={scan}
          role="button"
          tabIndex={0}
          aria-label="Select a cloud pattern. Use arrow keys for the next or previous match, Enter for the strongest."
          aria-describedby={reading}
          onClick={(e) => {
            if (!e.detail) return select(0)
            const box = e.currentTarget.getBoundingClientRect()
            let nearest = 16
            let chosen = index
            matches.forEach((m, i) => {
              const p = patternPosition(m, phase)
              const dx = box.left + ((p.x + 0.5) * box.width) / width - e.clientX
              const dy = box.top + ((height - p.y - 0.5) * box.height) / height - e.clientY
              const d = Math.hypot(dx, dy)
              if (d < nearest) {
                nearest = d
                chosen = i
              }
            })
            select(chosen)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') select(index + 1)
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') select(index - 1)
            else if (e.key === 'Enter' || e.key === ' ') select(0)
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        />
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full"
          viewBox={`0 0 ${width} ${height}`}
        >
          {matches.map((m, i) => {
            const p = patternPosition(m, phase)
            const angle = (-Math.atan2(m.dy, m.dx) * 180) / Math.PI
            return (
              <path
                key={i}
                d="M-4 -1.3H0V-3.4L5 0L0 3.4V1.3H-4Z"
                transform={`translate(${p.x + 0.5} ${height - p.y - 0.5}) rotate(${angle}) scale(${Math.max(width, height) / 195})`}
                fill={i === index ? '#ffe156' : '#fff'}
                stroke="#05182a"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            )
          })}
          <rect
            x={match.x - PATCH_RADIUS}
            y={height - 1 - match.y - PATCH_RADIUS}
            width={side}
            height={side}
            fill="none"
            stroke="#081725"
            strokeWidth="3"
          />
          <rect
            x={match.x - PATCH_RADIUS}
            y={height - 1 - match.y - PATCH_RADIUS}
            width={side}
            height={side}
            fill="none"
            stroke="#ffe156"
            strokeWidth="1.4"
          />
        </svg>
      </div>
      <MapGradientLegendItem minLabel="0 km ASL" maxLabel="20 km" colors={colors} />
      <div className="flex items-center justify-between gap-2">
        <TextButton aria-label="Previous matched patch" onClick={() => select(index - 1)}>
          <ChevronLeft size={16} />
          Prev
        </TextButton>
        <span>
          Patch {index + 1} / {matches.length}
        </span>
        <TextButton aria-label="Next matched patch" onClick={() => select(index + 1)}>
          Next
          <ChevronRight size={16} />
        </TextButton>
      </div>
      <div className="flex items-center gap-3">
        <div className="relative w-2/5 shrink-0">
          <ScanCanvas scan={scan} focus={match} aria-hidden="true" />
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full"
            viewBox={`0 0 ${side} ${side}`}
          >
            <line
              x1={center}
              y1={center}
              x2={center + match.dx}
              y2={center - match.dy}
              stroke="#061324"
              strokeWidth=".55"
            />
            <circle cx={center} cy={center} r=".31" fill="white" stroke="#061324" strokeWidth=".16" />
            <circle
              cx={center + match.dx}
              cy={center - match.dy}
              r=".33"
              fill="white"
              stroke="#061324"
              strokeWidth=".16"
            />
            <circle
              cx={center + position.x - match.x}
              cy={center - position.y + match.y}
              r=".58"
              fill="#ffe156"
              stroke="#061324"
              strokeWidth=".24"
            />
          </svg>
        </div>
        <div id={reading} role="status" aria-atomic="true" className="space-y-0.5 tabular-nums">
          <strong className="block text-sm text-foreground">
            ≈ {Math.round(km)} km {direction}
          </strong>
          <div>Over 10 min · Estimate</div>
          <div>
            Start {lat.toFixed(2)}°, {lng.toFixed(2)}°
          </div>
          <div>Correlation {match.correlation.toFixed(2)}</div>
          <div>
            Grid ≈ {Math.round(eastKm)} × {Math.round(northKm)} km
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {!reduced && (
          <TextButton
            aria-label={playing ? 'Pause pattern motion' : 'Play pattern motion'}
            onClick={() => {
              if (progress === 100) seek(0)
              play(!playing)
            }}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
            {playing ? 'Pause' : 'Play'}
          </TextButton>
        )}
        <NumericRangeField
          className="min-w-0 flex-1"
          label="Position"
          display={label}
          value={progress}
          onChange={(value) => {
            play(false)
            seek(value)
          }}
        />
      </div>
      <p>
        North up. Arrows show direction only. Select one to see the estimated shift. Only marker positions change until
        the final scan.
      </p>
      <p>
        Changing clouds and parallax can cause errors larger than one cell. These estimates cannot determine wind or
        predict storm movement.
      </p>
    </>
  )
}
