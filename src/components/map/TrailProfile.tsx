import type { Scrub } from './useTrailCursor'
import { useState, type PointerEvent } from 'react'

type Props = {
  projectLine?: (points: readonly { x: number; y: number }[]) => string | null
  samples: number[]
  distance: number
  relative?: boolean
  dark?: boolean
  color?: string
  onScrub?: Scrub
}

/** Samples are equally spaced by ground distance. A relative trace has no
 * known vertical units, so it never displays a height or a computed grade. */
export function TrailProfile({ projectLine, samples, distance, relative, dark, color, onScrub }: Props) {
  const [cursor, setCursor] = useState<number>()
  const low = Math.min(...samples),
    high = Math.max(...samples),
    span = high - low || 1
  const ink = dark && color === '#000000' ? '#e2e8f0' : (color ?? (dark ? '#73d990' : '#268246'))
  const count = samples.length - 1
  const x = (i: number) => 8 + (i * 304) / count
  const y = (v: number) => 70 - ((v - low) * 62) / span
  const line =
    projectLine?.(samples.map((v, i) => ({ x: x(i), y: y(v) }))) ??
    samples.map((v, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(v)).join(' ')
  const metres = (v: number) => (v >= 1000 ? +(v / 1000).toFixed(2) + ' km' : Math.round(v) + ' m')
  const heightAt = (i: number) => {
    const lower = Math.floor(i),
      upper = Math.ceil(i)
    return samples[lower] + (samples[upper] - samples[lower]) * (i - lower)
  }
  function move(i?: number) {
    setCursor(i)
    if (onScrub)
      void onScrub(
        i == null
          ? null
          : {
              fraction: i / count,
              distance: metres((distance * i) / count),
              elevation: relative ? null : Math.round(heightAt(i)) + ' m',
            },
      ).catch(() => {})
  }
  const detail =
    cursor === undefined
      ? relative
        ? 'Relative elevation'
        : Math.round(low) + ' – ' + Math.round(high) + ' m'
      : metres((distance * cursor) / count) +
        (relative ? ' from start' : ' · ' + +heightAt(cursor).toFixed(1) + ' m elevation')
  const base = relative ? 81 : 93
  function point(e: PointerEvent<SVGSVGElement>) {
    const b = e.currentTarget.getBoundingClientRect()
    if (b.width) move(Math.max(0, Math.min(1, (((e.clientX - b.left) * 320) / b.width - 8) / 304)) * count)
  }
  return (
    <div style={{ width: '100%', fontFamily: 'system-ui,sans-serif', color: dark ? '#bfd0c9' : '#496458' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
        <strong>{relative ? 'Profile' : 'Elevation'}</strong>
        <span>{detail}</span>
      </div>
      <svg
        viewBox={'0 0 320 ' + (base + (relative ? 22 : 34))}
        role="slider"
        aria-label="Trail profile by distance"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={count}
        aria-valuenow={cursor ?? 0}
        aria-valuetext={detail}
        style={{
          display: 'block',
          outline: 'none', // the cursor shows where the keyboard is
          width: '100%',
          maxHeight: relative ? 102 : 126,
          cursor: 'crosshair',
          touchAction: 'none',
          userSelect: 'none',
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            move(Math.max(0, Math.min(count, Math.round(cursor ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))))
          } else if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault()
            move(e.key === 'Home' ? 0 : count)
          }
        }}
        preserveAspectRatio="none"
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || e.buttons === 1) point(e)
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          point(e)
        }}
        onPointerCancel={() => move()}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !e.buttons) move()
        }}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <path
            key={i}
            d={'M' + (8 + i * 76) + ' 6 V' + base}
            stroke="currentColor"
            opacity=".12"
            strokeDasharray="2 3"
          />
        ))}
        <path d={line + ' L312 ' + base + ' H8 Z'} fill={ink} opacity=".14" />
        <path d={line} fill="none" stroke={ink} strokeWidth="2.2" strokeLinejoin="round" />
        {!relative &&
          samples.slice(1).map((v, i) => {
            const change = Math.max(-15, Math.min(15, ((v - samples[i]) * count * 85) / distance))
            return (
              <rect
                key={i}
                x={x(i)}
                width={304 / count}
                y={base - Math.max(0, change)}
                height={Math.abs(change)}
                fill={ink}
                opacity=".48"
              />
            )
          })}
        <path d={'M8 ' + base + ' H312'} stroke="currentColor" opacity=".22" />
        <circle cx={8} cy={y(samples[0])} r={3.5} fill="#16a34a" stroke="white" />
        <rect x={309} y={y(samples[count]) - 3} width={6} height={6} fill="#dc2626" stroke="white" />
        {cursor !== undefined && (
          <>
            <path d={'M' + x(cursor) + ' 5V' + base} stroke="currentColor" strokeDasharray="2 2" />
            <circle cx={x(cursor)} cy={y(heightAt(cursor))} r={4} fill={ink} stroke="white" />
          </>
        )}
        {[0, 0.5, 1].map((t) => (
          <text
            key={t}
            x={8 + t * 304}
            y={base + (relative ? 16 : 29)}
            fontSize="10"
            fill="currentColor"
            textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}
          >
            {metres(t * distance)}
          </text>
        ))}
      </svg>
    </div>
  )
}
