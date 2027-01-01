import { useId, useRef, useState, type PointerEvent } from 'react'
import type { InkEdit } from './InkEdit'
import {
  transformMark,
  maxSamples,
  maxStrokes,
  type Ink,
  asMark,
  mark,
  validInk,
  palette,
  type Tool,
} from '@/lib/fieldNotes/markup'
import type { LngLat } from '@/lib/geo/mapSketch'
type Props = {
  edit?: InkEdit
  tool?: Tool
  color?: string
  text?: string
  image: string
  ink: Ink
  height: number
  onStroke?(stroke: Ink[number]): void
}
/** Keep the overlay exactly on the displayed image, including after resize or orientation changes. */
export function PhotoMarkup({ image, height, ...props }: Props) {
  const [ratio, setRatio] = useState<number>()
  const [failed, setFailed] = useState(false)
  if (failed) return <span role="alert">This photo could not be displayed.</span>
  return (
    <div style={{ height, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ position: 'relative', width: ratio ? height * ratio : '100%', maxWidth: '100%' }}>
        <img
          draggable={false}
          alt="Field photo"
          src={image}
          onError={() => setFailed(true)}
          onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
          style={{ display: 'block', width: '100%', height: 'auto', userSelect: 'none', pointerEvents: 'none' }}
        />
        {ratio && <PhotoInkOverlay {...props} ratio={ratio} />}
      </div>
    </div>
  )
}

/** The same unit coordinates and drawing gestures on observation photos and terrain checks. */
export function PhotoInkOverlay({
  ratio,
  ink,
  onStroke,
  edit,
  tool = 'Pen',
  color = palette[0].value,
  text = '',
}: Omit<Props, 'image' | 'height'> & { ratio: number }) {
  const [moving, move] = useState<{ index: number; dx: number; dy: number }>()
  const drag = useRef<{ id: number; index: number; start: LngLat } | null>(null)
  const prefix = useId().replace(/[^a-zA-Z0-9]/g, '')
  const active = useRef<{ id: number; line: LngLat[] } | null>(null)
  const [draft, setDraft] = useState<LngLat[]>([])
  const sample = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const unit = (v: number) => Math.max(0, Math.min(1, Math.round(v * 10000) / 10000))
    return [unit((e.clientX - r.left) / r.width), unit((e.clientY - r.top) / r.height)] as LngLat
  }
  function cancel() {
    active.current = null
    drag.current = null
    move(undefined)
    setDraft([])
  }
  return (
    <svg
      aria-label={onStroke ? 'Draw on photo' : 'Photo markup'}
      role="img"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: onStroke ? 'auto' : 'none',
        touchAction: onStroke ? 'none' : 'auto',
        cursor: 'crosshair',
        userSelect: 'none',
      }}
      onPointerDown={(e) => {
        if (edit) {
          if (drag.current || e.button !== 0) return
          const target = (e.target as Element).closest('[data-mark]')
          if (!target) return
          const index = Number(target.getAttribute('data-mark'))
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          edit.select(index)
          drag.current = { id: e.pointerId, index, start: sample(e) }
          return
        }
        if (
          !onStroke ||
          (tool === 'Text' && !text.trim()) ||
          active.current ||
          e.button !== 0 ||
          ink.length >= maxStrokes
        )
          return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const line = [sample(e)]
        active.current = { id: e.pointerId, line }
        setDraft(line)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (d && d.id === e.pointerId) {
          const [x, y] = sample(e)
          move({ index: d.index, dx: x - d.start[0], dy: y - d.start[1] })
          return
        }
        const a = active.current
        if (a?.id !== e.pointerId || a.line.length >= maxSamples) return
        a.line =
          tool === 'Text'
            ? a.line
            : tool === 'Arrow' || tool === 'Line'
              ? [a.line[0], sample(e)]
              : [...a.line, sample(e)]
        setDraft(a.line)
      }}
      onPointerUp={(e) => {
        const d = drag.current
        if (d && d.id === e.pointerId && edit) {
          const [x, y] = sample(e),
            dx = x - d.start[0],
            dy = y - d.start[1]
          if (ink[d.index] && Math.hypot(dx, dy) > 0.001) edit.apply(transformMark(asMark(ink[d.index]), dx, dy))
          cancel()
          return
        }
        const a = active.current
        if (a?.id !== e.pointerId) return
        const stroke = mark(tool, color, text, a.line)
        if (validInk([stroke]) && (stroke.kind !== 'line' || a.line.length > 1)) onStroke?.(stroke)
        cancel()
      }}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
    >
      {(draft.length ? [...ink, mark(tool, color, text, draft)] : ink).map((line, i) => {
        const m = moving?.index === i ? transformMark(asMark(line), moving.dx, moving.dy) : asMark(line)
        const selected = edit?.index === i
        const id = 'head' + prefix + i
        const points = (m.points.length === 1 ? [m.points[0], m.points[0]] : m.points).map((p) => p.join(',')).join(' ')
        const Shape = m.kind === 'area' ? 'polygon' : 'polyline'
        return (
          <g
            key={i}
            data-mark={i}
            style={{ cursor: edit ? 'move' : undefined }}
            fill="none"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            {m.kind === 'pin' ? (
              <text
                transform={`translate(${m.points[0].join(' ')}) scale(${1 / ratio} 1)`}
                fontFamily="Arial, sans-serif"
                fontSize={Math.min(0.06, ratio * 0.065) * (m.size ?? 1)}
                fontWeight="bold"
                fill={m.color}
                stroke={selected ? '#2dd4bf' : 'white'}
                strokeWidth={Math.min(0.009, ratio * 0.01) * (m.size ?? 1)}
                paintOrder="stroke"
              >
                {m.text}
              </text>
            ) : (
              <>
                {m.arrow && (
                  <defs>
                    <marker
                      id={id}
                      markerUnits="userSpaceOnUse"
                      markerWidth={0.064}
                      markerHeight={0.06}
                      refX={0.058}
                      refY={0.03}
                      orient="auto"
                    >
                      <path
                        d="M 0 0 L .06 .03 L 0 .06 L .014 .03 Z"
                        stroke="white"
                        strokeWidth={0.003}
                        fill={m.color}
                      />
                    </marker>
                  </defs>
                )}
                {edit && (
                  <Shape points={points} stroke="transparent" strokeWidth={19} vectorEffect="non-scaling-stroke" />
                )}
                <Shape
                  points={points}
                  stroke={selected ? '#2dd4bf' : 'white'}
                  strokeWidth={selected ? 8 : 5}
                  vectorEffect="non-scaling-stroke"
                />
                <Shape
                  points={points}
                  markerEnd={m.arrow ? 'url(#' + id + ')' : undefined}
                  fill={m.kind === 'area' ? m.color : 'none'}
                  fillOpacity={0.22}
                  stroke={m.color}
                  strokeWidth={3}
                  vectorEffect="non-scaling-stroke"
                />
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}
