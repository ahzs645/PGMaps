import { useId, useRef, useState, type PointerEvent } from 'react'
import { maxSamples, maxStrokes, type Ink, asMark, mark, validInk, palette, type Tool } from '@/lib/fieldNotes/markup'
import type { LngLat } from '@/lib/geo/mapSketch'
type Props = {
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
  tool = 'Pen',
  color = palette[0].value,
  text = '',
}: Omit<Props, 'image' | 'height'> & { ratio: number }) {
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
        const m = asMark(line)
        const id = 'head' + prefix + i
        const points = (m.points.length === 1 ? [m.points[0], m.points[0]] : m.points).map((p) => p.join(',')).join(' ')
        const Shape = m.kind === 'area' ? 'polygon' : 'polyline'
        return (
          <g key={i} fill="none" strokeLinejoin="round" strokeLinecap="round">
            {m.kind === 'pin' ? (
              <text
                transform={`translate(${m.points[0].join(' ')}) scale(${1 / ratio} 1)`}
                fontFamily="Arial, sans-serif"
                fontSize={Math.min(0.06, ratio * 0.065)}
                fontWeight="bold"
                fill={m.color}
                stroke="white"
                strokeWidth={Math.min(0.009, ratio * 0.01)}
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
                <Shape points={points} stroke="white" strokeWidth={5} vectorEffect="non-scaling-stroke" />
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
