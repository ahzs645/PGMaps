import { drawAxes, drawLayers, sectionFrame } from '@/lib/section'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { useElementSize } from '@/hooks/useElementSize'
import { color as hslColour } from 'd3'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { IsolatedPoint, TreeCrop } from './treeIsolation'
import { TREE_COLOURS } from './treeIsolation'
import { prepareTreeProfileRange } from './treeProfiles'
import { inPolygon, pointKey, type InspectionState, type ProfileSettings } from './treeInspection'
export type ProfileInteraction = 'pick' | 'pan' | 'polygon' | 'seed'

const heightColour = (height: number) => `hsl(${240 - Math.min(height / 40, 1) * 240}, 85%, 38%)`
const treeColour = (group: string) =>
  TREE_COLOURS[[...group].reduce((s, c) => s + c.charCodeAt(0), 0) % TREE_COLOURS.length]

/** The returns for a report, in the colours on screen: one series a tree, or one every 5 m of height. */
function returnSeries(
  points: readonly { horizontal: number; height: number; group: string }[],
  colour: ProfileSettings['colour'],
) {
  const series = new Map<string, { name: string; color: string; points: { x: number; y: number }[] }>()
  const kindOf = (p: (typeof points)[number]) => {
    if (p.group === '0') return { name: 'Rejected', color: '#cbd5e1' }
    if (colour === 'segment')
      // A report holds 32 series.
      return series.has(p.group) || series.size < 30
        ? { name: p.group, color: treeColour(p.group) }
        : { name: 'Other trees', color: '#6b7280' }
    if (colour !== 'height') return { name: 'Returns', color: '#111111' }
    const from = Math.min(8, Math.floor(p.height / 5)) * 5
    const name = from === 40 ? '40 m and over' : `${from} to ${from + 5} m`
    return { name, color: hslColour(heightColour(from + 2.5))!.formatHex() }
  }
  for (const p of [...points].sort((a, b) => (colour === 'height' ? a.height - b.height : 0))) {
    const kind = kindOf(p)
    const found = series.get(kind.name) ?? { ...kind, points: [] }
    found.points.push({ x: p.horizontal, y: p.height })
    series.set(kind.name, found)
  }
  return [...series.values()]
}

/** The profile's size before its frame is measured. */
const PROFILE_START = { width: 420, height: 360 }
export function ProfileCanvas({
  crop,
  settings,
  assignments,
  picked,
  selected,
  seeds,
  interaction,
  onPick,
  onSelection,
  onSeed,
  onView,
  sharedHeight,
  sharedRadius,
}: {
  crop: TreeCrop
  settings: ProfileSettings
  assignments: InspectionState['assignments']
  picked: string | null
  selected: Set<string>
  seeds: IsolatedPoint[]
  interaction: ProfileInteraction
  onPick: (p: IsolatedPoint) => void
  onSelection: (keys: string[]) => void
  onSeed: (p: IsolatedPoint) => void
  onView: (patch: Partial<ProfileSettings>) => void
  sharedHeight: number
  sharedRadius: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null)
  const [polygon, setPolygon] = useState<[number, number][]>([])
  const measured = useElementSize(host, { box: 'content', initial: PROFILE_START })
  // The plot keeps 180 px each way, however small its frame.
  const size = useMemo(
    () => ({ width: Math.max(180, measured.width), height: Math.max(180, measured.height) }),
    [measured],
  )
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  const prepared = useMemo(
    () => prepareTreeProfileRange(crop, { minHeight: settings.minHeight, maxHeight: settings.maxHeight }),
    [crop, settings.minHeight, settings.maxHeight],
  )
  const points = useMemo(() => {
    const angle = (settings.angle * Math.PI) / 180
    return prepared.points
      .map((p) => ({
        ...p,
        key: pointKey(p.original),
        horizontal: p.east * Math.cos(angle) + p.north * Math.sin(angle),
        depth: -p.east * Math.sin(angle) + p.north * Math.cos(angle),
      }))
      .filter(
        (p) =>
          p.height >= settings.minHeight &&
          p.height <= settings.maxHeight &&
          (settings.showRejected || assignments[p.key] !== '0') &&
          (settings.mode === 'whole' || Math.abs(p.depth - settings.offset) <= settings.width / 2 + 1e-8),
      )
  }, [
    prepared,
    settings.angle,
    settings.minHeight,
    settings.maxHeight,
    settings.mode,
    settings.offset,
    settings.width,
    settings.showRejected,
    assignments,
  ])
  const top = settings.lockScale ? sharedHeight : Math.max(5, prepared.maximum),
    radius = settings.lockScale ? sharedRadius : prepared.radius + 1
  const scale = Math.min((size.width - 70) / (radius * 2), (size.height - 65) / top) * settings.zoom
  // One scale both ways, centred on the trunk, with the reader's pan. The ground stays 35 px above the foot.
  const frame = useMemo(() => {
    const { width, height } = size
    const across = (at: number) => (at - width / 2) / scale - settings.panX
    const foot = height - 35
    return sectionFrame(size, [across(40), across(width - 10)], [-settings.panY, (foot - 20) / scale - settings.panY], {
      left: 40,
      right: 10,
      top: 20,
      bottom: 35,
    })
  }, [size, scale, settings.panX, settings.panY])
  const polygonKey = JSON.stringify([
    crop.id,
    interaction,
    settings.angle,
    settings.mode,
    settings.width,
    settings.offset,
  ])
  const [previousPolygonKey, setPreviousPolygonKey] = useState(polygonKey)
  if (previousPolygonKey !== polygonKey) {
    setPreviousPolygonKey(polygonKey)
    setPolygon([])
  }
  const colourOf = useCallback(
    (p: { key: string; height: number }) => {
      const group = assignments[p.key] ?? crop.id
      if (p.key === picked) return '#e11d48'
      if (selected.has(p.key)) return '#f59e0b'
      if (group === '0') return '#cbd5e1'
      if (settings.colour === 'height') return heightColour(p.height)
      if (settings.colour === 'segment') return treeColour(group)
      return '#111'
    },
    [assignments, crop.id, picked, selected, settings.colour],
  )
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    c.width = size.width * ratio
    c.height = size.height * ratio
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(ratio, ratio)
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, size.width, size.height)
    ctx.fillStyle = '#fff1df'
    ctx.fillRect(frame.left, frame.y(2), frame.right - frame.left, frame.y(0) - frame.y(2))
    ctx.font = '11px Arial'
    const every = Math.max(1, Math.ceil(Math.max(radius / 3, 40 / scale)))
    const labels = (from: number, to: number, step: number) => {
      const out = []
      for (let value = from; value <= to; value += step) out.push({ value, label: String(value) })
      return out
    }
    drawAxes(ctx, frame, {
      x: { ticks: labels(Math.ceil(-radius / every) * every, radius, every) },
      y: { grid: true, ticks: labels(0, top, top > 30 ? 10 : 5) },
      text: '#374151',
      grid: '#e5e7eb',
    })
    ctx.fillStyle = '#374151'
    ctx.textAlign = 'center'
    ctx.fillText('Horizontal offset (m)', size.width / 2, size.height - 4)
    ctx.textAlign = 'left'
    ctx.fillText('Height above terrain (m)', 45, 14)
    ctx.save()
    ctx.beginPath()
    ctx.rect(frame.left, frame.top, frame.right - frame.left, frame.bottom - frame.top)
    ctx.clip()
    const dots = points.map((p) => ({
      x: p.horizontal,
      y: p.height,
      color: colourOf(p),
      size: p.key === picked ? 5 : undefined,
    }))
    // Keep the selected return above later, overlapping canopy points.
    const marker = picked === null ? -1 : points.findIndex((p) => p.key === picked)
    if (marker >= 0) dots.push(...dots.splice(marker, 1))
    drawLayers(ctx, frame, [
      {
        kind: 'dots',
        color: '#111',
        size: settings.pointSize,
        points: dots,
      },
      {
        kind: 'line',
        color: '#f59e0b',
        points: polygon.map(([x, y]) => ({ x, y })),
      },
    ])
    ctx.strokeStyle = '#2563eb'
    ctx.lineWidth = 2
    for (const seed of seeds) {
      const p = points.find((p) => p.key === pointKey(seed))
      if (p) ctx.strokeRect(frame.x(p.horizontal) - 5, frame.y(p.height) - 5, 10, 10)
    }
    ctx.restore()
  }, [points, picked, seeds, settings.pointSize, size, polygon, scale, radius, top, frame, colourOf])
  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as [number, number]
  }
  const nearest = (px: number, py: number) => {
    let best: (typeof points)[number] | null = null,
      d = 144
    for (const p of points) {
      const dist = (frame.x(p.horizontal) - px) ** 2 + (frame.y(p.height) - py) ** 2
      if (dist < d) {
        d = dist
        best = p
      }
    }
    return best
  }
  return (
    <FigureMenu
      className="h-full min-h-[180px] bg-white"
      ref={host}
      build={() =>
        plots.scatter(
          'Survey returns · ' + crop.id,
          'Offset (m)',
          'Height (m)',
          returnSeries(
            points.map((p) => ({ ...p, group: assignments[p.key] ?? crop.id })),
            settings.colour,
          ),
        )
      }
    >
      <canvas
        ref={canvas}
        className="block h-full w-full touch-none outline-none"
        tabIndex={0}
        aria-label={`Interactive side profile for ${crop.id}; ${points.length} observed returns. Use the point list for keyboard inspection.`}
        onPointerDown={(e) => {
          if (e.button) return
          const [px, py] = pos(e)
          if (interaction === 'pan') {
            drag.current = { x: px, y: py, panX: settings.panX, panY: settings.panY }
            e.currentTarget.setPointerCapture(e.pointerId)
          } else if (interaction === 'polygon') setPolygon((p) => [...p, [frame.invertX(px), frame.invertY(py)]])
          else {
            const p = nearest(px, py)
            if (p) (interaction === 'seed' ? onSeed : onPick)(p.original)
          }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const [px, py] = pos(e)
          onView({
            lockScale: false,
            panX: Math.max(-100, Math.min(100, drag.current.panX + (px - drag.current.x) / scale)),
            panY: Math.max(-100, Math.min(100, drag.current.panY - (py - drag.current.y) / scale)),
          })
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
        onDoubleClick={() => {
          if (interaction === 'polygon' && polygon.length >= 3) {
            onSelection(points.filter((p) => inPolygon([p.horizontal, p.height], polygon)).map((p) => p.key))
            setPolygon([])
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setPolygon([])
          if (e.key === 'Enter' && polygon.length >= 3) {
            onSelection(points.filter((p) => inPolygon([p.horizontal, p.height], polygon)).map((p) => p.key))
            setPolygon([])
          }
        }}
        onWheel={(e) => {
          e.preventDefault()
          onView({ lockScale: false, zoom: Math.max(1, Math.min(8, settings.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))) })
        }}
      />
      {interaction === 'polygon' && (
        <div className="absolute bottom-6 left-12 flex gap-2 bg-white/95 p-1 text-3xs text-slate-700">
          <button
            className="underline"
            disabled={polygon.length < 3}
            onClick={() => {
              onSelection(points.filter((p) => inPolygon([p.horizontal, p.height], polygon)).map((p) => p.key))
              setPolygon([])
            }}
          >
            Finish polygon ({polygon.length} vertices)
          </button>
          <button className="underline" onClick={() => setPolygon([])}>
            Clear
          </button>
        </div>
      )}
    </FigureMenu>
  )
}
