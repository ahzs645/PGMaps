/**
 * The one picture area: a photo against its scene, swiped, blended, blinked, side by side, or either alone, with one
 * zoom, one linked pointer and whatever lines the place draws. Visual quality and the campus both show it; what differs
 * comes in through `PhotoScene`. Controls are `CompareControls.tsx`, so each screen puts them where they move nothing.
 */
import { useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { Move3d } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ZoomPan } from '@/components/ui/zoom-pan'
import { fitBox } from '@/components/ui/zoomPanView'
import { useElementSize } from '@/hooks/useElementSize'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { cn } from '@/lib/utils'

import { PhotoDivider, type CompareMode, type PhotoComparisonState } from './PhotoComparison'
import type { PhotoScene } from './photoScene'
import { draggedCamera, dragPreview, type FramePoint } from './photoTurn'

/** For a mark that keeps its size on screen while the pictures are enlarged under it (`ZoomPan`). */
export const KEEP_SIZE = 'calc(1 / var(--zoom-pan-scale, 1))'
/** Between the two pictures set side by side, pixels. */
const GAP_PX = 8
/** How far a hand may slip in a click, pixels. */
const STILL_PX = 5

const TURNS: readonly CompareMode[] = ['blend', 'view', 'photo', 'side']

export function PhotoStage({
  photo,
  size,
  scene,
  mode,
  comparison,
  label,
  className,
  testId,
}: {
  /** The photo, filling its box. */
  photo: ReactNode
  /** The photo's size: only its shape is used, from the first frame and whether or not a view is drawn. */
  size: { width: number; height: number }
  scene: PhotoScene
  mode: CompareMode
  comparison: PhotoComparisonState
  /** What is zoomed, for the zoom buttons' names. */
  label: string
  className?: string
  /** Names the two pictures for tests: `<testId>-photo` and `<testId>-model`. */
  testId?: string
}) {
  const stage = useRef<HTMLDivElement>(null)
  // The box's own size: as it stands on screen it is smaller while a window opens, and nothing says when that ends.
  const space = useElementSize(stage, { box: 'content' })
  // Where the pointer is over either picture set side by side, as a share of the picture: marked on both.
  const [cursor, setCursor] = useState<FramePoint | null>(null)
  const { zoomView, setZoomView, zoomed, photoStyle } = comparison
  const { view, guides, clip, pick, over } = scene
  const turns = TURNS.includes(mode) && !zoomed
  const touch = useMediaQuery('(pointer: coarse)')
  const [armed, setArmed] = useState(false)
  const turning = usePictureTurn(scene, turns, armed)
  // A swiped picture's clicks set its divider.
  const picks = (which: 'photo' | 'model') =>
    pick && mode !== 'swipe'
      ? { onPointerDownCapture: turning.pressed, onClick: turning.clicked((at) => pick(at, which)) }
      : undefined
  const turnButton = touch && scene.askOnTouch && turns && scene.camera && scene.turn && (
    <Button
      type="button"
      size="xs"
      touchSize="default"
      variant={armed ? 'default' : 'outline'}
      aria-pressed={armed}
      className="absolute bottom-2 left-2 z-10 shadow-sm"
      onClick={() => setArmed(!armed)}
    >
      <Move3d aria-hidden />
      Turn
    </Button>
  )
  // Two fingers zoom there, so the buttons only take the picture's corner once there is something to fit again.
  const zoomButtons = !touch || zoomed
  const shape = size.width / size.height
  const viewStyle = { ...comparison.layerStyle(mode), ...(clip ? { clipPath: clip } : {}) }

  if (mode === 'side') {
    // Beside each other or one over the other, whichever shows the pictures larger.
    const across = fitBox({ width: (space.width - GAP_PX) / 2, height: space.height }, shape)
    const down = fitBox({ width: space.width, height: (space.height - GAP_PX) / 2 }, shape)
    const stacked = down.width > across.width
    const box = stacked ? down : across
    const follow = (event: PointerEvent<HTMLDivElement>) => {
      const rect = event.currentTarget.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      setCursor({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height })
    }
    return (
      <div ref={stage} className={cn('relative', className)}>
        {/* Two pictures of one size sharing one view: zooming or moving either moves both, and the pointer over one is
            marked on the other, so a bend of road or a window's corner is found in both at once. */}
        <div className={cn('absolute inset-0 grid', stacked ? 'grid-rows-2' : 'grid-cols-2')} style={{ gap: GAP_PX }}>
          {(['photo', 'model'] as const).map((which) => (
            <ZoomPan
              key={which}
              className="rounded-sm bg-muted/50"
              label={label}
              view={zoomView}
              onViewChange={setZoomView}
              controls={which === 'model' && zoomButtons}
              overlay={
                <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-sm bg-background/85 px-1.5 py-0.5 text-2xs text-foreground">
                  {which === 'photo' ? 'Photo' : 'Model view'}
                </span>
              }
            >
              <div
                className="relative shrink-0 overflow-hidden rounded-sm bg-muted"
                style={box}
                onPointerMove={follow}
                onPointerLeave={() => setCursor(null)}
                data-testid={testId && `${testId}-${which}`}
                {...picks(which)}
              >
                {/* Either picture is what is dragged. The photo stays, and what is drawn over it goes along. */}
                {which === 'photo' ? (
                  <div className={turning.className} {...turning.bindings}>
                    <div className="absolute inset-0" style={photoStyle}>
                      {photo}
                    </div>
                  </div>
                ) : (
                  view && (
                    <div className={turning.className} {...turning.bindings}>
                      <div className="absolute inset-0" style={turning.style}>
                        {view}
                      </div>
                    </div>
                  )
                )}
                {guides && (
                  <div className="pointer-events-none absolute inset-0" style={turning.style}>
                    {guides}
                  </div>
                )}
                {cursor && (
                  <span
                    className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.6)]"
                    style={{ left: `${cursor.x * 100}%`, top: `${cursor.y * 100}%`, scale: KEEP_SIZE }}
                    aria-hidden
                  />
                )}
                {over?.(which)}
              </div>
            </ZoomPan>
          ))}
        </div>
        {turnButton}
      </div>
    )
  }
  return (
    <div ref={stage} className={cn('relative', className)}>
      <ZoomPan
        className="absolute inset-0"
        label={label}
        view={zoomView}
        onViewChange={setZoomView}
        controls={zoomButtons}
      >
        <div
          className="relative shrink-0 overflow-hidden rounded-sm bg-muted"
          style={fitBox(space, shape)}
          {...picks(mode === 'view' ? 'model' : 'photo')}
        >
          <div className={turning.className} {...turning.bindings}>
            <div
              className={cn('absolute inset-0', mode === 'swipe' && view && !zoomed && 'cursor-ew-resize touch-none')}
              {...comparison.bindings(mode, !!view, zoomed)}
            >
              <div className="absolute inset-0" style={photoStyle}>
                {photo}
              </div>
              {view && (
                <div className="pointer-events-none absolute inset-0 overflow-hidden" style={viewStyle}>
                  <div className="absolute inset-0" style={turning.style}>
                    {view}
                  </div>
                </div>
              )}
              {guides && (
                <div className="pointer-events-none absolute inset-0" style={turning.style}>
                  {guides}
                </div>
              )}
              {mode === 'swipe' && view && <PhotoDivider {...comparison} />}
            </div>
          </div>
          {over?.(mode === 'view' ? 'model' : 'photo')}
        </div>
      </ZoomPan>
      {turnButton}
    </div>
  )
}

/** Dragging the picture to turn the camera; with Shift, to roll it about the middle. */
function usePictureTurn({ camera, turn, live, askOnTouch }: PhotoScene, enabled: boolean, armed: boolean) {
  const grab = useRef<{ from: FramePoint; camera: NonNullable<PhotoScene['camera']>; roll: boolean } | null>(null)
  const [moved, setMoved] = useState<string | null>(null)
  const press = useRef<FramePoint>(undefined)
  const on = enabled && !!camera && !!turn
  const at = (event: PointerEvent<HTMLDivElement>, size: { width: number; height: number }) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * size.width) / rect.width,
      y: ((event.clientY - rect.top) * size.height) / rect.height,
    }
  }
  const cancel = () => {
    grab.current = null
    setMoved(null)
  }
  return {
    className: cn('absolute inset-0', on && 'cursor-grab touch-none active:cursor-grabbing'),
    style: moved ? { transform: moved } : undefined,
    pressed: (event: PointerEvent<HTMLDivElement>) => {
      press.current = { x: event.clientX, y: event.clientY }
    },
    /** A press that stayed where it was, as shares of the picture. One that moved turned or slid it. */
    clicked: (tell: (at: FramePoint) => void) => (event: MouseEvent<HTMLDivElement>) => {
      const from = press.current
      if (!from || Math.hypot(event.clientX - from.x, event.clientY - from.y) > STILL_PX) return
      const rect = event.currentTarget.getBoundingClientRect()
      const at = { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }
      if (at.x >= 0 && at.x < 1 && at.y >= 0 && at.y < 1) tell(at)
    },
    bindings: {
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        // A second finger makes it a pinch, which zooms and does not turn.
        if (!event.isPrimary) return cancel()
        if (!on || !camera || event.button !== 0) return
        if (askOnTouch && !armed && event.pointerType === 'touch') return
        event.currentTarget.setPointerCapture(event.pointerId)
        grab.current = { from: at(event, camera), camera, roll: event.shiftKey }
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
        const held = grab.current
        if (!held || !on || !event.isPrimary) return
        const to = at(event, held.camera)
        if (!live) return setMoved(dragPreview(held.camera, held.from, to, held))
        const angles = draggedCamera(held.camera, held.from, to, held)
        if (angles) turn?.(angles)
      },
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
        const held = grab.current
        if (!held || !event.isPrimary) return
        cancel()
        if (live || !on) return
        const to = at(event, held.camera)
        // A press that did not move is not a turn.
        if (Math.hypot(to.x - held.from.x, to.y - held.from.y) < held.camera.width / 400) return
        const angles = draggedCamera(held.camera, held.from, to, held)
        if (angles) turn?.(angles)
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    },
  }
}
