import { useState, type PointerEvent } from 'react'
import { formatClock, formatHeight, formatSpeed, formatTrackDistance } from '@/lib/activity/format'
import type { DistanceUnits } from '@/lib/activity/trackStats'

type Props = {
  projectLine?: (points: readonly { x: number; y: number }[]) => string | null
  /** Values at equal steps from 0 to `span` (`ActivityStats.series`). */
  values: number[]
  /** Metres for a distance axis, milliseconds for a time axis. */
  span: number
  x: 'distance' | 'time'
  quantity: 'elevation' | 'speed'
  units: DistanceUnits
  dark?: boolean
  color?: string
}

/**
 * A recorded track's elevation by distance or speed by time, with a cursor that reads a value. The sibling of
 * `TrailProfile` for a track: it draws any series of `activityStats`, in metric or imperial units, and has
 * no map scrub. Field shows it through `TrackGraphDOM`; the web's field notes show it directly.
 */
export function TrackGraph({ projectLine, values, span, x, quantity, units, dark, color }: Props) {
  const [cursor, setCursor] = useState<number>()
  if (values.length < 2 || !(span > 0)) return null
  const low = quantity === 'speed' ? 0 : Math.min(...values)
  const high = Math.max(...values)
  const range = high - low || 1
  const ink = color ?? (quantity === 'speed' ? (dark ? '#7cc4ff' : '#1d6fb8') : dark ? '#73d990' : '#268246')
  const count = values.length - 1
  const px = (i: number) => 8 + (i * 304) / count
  const py = (v: number) => 70 - ((v - low) * 62) / range
  const line =
    projectLine?.(values.map((v, i) => ({ x: px(i), y: py(v) }))) ??
    values.map((v, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(v).toFixed(1)).join(' ')
  const value = (v: number) => (quantity === 'speed' ? formatSpeed(v, units) : formatHeight(v, units))
  const along = (f: number) => (x === 'time' ? formatClock(span * f) : formatTrackDistance(span * f, units))
  const at = (i: number) => {
    const lower = Math.floor(i)
    const upper = Math.min(count, Math.ceil(i))
    return values[lower] + (values[upper] - values[lower]) * (i - lower)
  }
  const title = quantity === 'speed' ? 'Speed' : 'Elevation'
  const detail =
    cursor === undefined
      ? quantity === 'speed'
        ? 'Top ' + value(high)
        : value(low) + ' – ' + value(high)
      : along(cursor / count) + ' · ' + value(at(cursor))
  const base = 93
  function point(e: PointerEvent<SVGSVGElement>) {
    const b = e.currentTarget.getBoundingClientRect()
    if (b.width) setCursor(Math.max(0, Math.min(1, (((e.clientX - b.left) * 320) / b.width - 8) / 304)) * count)
  }
  return (
    <div style={{ width: '100%', fontFamily: 'system-ui,sans-serif', color: dark ? '#bfd0c9' : '#496458' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      <svg
        viewBox={'0 0 320 ' + (base + 34)}
        role="slider"
        aria-label={title + (x === 'time' ? ' by time' : ' by distance')}
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={count}
        aria-valuenow={Math.round(cursor ?? 0)}
        aria-valuetext={detail}
        style={{
          display: 'block',
          outline: 'none', // the cursor shows where the keyboard is
          width: '100%',
          maxHeight: 126,
          cursor: 'crosshair',
          touchAction: 'none',
          userSelect: 'none',
        }}
        preserveAspectRatio="none"
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault()
            setCursor(Math.max(0, Math.min(count, Math.round(cursor ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))))
          } else if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault()
            setCursor(e.key === 'Home' ? 0 : count)
          }
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || e.buttons === 1) point(e)
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          point(e)
        }}
        onPointerCancel={() => setCursor(undefined)}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && !e.buttons) setCursor(undefined)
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
        <path d={'M8 ' + base + ' H312'} stroke="currentColor" opacity=".22" />
        {cursor !== undefined && (
          <>
            <path d={'M' + px(cursor) + ' 5V' + base} stroke="currentColor" strokeDasharray="2 2" />
            <circle cx={px(cursor)} cy={py(at(cursor))} r={4} fill={ink} stroke="white" />
          </>
        )}
        {[0, 0.5, 1].map((t) => (
          <text
            key={t}
            x={8 + t * 304}
            y={base + 29}
            fontSize="10"
            fill="currentColor"
            textAnchor={t === 0 ? 'start' : t === 1 ? 'end' : 'middle'}
          >
            {along(t)}
          </text>
        ))}
      </svg>
    </div>
  )
}
