import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ZoomablePreview } from '@/components/ui/picture-preview'
import { useElementSize } from '@/hooks/useElementSize'
import { INSIDE, SIGN_SIDE } from './messages'
import { sketch } from './paint'
import type { Point } from './pen'
import { drawEdits, type SignEdits, type SignMark } from './signEdits'
import type { Poster } from './usePoster'

const keepInside = (value: number, end: number) => Math.max(INSIDE.min, Math.min(end, Math.round(value)))

/** The sign fills the smaller dimension of the preview. Its on-screen bounds include any zoom and pan. */
export function SignPreview({
  original,
  logo,
  marks,
  revising,
  path,
  onPlace,
  onFailure,
}: SignEdits & {
  original: Poster
  revising: SignMark | null
  path: Point[]
  onPlace: (point: Point) => void
  onFailure: (failed: boolean) => void
}) {
  const [cross, setCross] = useState<Point | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const box = useElementSize(stage, { box: 'content' })
  const [scale, setScale] = useState(1)
  const side = Math.min(
    SIGN_SIDE,
    Math.ceil(Math.min(box.width, box.height) * scale * Math.max(1, window.devicePixelRatio)),
  )
  const [preview, setPreview] = useState<OffscreenCanvas | null>(null)

  useEffect(() => {
    let cancelled = false
    const ink = sketch(SIGN_SIDE, SIGN_SIDE)
    const kept = revising && revising.type !== 'place' ? marks.filter((mark) => mark !== revising) : marks
    drawEdits(ink, original, { logo, marks: kept }).then(
      () => {
        if (!cancelled) {
          setPreview(ink.canvas)
          onFailure(false)
        }
      },
      () => {
        if (!cancelled) onFailure(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [original, marks, logo, revising, onFailure])

  // Drawing a 2700 px canvas directly at phone width makes the fine lines break up.
  // Keep the full painting for the next zoom and resize only the copy in the viewer.
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context || !preview || !side) return
    context.setTransform(side / SIGN_SIDE, 0, 0, side / SIGN_SIDE, 0, 0)
    context.imageSmoothingQuality = 'high'
    context.drawImage(preview, 0, 0)
    context.lineCap = context.lineJoin = 'round'
    context.beginPath()
    path.forEach(([x, y]) => context.lineTo(x, y))
    if (cross) {
      const [x, y] = cross
      context.moveTo(x - 26, y)
      context.lineTo(x + 26, y)
      context.moveTo(x, y - 26)
      context.lineTo(x, y + 26)
    }
    for (const [x, y] of path) {
      context.moveTo(x + 8, y)
      context.arc(x, y, 8, 0, 2 * Math.PI)
    }
    context.lineWidth = 15
    context.strokeStyle = '#ffffff'
    context.stroke()
    context.lineWidth = 8
    context.strokeStyle = '#6631a8'
    context.stroke()
  }, [preview, path, cross, side])

  const move = (event: KeyboardEvent) => {
    const [x, y] = cross ?? [SIGN_SIDE / 2, SIGN_SIDE / 2]
    const step = event.shiftKey ? 50 : 5
    if (event.key === 'Enter' || event.key === ' ') onPlace([x, y])
    else if (event.key === 'ArrowRight') setCross([keepInside(x + step, INSIDE.right), y])
    else if (event.key === 'ArrowLeft') setCross([keepInside(x - step, INSIDE.right), y])
    else if (event.key === 'ArrowDown') setCross([x, keepInside(y + step, INSIDE.bottom)])
    else if (event.key === 'ArrowUp') setCross([x, keepInside(y - step, INSIDE.bottom)])
    else return
    event.preventDefault()
  }

  return (
    <ZoomablePreview
      title="Trail sign"
      wheel="zoom"
      className="h-[46dvh] md:h-full"
      toolbarStart="Sign preview"
      onScaleChange={setScale}
    >
      <div ref={stage} className="flex h-full w-full items-center justify-center">
        <canvas
          ref={canvas}
          role="button"
          aria-label="Place on the sign"
          aria-description="Use the arrow keys to move the cross, Shift for larger steps, Enter to place."
          tabIndex={0}
          width={side}
          height={side}
          className="max-h-full max-w-full cursor-crosshair select-none object-contain"
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={move}
          onBlur={() => setCross(null)}
          onClick={(event) => {
            if (event.detail > 1) return
            const box = event.currentTarget.getBoundingClientRect()
            const x = Math.round(((event.clientX - box.left) * SIGN_SIDE) / box.width)
            const y = Math.round(((event.clientY - box.top) * SIGN_SIDE) / box.height)
            setCross(null)
            onPlace([x, y])
          }}
        />
      </div>
    </ZoomablePreview>
  )
}
